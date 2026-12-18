package com.tmycode.updater;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The daily check for a new release while the app is closed (ADR 0005): one call to GitHub's "latest release", and a
 * notification the first time a newer version is seen. The TS side gives the repository, the APK name and the texts
 * through {@link #configure}; until then the worker does nothing.
 */
public final class UpdateCheckWorker extends Worker {
    private static final String WORK_NAME = "app_update_check";
    // Not the download's prefs: UpdateStore.clear() empties those after every install.
    private static final String PREFS = "app_update_check";
    private static final Pattern REPO = Pattern.compile("^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$");
    private static final Pattern VERSION = Pattern.compile("^\\d+(\\.\\d+)*$");
    private static final int MAX_BYTES = 1_000_000;

    public UpdateCheckWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    /** Saves what the worker needs and schedules it once a day (an existing schedule is kept). */
    static void configure(Context c, String repo, String apkName, String skippedVersion, String seenVersion, JSONObject texts) {
        if (!REPO.matcher(repo).matches()) throw new IllegalArgumentException("bad repo");
        Pattern.compile(apkName); // Throws on a bad pattern, before it is saved.
        SharedPreferences prefs = prefs(c);
        SharedPreferences.Editor edit = prefs.edit()
            .putString("repo", repo)
            .putString("apkName", apkName)
            .putString("skippedVersion", skippedVersion)
            .putString("texts", texts.toString());
        // The app has shown this version itself: no notification for it, nor for an older one.
        if (isNewer(seenVersion, prefs.getString("notifiedVersion", ""))) edit.putString("notifiedVersion", seenVersion);
        edit.apply();

        Constraints constraints = new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
        PeriodicWorkRequest request = new PeriodicWorkRequest.Builder(UpdateCheckWorker.class, 1, TimeUnit.DAYS)
            .setConstraints(constraints)
            .build();
        WorkManager.getInstance(c.getApplicationContext())
            .enqueueUniquePeriodicWork(WORK_NAME, ExistingPeriodicWorkPolicy.KEEP, request);
    }

    /** The notification of a version the installed app now has is no longer useful. */
    static void cancelIfInstalled(Context c, String installedVersion) {
        String notified = prefs(c).getString("notifiedVersion", "");
        if (!notified.isEmpty() && !isNewer(notified, installedVersion)) UpdateNotifier.cancelAvailable(c);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context c = getApplicationContext();
        try {
            // A debug build cannot install a release (another signature): it is never told about one.
            if ((c.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) return Result.success();
            SharedPreferences prefs = prefs(c);
            String repo = prefs.getString("repo", "");
            String apkName = prefs.getString("apkName", "");
            if (!REPO.matcher(repo).matches() || apkName.isEmpty()) return Result.success();

            // A download or an install is already under way: the app shows it.
            String status = UpdateStore.get(c).status();
            if (!UpdateStore.IDLE.equals(status) && !UpdateStore.FAILED.equals(status)) return Result.success();

            String latest = latestVersion(repo, Pattern.compile(apkName));
            if (latest == null) return Result.success();
            String installed = installedVersion(c);
            if (!isNewer(latest, installed)) return Result.success();
            if (latest.equals(prefs.getString("skippedVersion", ""))) return Result.success();
            if (!isNewer(latest, prefs.getString("notifiedVersion", ""))) return Result.success();

            UpdateNotifier.showAvailable(c, latest, new JSONObject(prefs.getString("texts", "{}")));
            prefs.edit().putString("notifiedVersion", latest).apply();
            return Result.success();
        } catch (Exception e) {
            // Offline, rate-limited or an odd answer: tomorrow's run tries again. Never retried sooner, to spare the quota.
            return Result.success();
        }
    }

    /** The version of the latest usable release (its APK and checksum are there), or null. */
    private static String latestVersion(String repo, Pattern apkName) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL("https://api.github.com/repos/" + repo + "/releases/latest").openConnection();
        conn.setConnectTimeout(15000);
        conn.setReadTimeout(15000);
        conn.setRequestProperty("Accept", "application/vnd.github+json");
        conn.setUseCaches(false);
        try {
            if (conn.getResponseCode() != 200) return null;
            try (InputStream in = conn.getInputStream()) {
                return parseRelease(readAll(in), repo, apkName);
            }
        } finally {
            conn.disconnect();
        }
    }

    // The same tests as parseRelease in src/client/updater/release.ts.
    static String parseRelease(String body, String repo, Pattern apkName) throws JSONException {
        JSONObject json = new JSONObject(body);
        if (json.optBoolean("draft") || json.optBoolean("prerelease")) return null;
        String version = json.optString("tag_name", "").replaceFirst("^[vV]", "");
        if (!VERSION.matcher(version).matches()) return null;
        String prefix = "https://github.com/" + repo + "/releases/download/";
        JSONArray assets = json.optJSONArray("assets");
        if (assets == null) return null;
        String apk = null;
        for (int i = 0; i < assets.length(); i++) {
            JSONObject a = assets.optJSONObject(i);
            if (a == null) continue;
            Matcher m = apkName.matcher(a.optString("name", ""));
            if (m.matches() && m.groupCount() >= 1 && compare(m.group(1), version) == 0
                && a.optString("browser_download_url", "").startsWith(prefix)) {
                apk = a.optString("name");
            }
        }
        if (apk == null) return null;
        for (int i = 0; i < assets.length(); i++) {
            JSONObject a = assets.optJSONObject(i);
            if (a != null && (apk + ".sha256").equals(a.optString("name"))
                && a.optString("browser_download_url", "").startsWith(prefix)) {
                return version;
            }
        }
        return null;
    }

    private static String readAll(InputStream in) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) != -1) {
            out.write(buf, 0, n);
            if (out.size() > MAX_BYTES) throw new IllegalStateException("too big");
        }
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    private static String installedVersion(Context c) throws PackageManager.NameNotFoundException {
        String name = c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName;
        return name == null ? "" : name;
    }

    /** True when a is a version newer than b; any version is newer than an empty or unreadable b. */
    static boolean isNewer(String a, String b) {
        if (a == null || !VERSION.matcher(a).matches()) return false;
        if (b == null || !VERSION.matcher(b.replaceFirst("^[vV]", "")).matches()) return true;
        return compare(a, b.replaceFirst("^[vV]", "")) > 0;
    }

    /** Segment by segment as numbers: 1.9 is before 1.10, and 1.2 equals 1.2.0. */
    private static int compare(String a, String b) {
        String[] pa = a.split("\\.");
        String[] pb = b.split("\\.");
        for (int i = 0; i < Math.max(pa.length, pb.length); i++) {
            long x = i < pa.length ? Long.parseLong(pa[i]) : 0;
            long y = i < pb.length ? Long.parseLong(pb[i]) : 0;
            if (x != y) return x > y ? 1 : -1;
        }
        return 0;
    }

    private static SharedPreferences prefs(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}

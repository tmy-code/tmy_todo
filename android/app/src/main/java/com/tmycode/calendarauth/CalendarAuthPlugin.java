package com.tmycode.calendarauth;

import android.accounts.Account;
import android.app.Activity;
import android.content.Intent;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.GoogleAuthUtil;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.Scope;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONException;

/**
 * Google Calendar access for the app (ADR 0006): asks Google's AuthorizationClient for an access token for the given scopes.
 * The first call shows Google's consent screen; later calls return a fresh token with no screen, so the phone never asks for the
 * account again. The token is handed to the web layer and kept in memory only: it is never stored or logged here.
 * Copyable to other apps: it never imports the app's own classes.
 */
@CapacitorPlugin(name = "CalendarAuth")
public class CalendarAuthPlugin extends Plugin {
    private static final String CALENDAR_EVENTS = "https://www.googleapis.com/auth/calendar.events";
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();

    private ActivityResultLauncher<IntentSenderRequest> consentLauncher;
    /** The call waiting for the consent screen, and whether any authorize call is running (one at a time). */
    private PluginCall consentCall;
    private boolean busy = false;

    @Override
    public void load() {
        // Registered while the activity is being created, as Android requires.
        if (getActivity() == null) return;
        consentLauncher = getActivity().registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(),
            result -> onConsentResult(result.getResultCode(), result.getData())
        );
    }

    @PluginMethod
    public void authorize(PluginCall call) {
        final boolean interactive = Boolean.TRUE.equals(call.getBoolean("interactive", false));
        final String account = call.getString("account");
        final JSArray scopeArray = call.getArray("scopes");
        if (scopeArray == null || scopeArray.length() == 0 || getActivity() == null) {
            call.reject("No scopes", "failed");
            return;
        }
        final List<Scope> scopes = new ArrayList<>();
        try {
            for (int i = 0; i < scopeArray.length(); i++) scopes.add(new Scope(scopeArray.getString(i)));
        } catch (JSONException e) {
            call.reject("Bad scopes", "failed");
            return;
        }
        synchronized (this) {
            if (busy) {
                call.reject("Another authorization is running", "failed");
                return;
            }
            busy = true;
        }

        AuthorizationRequest.Builder request = AuthorizationRequest.builder().setRequestedScopes(scopes);
        if (account != null && !account.isEmpty()) request.setAccount(new Account(account, "com.google"));

        Identity.getAuthorizationClient(getActivity())
            .authorize(request.build())
            .addOnSuccessListener(result -> {
                if (result.hasResolution()) {
                    if (!interactive) {
                        finish(call, null, "consent-required", "Consent needed");
                        return;
                    }
                    launchConsent(call, result);
                } else {
                    deliver(call, result);
                }
            })
            .addOnFailureListener(e -> finish(call, null, "failed", "Authorization failed"));
    }

    private void launchConsent(PluginCall call, AuthorizationResult result) {
        if (consentLauncher == null || result.getPendingIntent() == null) {
            finish(call, null, "failed", "No consent screen");
            return;
        }
        consentCall = call;
        try {
            consentLauncher.launch(new IntentSenderRequest.Builder(result.getPendingIntent().getIntentSender()).build());
        } catch (RuntimeException e) {
            consentCall = null;
            finish(call, null, "failed", "Consent screen failed");
        }
    }

    private void onConsentResult(int resultCode, Intent data) {
        PluginCall call = consentCall;
        consentCall = null;
        if (call == null) return;
        if (resultCode != Activity.RESULT_OK || data == null) {
            finish(call, null, "cancelled", "Cancelled");
            return;
        }
        try {
            AuthorizationResult result = Identity.getAuthorizationClient(getActivity()).getAuthorizationResultFromIntent(data);
            deliver(call, result);
        } catch (Exception e) {
            finish(call, null, "failed", "Authorization failed");
        }
    }

    /** Google may grant more than was asked (openid, email…) and the user may untick Calendar: look for the scope, never compare lists. */
    private void deliver(PluginCall call, AuthorizationResult result) {
        List<String> granted = result.getGrantedScopes();
        String token = result.getAccessToken();
        if (granted == null || !granted.contains(CALENDAR_EVENTS)) {
            finish(call, null, "scope-denied", "Calendar not granted");
            return;
        }
        if (token == null || token.isEmpty()) {
            finish(call, null, "failed", "No token");
            return;
        }
        JSArray scopes = new JSArray();
        for (String scope : granted) scopes.put(scope);
        JSObject out = new JSObject();
        out.put("accessToken", token);
        out.put("grantedScopes", scopes);
        finish(call, out, null, null);
    }

    private void finish(PluginCall call, JSObject result, String code, String message) {
        synchronized (this) {
            busy = false;
        }
        if (result != null) call.resolve(result);
        else call.reject(message, code);
    }

    @PluginMethod
    public void clearToken(PluginCall call) {
        final String token = call.getString("token");
        if (token == null || token.isEmpty() || getContext() == null) {
            call.resolve();
            return;
        }
        // Network and disk: never on the main thread.
        EXECUTOR.execute(() -> {
            try {
                GoogleAuthUtil.clearToken(getContext(), token);
            } catch (Exception e) {
                // A token that cannot be cleared simply expires by itself.
            }
            call.resolve();
        });
    }
}

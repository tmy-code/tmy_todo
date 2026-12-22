---
status: accepted
---

# A nightly read-only export of Firestore to the NAS

The data is in Firebase, outside the NAS and its backups. A small container from this repository (`backup/`, image `ghcr.io/tmy-code/tmy_todo_backup`) runs on the NAS and, every night at 03:30 (the NAS is off between 00:05 and 01:00), reads every document with the Admin SDK and writes plain JSON and photo files in `/volume1/docker/tmy_todo_backup`: `exports/<date>/…`, `exports/latest.txt`, `photos/<hid>/<itemId>-v<version>.<ext>` and `last-run.json`. It keeps the 30 newest exports and deletes photo files no kept export refers to. When the last good export is more than 20 hours old at start-up, it exports at once (catch-up).

It uses a service account with the single role **Cloud Datastore Viewer**, so it cannot write: `node run-loop.ts --verify-read-only` proves it (it exits 0 only when a write is refused). Since ADR 0012 the account also has the permission to send notifications (`cloudmessaging.messages.create`); it still cannot write. The key file is put on the NAS (root-owned, mode 600) by `infra/nas/set-todo-backup-key.ps1` and is never in git.

The exporter is generic: it walks `listCollections()` recursively, so the collections of later versions are exported with no code change. Photo documents are only fetched for the items whose photo file is missing.

The yearly shopping archive (`archive/`) is built from these export folders: see ADR 0011.

## Considered Options

- **`gcloud firestore export`** — rejected: it writes to Cloud Storage, which needs billing.
- **Export on the PC** — rejected: the PC backups do not run every night, and the data would sit only there.

## Consequences

- The generic exporter includes v2 `tasks`, including tombstones, without a code change.
- About 700 reads a night, far under the 50 000 a day quota.
- The export is **unencrypted** on the family NAS (the key is read-only, but NAS administrators can read the files). The NAS backups of the `docker` share cover it; it is **not** in the encrypted PC archive made by `infra/backup`.
- The GitHub package `tmy_todo_backup` must be public, so the NAS can pull it.
- v1 has no restore script: the JSON is the safety copy.

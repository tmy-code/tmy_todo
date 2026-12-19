# Claude connector: add tasks and shopping-list articles from the Claude app
From: Claude Code   Branch: claude/claude-connector   Last commit: (this note's commit)

## Goal
The owner wants to tell Claude, in the Claude app on the phone (claude.ai), « ajoute appeler le garage demain 9h » or
« mets du lait et des œufs sur la liste », and see the task or the articles in _todo. Done means: a custom connector
(remote MCP server) added in claude.ai, usable by both household members, that creates tasks and puts articles on the
list, and can read both back, without breaking the app's rules (no billing, offline-safe writes, agenda sync).

This is a **Large** task (new module, auth, writes to Firestore): architect → owner approves the manifest → builder →
manifest-reviewer. The owner chose to build it from the desktop PC, not from a cloud session.

## State
Nothing built yet. Only this note. Already in main and reusable:
- `src/shared/task-parse.ts` (`parseTask`): natural French into title, slot, deadline, place, `#perso`, `!moi` (PR #35).
- `src/shared/task-actions.ts` (`newTask`), `src/shared/list-actions.ts` (`newItem`, `addToListPatch`),
  `src/shared/search.ts` (`exactMatch`, `suggest`): what the app writes when it creates a task or adds an article.
- `src/client/task-data.ts` and `src/client/data.ts` show how the app writes them (`createTask`, `createItemOnList`, `addToList`).

## Decisions already taken (with the owner, 2026-12-19)
- A real connector for Claude, not the Google Calendar "inbox" agenda workaround (option A, rejected: tasks only appear
  when a phone opens the app, and Claude cannot read the list back).
- Hosted on **Cloudflare Workers, free plan** (the owner already uses Cloudflare for tmy_linktree). Not on the NAS: the
  NAS is reached only over Tailscale and must stay that way; claude.ai needs a public HTTPS address.
- Scope: tasks **and** the shopping list.

## Next
1. Read ADR 0001, 0006 and 0007 and `docs/data-model.md`. Write an ADR « 0009 connector for Claude » that records the
   exception to "no server" (a Worker on a free plan, with no billing: it fails rather than charges) and its limits.
2. Run the `architect` agent with this note. Questions the manifest must answer:
   - **Auth**: claude.ai custom connectors use OAuth. Sign in with Google and accept only the uids in the household's
     `memberUids` (look it up, never trust the client). Candidate: Cloudflare's `workers-oauth-provider` with Google as
     the upstream identity provider. No shared secret in the URL.
   - **Firestore access**: the Firebase Admin SDK does not run in Workers. Either Firestore REST with a service account
     (JWT signed with WebCrypto; the key bypasses the rules, so the Worker must check membership and the household id
     itself), or Firestore REST with the member's own Google/Firebase ID token so the security rules still apply
     (preferred if workable: no all-powerful key outside Google).
   - **Code location**: a `connector/` folder in this repo that imports `src/shared/` (one source of truth for
     `newTask`, `parseTask`, `newItem`), with its own `package.json`, `wrangler.toml` and tests, plus a GitHub workflow
     to deploy it. Or a separate repo (then it must be registered in the workspace: `workspace.json`, `.gitignore`,
     `docs/agents/repos.md`).
   - **Tools** (French descriptions, since Claude reads them): `ajouter_tache` (text parsed with `parseTask`, or explicit
     fields), `lister_taches`, `ajouter_a_la_liste` (one or several article names: reuse an existing article with
     `exactMatch`, otherwise create it like `createItemOnList`), `lister_la_liste`. Maybe later: mark done, take off the list.
   - **Today and time zone** for `parseTask`: Europe/Paris on the Worker side, not UTC.
3. Owner approves the manifest, then `builder`, `manifest-reviewer`, and a test from the Claude app on the phone.
4. Owner steps to document in `docs/firebase-setup.md` (or a new `docs/connector-setup.md`): Cloudflare account and
   API token as GitHub secrets, Google OAuth client for the connector, adding the connector in claude.ai on both phones.

## Gotchas
- Follow the write rules of `AGENTS.md` exactly, the Worker is just another client: client epoch timestamps (never
  `serverTimestamp()`), create with the same fields as `newTask` / `newItem` (older app versions must read them),
  patch only changed fields, and a planned task needs `calendarRev` ≥ 1 so a phone sends it to the agenda
  (`newTask` already does it). The Worker never calls Google Calendar itself: the phones sync.
- Personal tasks (`#perso`) go to `users/{uid}/tasks`, for the uid who signed in to the connector.
- Spark quotas (50 000 reads, 20 000 writes a day): reading the whole items memory for each `ajouter_a_la_liste` is
  fine for two people, but do not poll.
- This repo is **public**: no Cloudflare account id, token, OAuth client secret or service-account key in git; they go in
  Cloudflare and GitHub secrets. `.env.example` lists names with empty values only.
- Changing `firestore.rules` (if a new path is needed) requires a test in `test/rules/` and `npm run deploy:rules`
  by the owner before merging.

## Verify
- `npm run typecheck`, `npm test` (and the connector's own tests), `npm run test:rules` if the rules changed.
- `npx wrangler dev` locally, then the MCP Inspector against it (OAuth flow, each tool).
- On the phone: add the connector in claude.ai, ask « ajoute une tâche : test connecteur demain 9h » and « mets du pain
  sur la liste », check both appear in _todo on both phones, the task reaches the agenda, then delete them.

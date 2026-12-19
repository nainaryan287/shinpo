# 進歩 Shinpo — universal progress tracker (PWA)

Track *anything*: a lecture to the second (`1h 05m 36s / 2h 25m 45s`), a book in pages, a project in weighted milestones, reps, streaks, countdowns — or your own multi-measure trackers. Static site (vanilla JS, **no build step, no Node on the server**) + Supabase (auth, Postgres, RLS). Works offline and installs on iPhone.

## 1 · Configure Supabase (2 minutes)
1. Your URL and **publishable (anon)** key are already in **`js/config.js`**. To change project, edit that one file. *Never* put a `service_role`/secret key there — the file is public. RLS protects the data.
2. Supabase Dashboard → **SQL Editor → New query** → paste all of **`supabase_setup.sql`** → **Run**. It is idempotent (safe to re-run).
3. **Authentication → Providers → Email**: keep enabled. For instant sign-up turn **Confirm email** off; otherwise users confirm via email.
4. **Authentication → URL Configuration**: set **Site URL** to your GitHub Pages address (`https://<user>.github.io/<repo>/`) and add the same URL to **Redirect URLs**. Password-reset and confirmation links return there.

## 2 · Deploy on GitHub Pages
1. Create a repo, upload **the contents of this folder** (so `index.html` is at the repo root).
2. **Settings → Pages → Build and deployment → Source: Deploy from a branch → `main` / `(root)`** → Save.
3. Open `https://<user>.github.io/<repo>/`. All paths are relative, routing uses `#/…`, and the service worker scope is `./`, so the sub-folder URL just works. HTTPS is provided by GitHub.
4. After you change files, bump the cache name in `sw.js` (`shinpo-v1-…`) so installed apps refresh; navigation requests are network-first, so most updates arrive on the next open anyway.

Local test: `npx serve .` (service workers need `localhost` or HTTPS).

## 3 · Install on iPhone
Open the site in **Safari → Share → Add to Home Screen**. It launches full-screen with its own icon (`icons/apple-touch-icon.png`). On Android/desktop Chrome use *Install app* (or Settings ▸ Install).

## How it works
| Measurement | Stored as | Input examples |
|---|---|---|
| **Duration** | integer **seconds** (never decimals) | `1h 05m 36s` · `01:05:36` · `25:30` (mm:ss) · `90` (seconds) · `1.5h` · `-5m` · hours may exceed 24 |
| **Number** | exact `numeric`, custom unit & 0–6 decimals, optional negatives, start→target (works for "lose weight 80→70") | `+25 pages` · `12.5` |
| **Percentage** | direct 0–100 slider, or computed from *done / total* | `65` · `+5` |
| **Counter** | cumulative count with tap step and optional daily goal | `+1` · `+10` |
| **Checklist** | nested subtasks, weights, per-item deadlines, reordering | tick items |
| **Date & streak** | countdown to deadline · daily challenge with calendar & streaks · time since start | check in |
| **Custom** | several measures, each with own format/unit/weight; overall = weighted average, lowest, or one primary measure | per-measure forms |

**Source of truth = the activity log** (`progress_entries`). Totals are the baseline plus the sum of entries, recomputed identically in the browser and by database triggers, so editing a past session or deleting a wrong entry always yields correct totals. "Set to 3h" creates a correction entry instead of silently overwriting.
New measurement types need **no schema change**: `kind` is free text and kind-specific settings live in `trackers.config` (JSONB); add a registry entry in `js/engine.js` and UI for it.

**Authentication**: Supabase email + password, persistent session, password reset by email, change email/password, sign out, delete account (`delete_my_account()` RPC). Every table has RLS `user_id = auth.uid()`, and child rows reference `(tracker_id, user_id)` so one user can never attach rows to another's tracker.

**Offline & sync**: all data is cached on the device and edits are applied instantly. Changes queue in an outbox and upload when you're online; then the server state is pulled (on start, focus, reconnect, every 60 s). Conflict rule: last write wins per row; an edit you make while a pull is running is never overwritten. The header chip shows *Synced / Syncing / Offline / N pending / Sync error*.

**Analytics**: filters for date range, category, measurement type and tracker. Cross-tracker charts use only unit-free quantities (% complete, update counts, status counts); time charts only use duration measures; the "by unit" table never adds different units together; a single selected tracker is plotted in its own units (`4h 35m`, `12.5 km`).

## Files
`index.html` · `css/styles.css` · `js/` (`config.js` ← your keys, `engine.js` measurement registry & math, `store.js` local-first store + sync, `actions.js`, `stats.js`, `charts.js`, `views/*`) · `sw.js` · `manifest.webmanifest` · `icons/` · `supabase_setup.sql` · `tests/`

## Testing — what was and wasn't verified
Verified by automated tests included in `tests/` (`npm i && npm test`):
* **Unit (13 groups)**: duration parsing/formatting incl. >24 h and every-second round-trips, decimals (0.1+0.2), progress maths (inverse targets, over-target), checklist weights/nesting, streaks, custom rules.
* **Database (PostgreSQL 16, real execution)**: `supabase_setup.sql` runs cleanly twice; out-of-order sessions, editing/deleting history, baseline changes, stale-offline overwrite correction, exact decimals, custom fields, cascade deletes, **RLS isolation between two users** (read, insert, impersonation, update, delete), `anon` denied, views respect RLS, account deletion. (Tested on vanilla Postgres with a mock `auth` schema — not on a hosted Supabase project.)
* **App (34 checks, jsdom + in-memory fake Supabase)**: every tracker kind created through the real form, validation messages, logging sessions, history edit/delete, checklist consistency, check-ins, duplication, all views render, search/filter, CSV, JSON backup→restore, reload persistence, offline queue → reconnect upload, offline delete, pull merge, mid-pull edit protection, server-rejection handling.

**Not verified (please check on your side):**
* Visual layout/pixel fidelity on real iPhone/Android/desktop browsers — no browser was available when building; layout CSS was written for those targets but **not screenshot-tested**.
* The live Supabase project (auth e-mails, e-mail templates, rate limits), the real Supabase JS client against your project, and password-reset / e-mail-change round trips.
* Service-worker install, "Add to Home Screen" and offline launch on a physical device; GitHub Pages deployment itself.
* Real-network behaviour such as flaky connections; multi-device simultaneous editing beyond the last-write-wins rule.

## Limitations
* Data is cached in `localStorage` (≈5 MB): fine for many thousands of entries, but not unlimited.
* Conflicts are last-write-wins per row (not per field). Checklist progress values are written by the client.
* Offline sign-in works only if you were signed in on that device before; first sign-in/sign-up needs a connection.
* Signing out removes the local cache only when nothing is waiting to upload.
* "Time spent" counts logged sessions/additions on duration measures (not initial values or "set to" corrections).
* Timers keep running if you leave the page, but a phone may suspend the browser; elapsed time is computed from timestamps so it stays correct.

# fitlog

> A strength-training logbook that knows your gym: it records with the plates and machines that gym actually has.
> Offline, no account, and your data leaves with you whenever you want.

**Live demo:** [fit.myronhub.com](https://fit.myronhub.com)
**Android:** Capacitor build — APK available from [Releases](../../releases)

---

## Screenshots

Not captured yet — try the [live demo](https://fit.myronhub.com) instead.
[`docs/screenshots/README.md`](docs/screenshots/README.md) lists the shots to take.

---

## What it does

- **Workout logger** — one pointer runs through the whole session: tap a set number to mark everything up to it done. Drop sets, alternating (superset) pairs, per-exercise variants, and prefill from your last session.
- **Warm-up cards** — an exercise can serve as warm-up, training, or both; warm-up cards sit in their own zone above the working sets and stay out of records and volume.
- **Rest bookmark** — a draggable marker between two sets that shows where you are resting. There is no rest timer.
- **Plates view** — each exercise card draws the bar and plates for the set you're editing; drag the drawing or the number to change the weight. New PRs show live.
- **Gym profiles** — register the plates and machine increments of each gym you train at; weights snap to what that gym can actually load, and machine PRs only compare within the same gym.
- **Records** — personal records per lift with history charts; bodyweight and assisted lifts count as signed loads.
- **Exercise library** — body parts split into sub-regions, drag exercises between them, rename with alias history, merge duplicates.
- **Plan** — a calendar of planned sessions you can start from, and goals whose progress is computed from your training and bodyweight logs.
- **Body data** — bodyweight log, measurements, activity heatmap.
- **Data safety** — automatic backups to a folder you pick on the phone, restore after reinstall, CSV export (opens in Excel), full JSON backup, and import from Strong / Hevy CSV.
- **Global undo / redo** — one pair of buttons covers every change.
- **Bilingual** — English / 中文 throughout (`translations.ts`).
- **Themes** — light / dark / follow system, with five accent colours.
- **Local-first** — everything lives in IndexedDB + localStorage and works fully offline.
- **Optional sync** — the personal build pushes/pulls a single JSON snapshot to an HTTP server you run yourself.

## Editions

| Edition | Build | Data | Network |
|---|---|---|---|
| **solo** | `npm run build:solo` / `npm run apk:solo` | `FitLogDB-solo`, `solo:` keys, persistent | none — every remote path is disabled |
| **personal** | `npm run build:release` / `npm run apk:personal` | `FitLogDB`, unprefixed keys | syncs with your own server |
| **demo** | `npm run build:demo` | `FitLogDB-demo`, `demo:` keys, wiped on every start | none |

solo is the edition meant for other people; personal is the author's own, synced build; demo is the public browser try-out.
The two APK flavours share one `applicationId`, so they cannot be installed side by side.

## Tech stack

| Layer | Choices |
|---|---|
| UI | React 19 · TypeScript · Tailwind CSS |
| Build | Vite 6 · `tsc --noEmit` typecheck |
| Mobile | Capacitor 8 (Android) |
| Storage | IndexedDB (via `services/db.ts`) · localStorage prefs · tombstones for sync-aware deletes |
| Data viz | `recharts` (lazy-loaded) · hand-rolled activity heatmap |
| Offline | Service Worker (`public/sw.js`) + Web App Manifest |
| Testing | pure-rule check scripts · Playwright e2e · manual device checklist |

## Architecture notes

```
App.tsx                    # entry — four tabs (records / workout / plan / profile); all but workout lazy-loaded
src/components/            # UI: Dashboard, NewWorkoutTab, PlanTab, ProfileTab, sheets, modals, data/
src/contexts/              # Avatar, Workout, Goals, Schedule, UserSettings, UiOverlay, ExercisePrefs
src/hooks/                 # sync, undo, gestures, theme, …
src/utils/                 # pure rules: plates, rounding, PR detection, prefill, dates, …
services/
├─ appEnv.ts               # the single source of the data environment and its namespaces
├─ db.ts · appStorage.ts   # IndexedDB access layer · namespaced localStorage
├─ fitlogRemote*.ts, fitlogSyncScheduler.ts, fitlogTombstones.ts
│                          # snapshot client, pull-and-merge, debounced push, delete propagation
├─ fitlogBackup.ts, fitlogAutoBackup.ts, fitlogFolder.ts
│                          # JSON backup, automatic backups, the phone-folder plugin wrapper
├─ fitlogCsvExport.ts, fitlogCsvImport.ts
│                          # CSV export, Strong / Hevy import
├─ undoJournal.ts          # global undo / redo, recorded at the storage write points
└─ fitlogDiag.ts           # diagnostic log export (native shell only)
scripts/                   # check scripts, e2e, build / APK / phone tooling
```

Design docs and the manual device checklist are indexed in [`docs/README.md`](docs/README.md).

## Run locally

**Prerequisites:** npm and Node.js 22+ (`@capacitor/cli` 8 declares `node >=22`; `package.json` itself pins no version).

```powershell
npm install
Copy-Item .env.example .env.local   # then fill in the keys you need
npm run dev                         # http://localhost:3000
```

All env keys are **optional** — the app runs fully offline without them. See [`.env.example`](.env.example) for what each one unlocks.

To work against a throwaway local database instead of a real server, run `node scripts/dev-with-local-db.mjs`: it starts a local dev-only state service plus a Vite server on http://localhost:3100, and keeps its data in `.dev-data/`.

### Commands

```powershell
npm run typecheck        # tsc --noEmit
npm run validate         # typecheck + build
npm run build            # unstamped bundle — resolves to the dev environment
npm run build:release    # prod-stamped bundle (personal edition)
npm run build:solo       # offline bundle (solo edition)
npm run build:demo       # demo bundle
npm run preview          # serve the built bundle
npm run check-remote     # server reachability, dev endpoint; add -- --prod for real data
npm run remote-detail    # dump the remote snapshot — same --prod rule
```

### Tests

Three layers, cheapest first:

- `npm run check` — six pure-rule scripts (type scale, workout pointer model, prefs, logic, data, boot), then the typecheck. About ten seconds, no browser. The workout, logic and data cases live in `scripts/check/<suite>/<topic>.mjs`; run single topics with `node scripts/logic-check.mjs records goals` (likewise `workbench-check.mjs`, `data-check.mjs`).
- `npm run e2e` — runs `check`, then the Playwright key paths against a running dev server (`http://localhost:3000` by default, `E2E_BASE` to change it). The remote is mocked; any request that escapes to a real backend is aborted and fails the run.
- [`docs/manual-check.md`](docs/manual-check.md) — feel, look and animation on a real phone, which scripts cannot judge.

### Android

```powershell
npm run apk:solo         # signed solo APK
npm run apk:personal     # signed personal APK
npm run android          # build, sync and install the personal build on a connected phone
npm run android:reinstall # reinstall the existing APK without rebuilding
npm run android:live     # live reload against the local dev server (development only)
npm run android:connect  # adb over the network instead of USB
npm run android:screen   # same, then mirror the app into a desktop window
npm run gym:ship         # build the personal APK and publish it to a private download page
```

`apk:*` goes through `scripts/build-apk.ps1`, which refuses to package a `dist` whose build stamp (`dist/fitlog-build-env.json`) does not match the flavour, and for solo also proves the APK carries no key and no server address. Release checklist (signing, versionCode, verifying the APK, uploading to Releases): [`docs/release-signing.md`](docs/release-signing.md).

## Data environments

Development never shares storage with real user data. Everything is namespaced by one resolved environment — see [`services/appEnv.ts`](services/appEnv.ts).

| | `dev` | `prod` | solo | demo |
|---|---|---|---|---|
| IndexedDB | `FitLogDB-dev` | `FitLogDB` | `FitLogDB-solo` | `FitLogDB-demo` |
| localStorage | `dev:` prefix | unprefixed | `solo:` prefix | `demo:` prefix |
| Server endpoint | `/api/fitlog/state-dev` | `/api/fitlog/state` | none | none |

**How it is resolved** (first match wins):

1. Demo build (`VITE_FITLOG_DEMO=true`) → offline, locked.
2. Solo build (`VITE_FITLOG_SOLO=true`) → offline, locked.
3. Running inside the Capacitor native container (the phone APK) → **`prod`, locked**. There is no dev-environment phone build: the native check ignores the build stamp.
4. Built with `VITE_FITLOG_ENV=prod`, i.e. `npm run build:release` → **`prod`, locked**.
5. Anything else (`npm run dev`, `npm run build` + `npm run preview`, any browser) → switchable in the app, **defaults to `dev`**.

Defaulting to `dev` is deliberate. Guessing `prod` wrong writes test data into real data and is irreversible; guessing `dev` wrong only hides real data temporarily. Rules 3 and 4 back each other up: a mis-stamped APK is rescued by the native check, and a failed native check is rescued by the stamp.

Further layers, so that a mistake is blocked rather than merely unlikely:

- Storage is physically partitioned, so dev records cannot be merged into the real snapshot even if the endpoint were resolved wrong.
- Every remote read/write funnels through one `remoteFetch()`, which checks the path against the environment and throws in offline builds.
- Snapshots carry an `env` stamp; the client refuses to apply one that does not match.

## Personal sync API (optional)

With `VITE_API_KEY` set, a non-offline build pushes/pulls a single JSON snapshot to an HTTP server you control. Without it, syncing is skipped and the app stays local-only.

- **Base URL:** `VITE_API_URL`, falling back to the default in [`services/fitlogRemote.ts`](services/fitlogRemote.ts) (the author's own server — set your own).
- **Endpoint:** `/api/fitlog/state` (prod) or `/api/fitlog/state-dev` (dev) — chosen by the data environment, not configurable.
- **Auth:** `Authorization: Bearer <key>`. The prod environment uses `VITE_API_KEY`. The dev environment uses `VITE_API_KEY_DEV`, **but only under `npm run dev`** (`MODE=development`), so the dev key never enters a built bundle; everywhere else it falls back to `VITE_API_KEY`.
- **Methods:** `GET` returns `{ schemaVersion: 2, env, ... }` or `404` for an empty remote; `PUT` sends the merged local snapshot with an `X-Fitlog-Env` header.

> **A previewed build cannot sync with the dev endpoint.** `npm run build` + `npm run preview` resolves to the `dev` environment but carries `VITE_API_KEY`, which a server that binds each key to its endpoint rejects. Use `npm run dev` (or the local database above) when you need dev sync.

The server is not part of this repository. What the client relies on it to do (server-side behaviour, not verifiable from here): bind each key to its endpoint and answer **403** for the wrong one; answer **409** to a `PUT` whose `X-Fitlog-Env` header or body `env` does not match the endpoint; and back up the current snapshot before every `PUT`, keeping the last 30.

> **Note on `VITE_*` variables:** Vite inlines them into the client bundle at build time, so any such value is visible to anyone who can open the bundle. Treat `VITE_API_KEY` as authorising only the intended endpoints, and never set `VITE_API_KEY` / `VITE_API_KEY_DEV` in the environment of a public deployment. In demo and solo builds the remote guard is a build-time constant, so the `fetch` branch — and the inlined key with it — is dropped from the bundle.

## Project status

This is a personal project, used daily by the author. Bug reports and PRs welcome. No license file has been added yet. Licenses of the bundled libraries and fonts are listed in the app under Profile → Preferences → About.

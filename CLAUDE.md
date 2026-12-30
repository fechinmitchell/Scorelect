# CLAUDE.md

Guidance for Claude (and humans) working in the Scorelect monorepo.
Scorelect (scorelect.com) is a sports data collection and analytics platform, GAA first,
with soccer, basketball and American football support.

## Rules for every change

- **Never commit to `main`.** Create a feature branch, push it, open a PR. Pushing to `main`
  deploys the frontend to production on Vercel.
- **One feature or fix per PR.** Keep diffs small and focused.
- **Do not touch** `scorelect-backend/render.yaml`, Stripe logic (checkout, subscriptions,
  webhook, Connect) or Firebase security rules unless explicitly asked.
- **Commit messages must not include** `Co-Authored-By` or session attribution lines.
- **This repo is public.** Never commit secrets, `.env` files, service-account JSON or keys.
  If you find one, report it as urgent without printing its value.
- Two developers: Fechin (owner, `fechinmitchell`) and Cathal (`CathalMcC15`).

## Architecture

```
Browser ── React SPA (Vercel) ──┬── Firebase Auth (client SDK, sign-in)
                                ├── Firestore (client SDK, direct reads/writes)
                                └── fetch/axios ──> Flask API (Render, gunicorn)
                                                     ├── Firestore (firebase-admin)
                                                     ├── Stripe (subscriptions, Connect, webhook)
                                                     ├── OpenAI (AI insights)
                                                     └── sklearn xP/xG models, Model Lab
```

- The frontend talks to Firestore directly for a lot of data, and calls the Flask API for
  saved games, datasets, payments, admin settings, xP/xG recalculation and Model Lab.
- Auth: the frontend signs in with Firebase Auth and sends the user's ID token as
  `Authorization: Bearer <idToken>` on some calls. New and changed endpoints must verify that
  token server-side (`firebase_admin.auth.verify_id_token`) and take the uid from it, not from
  the request body.

## Folder map

```
/                          root package.json only pulls bootstrap/framer-motion (likely stray)
scorelect-frontend/        Create React App (react-scripts 5, React 18, react-router 6)
  src/App.js               all routes; API_BASE_URL fallback is http://localhost:5001
  src/firebase.js          Firebase client init from REACT_APP_FIREBASE_* vars
  src/AuthContext.js       onAuthStateChanged + users/{uid} Firestore snapshot
  src/api.js               fetchWithFallback: REACT_APP_API_LOCAL first, then REACT_APP_API_URL
  src/PitchGraphic.js      GAA pitch / shot tagging (largest file, ~4.6k lines)
  src/SoccerPitch.js, BasketballCourt.js, AmericanFootballPitch.js   other sports' pitches
  src/SavedGames.js + components/SavedGamesContext.js                saved games
  src/SportsDataHub.js, PublishDataset.js, UploadDataset.js, UpdateDataset.js,
      DatasetImporter.js, components/DatasetPreview.js               datasets / data hub
  src/AnalysisGAA.js, components/GAAAnalysisDashboard.js, PlayerDataGAA.js,
      TeamDataGAA.js, components/TeamTrends.js, pages/Heatmap*.js    GAA analysis
  src/ModelLab.js          Model Lab UI, rendered as a tab inside AdminSettings (no route of its own);
                           talks to /api/model-lab/*, has a local-mode toggle for localhost:5001
  src/AdminLogin.js, AdminSettings.js, AdminClubs.js                 admin
  src/AIDashboard/         AI GAA dashboard pages
  src/oldfiles/            dead code, not imported
  build/                   committed CRA build output (should not be tracked)
scorelect-backend/         Flask monolith
  app.py                   ~6.4k lines: app setup, CORS, Talisman, Stripe, Firebase, all main routes
  modelbuilder.py          Model Lab blueprint, prefix /api/model-lab
  custom_models.py         custom xP/xG model classes (AVAILABLE_MODELS)
  dataset_import.py        admin spreadsheet import blueprint (token-verified)
  recalc.py, test_model.py offline scripts
  models/<uid>/            committed joblib model artefacts
  gunicorn_config.py       not used by render.yaml's startCommand
  render.yaml              Render service definition (do not edit without asking)
  venv/, env/, __pycache__ committed by mistake (should not be tracked)
```

### Main frontend routes (`src/App.js`)

`/dashboard`, `/pitch` (sport-specific pitch), `/saved-games`, `/sports-datahub`,
`/publish-dataset`, `/analysis`, `/analysis-gaa`, `/analysis/gaa-dashboard`,
`/player-data-gaa`, `/player/:playerName`, `/team-data-gaa`, `/team/:teamName`, `/team-trends`,
`/analysis/heatmap*`, `/admin`, `/admin-login`,
`/admin-settings`, `/club`, `/club/new`, `/join/:code`, `/sessions`, `/session-editor/:id`,
`/players`, `/tagging/manual`, `/ai-dashboard/*`, `/upgrade`, `/success`, `/cancel`,
`/signin`, `/signup`, `/profile`, `/blog/*`.

### Main backend routes

- **Payments (Stripe):** `/create-checkout-session`, `/renew-subscription`,
  `/cancel-subscription`, `/get-subscription`, `/retrieve-session`, `/refresh-subscription-status`,
  `/stripe-webhook`, `/connect-stripe`, `/stripe/callback`, `/purchase-dataset`
- **Users:** `/signup`, `/get-user-data`
- **Saved games:** `/save-game`, `/load-games`, `/load-game-by-id`, `/delete-game`,
  `/move-game`, `/move-game-transaction`, `/migrate-game-counts`
- **Datasets:** `/create-dataset`, `/list-datasets`, `/download-dataset`, `/delete-dataset`,
  `/upload-dataset`, `/update-dataset`, `/preview-dataset`, `/get-user-datasets`,
  `/publish-dataset`, `/published-datasets` (defined twice), `/list-published-datasets`,
  `/download-published-dataset`, `/sample-dataset`, `/delete-published-dataset`,
  `/get-dataset-details`
- **Admin:** `/check-admin-status`, `/dataset-permissions`, `/save-admin-settings`,
  `/admin-users`, `/add-admin-user`, `/remove-admin-user`,
  `/admin-analyze-spreadsheet`, `/admin-import-spreadsheet`
- **Models / xP:** `/recalculate-xpoints`, `/recalculate-target-xpoints`, `/run-xp-model`,
  `/run-advanced-xp-model`, `/run-cmc-model`, `/reset-xp-values`, `/get-model-history`,
  `/fix_y_coordinates`, `/generate-insights` (OpenAI)
- **Model Lab (`/api/model-lab`):** `/custom-models`, `/test-model`, `/run-model`,
  `/datasets`, `/datasets-quick`, `/leaderboard`, `/leaderboard/<entry_id>` (DELETE)
- `/sitemap.xml` (static)

## Environment variables (names only)

Frontend (`scorelect-frontend/.env`, and Vercel project settings):

- `REACT_APP_API_URL` backend base URL (Render). Fallbacks in code vary: some files default to
  `http://localhost:5001`, others to `https://scorelect.onrender.com`.
- `REACT_APP_API_LOCAL` used by `src/api.js` as the first try before `REACT_APP_API_URL`
- `REACT_APP_FIREBASE_API_KEY`, `REACT_APP_FIREBASE_AUTH_DOMAIN`, `REACT_APP_FIREBASE_PROJECT_ID`,
  `REACT_APP_FIREBASE_STORAGE_BUCKET`, `REACT_APP_FIREBASE_MESSAGING_SENDER_ID`,
  `REACT_APP_FIREBASE_APP_ID`
- `REACT_APP_STRIPE_PUBLIC_KEY`

Backend (`scorelect-backend/.env`, loaded by python-dotenv, and Render dashboard):

- `FIREBASE_TYPE`, `FIREBASE_PROJECT_ID`, `FIREBASE_PRIVATE_KEY_ID`, `FIREBASE_PRIVATE_KEY`
  (with literal `\n`), `FIREBASE_CLIENT_EMAIL`, `FIREBASE_CLIENT_ID`, `FIREBASE_AUTH_URI`,
  `FIREBASE_TOKEN_URI`, `FIREBASE_AUTH_PROVIDER_CERT_URL`, `FIREBASE_CLIENT_CERT_URL`,
  `FIREBASE_UNIVERSE_DOMAIN`
- `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`
- `OPENAI_API_KEY`
- `PORT` (set by Render)

`app.py` crashes at import if `FIREBASE_PRIVATE_KEY` is unset (it calls `.replace` on it).
`STRIPE_WEBHOOK_SECRET` and `OPENAI_API_KEY` are not listed in `render.yaml`, so they must be
set directly in the Render dashboard.

## Running locally

Frontend:

```bash
cd scorelect-frontend
npm ci
npm start            # http://localhost:3001 (PORT=3001 is baked into the script)
npm run build        # CI=false so warnings don't fail the build
```

Backend (Python 3.9 to 3.11 recommended; Flask 2.0.1 is old):

```bash
cd scorelect-backend
python3 -m venv .venv && source .venv/bin/activate   # do not commit it
pip install -r requirements.txt
# create .env with the variables above
python app.py        # http://localhost:5001, debug mode
```

The frontend's local fallback and Model Lab "local mode" both expect the backend on port 5001.
CORS allows `localhost:3000`, `localhost:3001`, `scorelect.vercel.app`, `scorelect.com`,
`www.scorelect.com`.

## Deploy flow

- **Frontend:** Vercel builds `scorelect-frontend` on every push to `main` and deploys to
  production. PR branches get Vercel preview deployments. Env vars live in Vercel settings.
- **Backend:** Render service `scorelect-backend` defined in `scorelect-backend/render.yaml`
  (`pip install -r requirements.txt`, then `gunicorn app:app --timeout 120 --workers 2`).
  Secrets are set in the Render dashboard (`sync: false`). Free-tier memory is tight, so avoid
  loading big datasets or models at import time.

## Branches and PRs

- Branch from up-to-date `main`, name it after the change (e.g. `fix/saved-games-delete`).
- Open a PR against `main`; the other developer or Fechin reviews and merges.
- Never force-push someone else's branch. Never merge your own PR without review unless told to.

## Conventions seen in the codebase

- Frontend: plain JavaScript (no TypeScript), function components with hooks, one `.js` + one
  `.css` file per page at the top of `src/`, shared bits in `src/components/`. MUI is the main
  UI kit, with some react-bootstrap and styled-components. Charts use Chart.js, Recharts and D3;
  pitches use Konva (`react-konva`).
- Backend: one big `app.py` with `@app.route` handlers that read `request.json`, return
  `jsonify(...)`, wrap the body in `try/except` and log with `logging`. Newer features live in
  blueprints (`modelbuilder.py`, `dataset_import.py`), which is the preferred pattern for new work.
- Firestore layout seen: `users/{uid}`, `savedGames/{uid}/games/{gameId}`,
  `adminSettings/datasetConfig` (`adminUsers` list).
- No automated tests or CI exist beyond CRA's default `App.test.js`.

## Known gotchas

- `requirements.txt` pins `openai==0.27.2`, but `app.py` does `from openai import OpenAI`
  (a 1.x API). A clean install from `requirements.txt` fails at import.
- `app.py` references undefined names: `check_admin_status` (used by dataset publishing),
  `STRIPE_CLIENT_ID` (Stripe Connect) and `send_from_directory` (`/sitemap.xml`). Those code
  paths raise `NameError` at runtime.
- `/published-datasets` is registered twice; Flask serves the first one.
- Many imports are repeated mid-file in `app.py`; check for an existing helper before adding one.
- Admin rights must be enforced by the backend; never rely on frontend checks alone.
- `scorelect-frontend/build/`, `scorelect-backend/venv/`, `env/` and `__pycache__/` are tracked
  in git; the root `.gitignore` also contains a pasted shell heredoc, so some rules may not apply.
  `npm run build` rewrites the tracked `build/` folder: don't commit those changes.
- Duplicate files from cloud sync (`* 2.js`, `logo512 copy.png`) appear from time to time.
- `npm run build` passes but prints ~340 ESLint warnings (mostly unused vars and hook deps);
  `CI=false` keeps them from failing the Vercel build. Don't add new ones.
- `gunicorn_config.py` exists but Render starts gunicorn with inline flags instead.

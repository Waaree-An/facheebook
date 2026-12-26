# FacheeBook

[![CI](https://github.com/anuwar-abdujebar/facheebook/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/anuwar-abdujebar/facheebook/actions/workflows/ci.yml)

### Make room for learning.

FacheeBook is a student-focused study space for organizing learning materials, building steady study habits, and revisiting what you learn.

[Live site](https://facheebook.onrender.com) · [Open the study app](https://facheebook.onrender.com/app)

![FacheeBook landing page](docs/assets/facheebook-landing.png)

## Mobile app preview

These are browser-emulated mobile views, not captures from a physical Android device.

| Sign in | Home | Study library |
| --- | --- | --- |
| <img src="docs/assets/mobile-signin.png" width="180" alt="Mobile student sign-in screen"> | <img src="docs/assets/mobile-home.png" width="180" alt="Mobile home dashboard with study progress"> | <img src="docs/assets/mobile-library.png" width="180" alt="Mobile study library with reading progress"> |

| Daily plan | Progress and roadmap | Focus timer |
| --- | --- | --- |
| <img src="docs/assets/mobile-today.png" width="180" alt="Mobile daily reading and review goals"> | <img src="docs/assets/mobile-progress.png" width="180" alt="Mobile progress and study roadmap"> | <img src="docs/assets/mobile-timer.png" width="180" alt="Mobile focus sprint timer"> |

## What you can do

- **Organize a study library** with notes, links, and document attachments.
- **Keep moving** with reading progress, daily goals, study dates, and review reminders.
- **Practice actively** with flashcards, quizzes, and a focus timer.
- **Get AI study help** for summaries, quizzes, and study tips using Gemini.
- **Share with the community** by publishing study tips and materials for moderation.
- **Choose local or account-based use.** The library works on-device; Supabase accounts enable supported cloud features.
- **Use the Android app** through the included Capacitor project.

The app is under active development. Features and release readiness should be verified against the current build before distribution.

## Get started

### Requirements

- Node.js and npm
- Android Studio and the Android SDK for Android builds

### Install and run

```bash
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) for the landing page or [http://localhost:3000/app](http://localhost:3000/app) for the study app. `PORT` can be set to use a different port.

The local library is available without cloud credentials. To enable Supabase authentication and cloud features, copy the environment template and set the values for your project:

```powershell
Copy-Item .env.example .env.local
```

For macOS or Linux, use `cp .env.example .env.local`. Keep real credentials in `.env.local`; never commit that file.

## Configuration

| Variable | Purpose |
| --- | --- |
| `VITE_SUPABASE_URL` | Supabase project URL. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key. The legacy `VITE_SUPABASE_ANON_KEY` is also accepted. |
| `GEMINI_API_KEY` | Optional server-side key for real Gemini-generated content. Without it, AI endpoints return labeled fallback content. |
| `GEMINI_MODEL` | Primary Gemini model. |
| `GEMINI_FALLBACK_MODELS` | Comma-separated fallback models. |
| `AI_MAX_ATTEMPTS` | Retry attempts for transient model errors. |
| `AI_ATTEMPT_TIMEOUT_MS` | Per-attempt AI timeout in milliseconds. |
| `AI_TIMEOUT_MS` | Overall AI request timeout in milliseconds. |
| `PORT` | HTTP server port; defaults to `3000`. |
| `PUBLIC_SITE_URL` | Optional public HTTPS origin for canonical metadata and the sitemap. Render's `RENDER_EXTERNAL_URL` is used when this is unset. |
| `VITE_API_BASE_URL` | Hosted API origin embedded in Android web assets at build time. |
| `API_ALLOWED_ORIGINS` | Additional exact browser origins allowed to call the API. |

The server loads `.env` and then `.env.local`, with local values taking precedence. Only Supabase publishable/legacy anon keys belong in `VITE_` variables; never put a Supabase secret or service-role key in browser configuration.

## Build and verify

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Express-backed development server. |
| `npm run build` | Build the Vite frontend and bundle the server to `dist/server.cjs`. |
| `npm start` | Run the production server. |
| `npm run preview` | Preview the frontend build with Vite. |
| `npm test` | Run the unit tests for authentication, cloud sync, and spaced repetition. |
| `npm run lint` | Run TypeScript type-checking (`tsc --noEmit`). |
| `npm run clean` | Remove generated `dist` output. |
| `node smoke-test.cjs` | Run production browser smoke checks; see the script for Chrome and server requirements. |

Before submitting changes, run:

```bash
npm test
npm run lint
npm run build
```

The smoke test checks the production health endpoint and AI responses. It expects a production server at `APP_URL` (default `http://localhost:4002`) and a locally installed Google Chrome; real Gemini response checks also require `GEMINI_API_KEY`.

## AI API

The Express server exposes:

| Endpoint | Purpose |
| --- | --- |
| `GET /api/health` | Readiness information without returning API credentials. |
| `POST /api/study-summary` | Generate study takeaways from material details. |
| `POST /api/ai-generate-quiz` | Generate quiz questions. |
| `POST /api/ai-study-tip` | Generate a study tip. |

AI responses include `source: "ai"` or `source: "fallback"` so clients can distinguish generated content from offline fallback content. `GEMINI_API_KEY` is used by the server and must not be exposed in frontend code.

## Supabase setup

Apply the migrations from `supabase/migrations/` in this order using the Supabase SQL Editor:

1. `202610160001_facheebook_cloud.sql`
2. `202610190001_student_profiles_and_ids.sql`
3. `202610200001_study_data_sync.sql`
4. `202610240001_community_tips.sql`
5. `202610240002_community_materials.sql`
6. `202610240003_community_material_media.sql`
7. `202610240004_community_post_interactions.sql`
8. `202612170001_immutable_student_profile_ids.sql`

Community sharing requires a signed-in Supabase account and the community migrations. Local demo accounts do not publish community posts.

Cloud sync currently covers study-material records and personal study tips, not attachment files or every study feature. Attachments, voice recordings, flashcards, goals, timer state, and other progress data remain local. Existing signed-out data stays on the device until the user explicitly imports it into an account.

## Android

For Android AI/API requests, set `VITE_API_BASE_URL` to the hosted Express server's HTTPS origin before building the web assets. Then build and sync the Capacitor project:

```powershell
npm run build
npx cap sync android
.\android\gradlew.bat -p android assembleDebug --no-daemon
```

Release distribution additionally requires signing, redirect configuration, privacy and data-safety review, and device testing.

## Project layout

```text
src/
  components/       React interface components
  lib/              Authentication and Supabase client
  utils/            Storage, sync, documents, goals, and study logic
supabase/
  migrations/       Database schema and policy migrations
android/            Capacitor Android project
docs/               Setup and product/testing guides, plus sample materials
public/             Static web assets
server.ts           Express API and web server
```

## Further reading

- [Testing guide](docs/TESTING.md)
- [Supabase setup and cloud-data guide](docs/SUPABASE-SETUP.md)
- [Product direction and student usability guide](docs/PRODUCT-AND-USABILITY-GUIDE.md)

## Contributing and license

Bug reports, ideas, and focused improvements are welcome. See [Contributing](CONTRIBUTING.md) for the development checks and pull request expectations, and [Security](SECURITY.md) for private vulnerability reporting.

FacheeBook is licensed under the [MIT License](LICENSE). It permits use, modification, and redistribution, including commercially, provided the copyright and license notice are retained. The software is provided without warranty.

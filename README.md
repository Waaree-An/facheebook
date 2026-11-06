# FacheeBook

### Learn. Organize. Grow.

FacheeBook is a student-centered learning platform built to make academic life more organized, accessible, and productive.

From managing study materials and tracking learning progress to accessing AI-powered study assistance and connecting with other students, FacheeBook brings essential learning tools together in one place.

---

## Overview

FacheeBook is designed around the everyday needs of students, providing tools to support independent learning, academic organization, and collaboration.

### Key Features

- **Personal Dashboard** – A daily starting point for study goals, reminders, upcoming events, and learning activities.
- **Study Library** – Organize, search, manage, and access academic materials.
- **Study Tools** – Access productivity tools, including a study timer and learning progress tracking.
- **AI Study Assistance** – Generate study summaries, quizzes, and study tips using Google's Gemini API.
- **Student Community** – Share learning materials and study tips, interact with other students, and discover shared resources.
- **Cloud Synchronization** – Sync supported study data across devices using authenticated Supabase accounts.
- **Offline Support** – Continue using core library features with locally stored data.
- **Android Application** – Access FacheeBook through its Capacitor-based Android project.

## Screenshots

<!-- Replace these placeholders with actual application screenshots. -->

| Home Dashboard | Study Library |
|:---:|:---:|
| Add home screenshot here | Add library screenshot here |

| Student Community | Study Tools |
|:---:|:---:|
| Add community screenshot here | Add study tools screenshot here |

## Technology Stack

| Component | Technology |
|---|---|
| Frontend | React 19, TypeScript |
| Build Tool | Vite |
| Styling | Tailwind CSS 4 |
| Backend | Node.js, Express 4 |
| Mobile | Capacitor 8 |
| Database & Authentication | Supabase |
| AI Integration | Google GenAI SDK |
| Icons | Lucide React |
| Animations | Motion |
| Build & Development | esbuild, tsx |

Dependencies and their versions are defined in `package.json` and `package-lock.json`.

## Project Structure

```text
FacheeBook/
├── android/                  # Native Android project
├── src/                      # Frontend application source
├── scripts/                  # Development and utility scripts
├── supabase/
│   └── migrations/           # Database migrations
├── server.ts                 # Express server entry point
├── index.html                # Frontend HTML entry point
├── capacitor.config.ts       # Capacitor configuration
├── vite.config.ts            # Vite configuration
├── tsconfig.json             # TypeScript configuration
├── package.json              # Dependencies and npm scripts
├── package-lock.json         # npm lockfile
├── bun.lock                  # Bun lockfile
├── .env.example              # Environment template
└── PROJECT_HANDOVER.md       # Technical handover and project plan
```

## Getting Started

### Prerequisites

- Node.js (compatible with the project dependencies)
- npm
- Git
- Android Studio and Android SDK (for Android development)

### 1. Clone the repository

```bash
git clone YOUR_REPOSITORY_URL
cd FacheeBook
```

Replace `YOUR_REPOSITORY_URL` with the actual repository URL.

### 2. Install dependencies

```bash
npm ci
```

### 3. Configure environment variables

Copy the environment template:

```bash
cp .env.example .env.local
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env.local
```

Edit `.env.local` and configure the variables required for your development environment.

See the Environment Configuration section below.

### 4. Start development

```bash
npm run dev
```

The development command runs the application through `tsx server.ts`.

Inspect the server configuration for the local address and port.

## Environment Configuration

FacheeBook uses environment variables to configure cloud services, AI integration, and server behavior.

| Variable | Purpose |
|---|---|
| `VITE_SUPABASE_URL` | Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key |
| `GEMINI_API_KEY` | Enables actual Gemini AI generation |
| `GEMINI_MODEL` | Primary Gemini model |
| `GEMINI_FALLBACK_MODELS` | Alternative models when the primary is unavailable |
| `AI_MAX_ATTEMPTS` | Retry attempts for transient AI failures |
| `AI_TIMEOUT_MS` | AI request timeout |
| `PORT` | Express server port (default: 3000) |
| `PUBLIC_SITE_URL` | Public HTTPS website origin |
| `VITE_API_BASE_URL` | Hosted API origin for Android builds |
| `API_ALLOWED_ORIGINS` | Additional permitted browser origins |

Not all variables are mandatory. Supabase configuration is needed for cloud features, while `GEMINI_API_KEY` enables actual AI generation.

The server loads `.env` first and `.env.local` afterward, with local values taking precedence.

### Security

- Never commit `.env.local` or other files containing real credentials.
- Keep `.env.example` limited to placeholder values.
- Never expose Supabase service-role credentials in frontend code.
- Use authenticated access and database Row Level Security (RLS) policies for cloud data.
- CORS restrictions do not replace authentication or API security controls.

## Available Commands

| Command | Description |
|---|---|
| `npm run dev` | Start the development server |
| `npm run build` | Build the frontend and bundle the server |
| `npm start` | Run the production server |
| `npm run preview` | Preview the frontend production build |
| `npm run lint` | Run TypeScript type checking |
| `npm run clean` | Remove configured build output |

**Note:** Despite its name, `npm run lint` executes `tsc --noEmit`; it does not run a dedicated linting tool.

The production build generates frontend assets and bundles `server.ts` into `dist/server.cjs`.

## Cloud Synchronization

FacheeBook supports account-based synchronization through Supabase.

Supported synchronized data includes:

- Study materials and their metadata.
- Personal study tips.

Important synchronization behavior:

- Each authenticated account has its own separate library.
- Existing signed-out device data remains local until the user explicitly chooses **Review and import**.
- Import merges records by ID and provides duplicate handling.
- Changes synchronize automatically when online.
- Deletions are represented by synchronization tombstones.
- Conflicting records are resolved using their timestamps, with the account copy winning ties.

**Synchronization limitations:** Attachment files, voice recordings, flashcards, study goals, timer state, and other progress data are not included in the current cloud synchronization implementation.

### Required Database Migrations

Apply the following migrations in order using the Supabase SQL Editor:

```text
202610160001_facheebook_cloud.sql
202610190001_student_profiles_and_ids.sql
202610200001_study_data_sync.sql
```

Community features require additional migrations, also applied in order:

```text
202610240001_community_tips.sql
202610240002_community_materials.sql
202610240003_community_material_media.sql
202610240004_community_post_interactions.sql
```

Refer to `PROJECT_HANDOVER.md` for additional migration and implementation details.

## AI Integration

FacheeBook integrates Google's Gemini API through three server endpoints:

```text
/api/study-summary
/api/ai-generate-quiz
/api/ai-study-tip
```

Every AI response includes a `source` field:

| Source | Meaning |
|---|---|
| `ai` | Content generated by Gemini |
| `fallback` | Sample content provided when AI generation is unavailable |

The application also handles transient upstream failures and quota exhaustion through retry and fallback-model selection.

To inspect available models for your API key:

```bash
node scripts/probe-models.mjs
```

Check server readiness through:

```text
GET /api/health
```

This endpoint reports AI configuration and the available model chain without exposing API credentials.

## Android Development

FacheeBook includes a native Android project powered by Capacitor.

Before building an Android release:

1. Configure the hosted Express API origin.
2. Build the frontend and server.
3. Synchronize the Android project.
4. Build and test the Android application.

Set `VITE_API_BASE_URL` to the hosted Express server's HTTPS origin before building the web assets.

Example PowerShell workflow:

```powershell
npm run build
npx cap sync android
.\android\gradlew.bat -p android assembleDebug --no-daemon
```

For release distribution, complete signing, redirect configuration, privacy policy, data-safety declarations, and Play Console testing.

## Testing and Verification

FacheeBook includes a production smoke-testing script:

```bash
node smoke-test.cjs
```

The script uses headless Chrome and checks server readiness and the three AI endpoints, including whether they return actual AI-generated content.

To use a different host or port, configure `APP_URL`. Its default is:

```text
http://localhost:4002
```

Additional manual verification instructions are available in:

- `FEATURE_TESTING.md`
- `FEATURE_05_STUDY_TIMER.md`

## Development Status

FacheeBook is an actively developed project.

The existing implementation includes local study-data management, account-based synchronization, AI integration, community sharing, study tools, and an Android application project.

However, implementation status should not be confused with release readiness.

The current verification record indicates that edited TypeScript/TSX files passed syntax transpilation, but a complete TypeScript check and production build still need to be run in an environment with successful dependency installation.

Before considering a release, run:

```bash
npm ci
npm run lint
npm run build
```

Also perform functional testing across supported browsers, Android devices, and separate user accounts.

See `PROJECT_HANDOVER.md` for the project audit, known issues, and next-version development plan.

## Contributing

Contributions, suggestions, and bug reports are welcome.

Before making significant changes:

1. Review the existing project structure.
2. Understand the current implementation.
3. Avoid introducing breaking changes to existing local data.
4. Test changes before submitting them.

## License

License information should be added here before public distribution.

---

**FacheeBook — Supporting students beyond the classroom.**

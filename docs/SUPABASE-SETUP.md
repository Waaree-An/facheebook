# Supabase setup and cloud-data guide

FacheeBook uses Supabase for email/password accounts, student profiles, personal study-data sync, and community sharing. Cloud setup is optional for local study workflows. The app does not apply database migrations automatically.

## Configure the app

1. Copy `.env.example` to `.env.local` in the project root.
2. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` to values from your Supabase project. The legacy `VITE_SUPABASE_ANON_KEY` is also supported.
3. Keep `.env.local` private. Only a publishable/anon key belongs in a `VITE_` variable; never put a Supabase secret or service-role key in browser configuration.
4. Restart the development server after changing environment values.

If Supabase is not configured, use **Continue with local library** to work with local study data. Local demo mode does not provide cloud accounts, sync, or community publishing.

## Apply database migrations

Use the Supabase SQL Editor to apply every migration below, in order, to a test project first. Later migrations depend on earlier ones.

1. [`202610160001_facheebook_cloud.sql`](../supabase/migrations/202610160001_facheebook_cloud.sql) — cloud tables and account-scoped row policies.
2. [`202610190001_student_profiles_and_ids.sql`](../supabase/migrations/202610190001_student_profiles_and_ids.sql) — profile fields and database-assigned student IDs.
3. [`202610200001_study_data_sync.sql`](../supabase/migrations/202610200001_study_data_sync.sql) — personal material and study-tip sync tables/columns.
4. [`202610240001_community_tips.sql`](../supabase/migrations/202610240001_community_tips.sql) — approval-based community tips, reporting, and moderation.
5. [`202610240002_community_materials.sql`](../supabase/migrations/202610240002_community_materials.sql) — approval-based community materials.
6. [`202610240003_community_material_media.sql`](../supabase/migrations/202610240003_community_material_media.sql) — private storage for community-material attachments and video links.
7. [`202610240004_community_post_interactions.sql`](../supabase/migrations/202610240004_community_post_interactions.sql) — community comments and likes.
8. [`202612170001_immutable_student_profile_ids.sql`](../supabase/migrations/202612170001_immutable_student_profile_ids.sql) — protects assigned student IDs from being changed.

These scripts change the database and policies. Review them and apply them deliberately; do not assume that a migration ran because the app builds.

## Configure authentication redirects

In Supabase Authentication URL Configuration:

- Set the Site URL to the intended deployed app origin.
- Add the development and production app origins to the allowed redirect URLs.
- Include the `/app` path for password recovery. The app redirects recovery to `/app`; account confirmation uses the current app origin.
- Test email confirmation and password recovery with a test account. Email delivery can be limited by the project's email provider configuration.

For local development, the included server uses `http://localhost:3000`. Add the corresponding local origin and `http://localhost:3000/app` while testing locally. Add the matching HTTPS origin and `/app` path for a deployed web app.

## What is stored in the cloud

- Signed-in users can sync personal study-material records and personal study tips. Existing local data is kept separate until the user explicitly imports it into an account.
- Personal attachment file contents and voice recordings are not part of that sync. Flashcards, goals, timer state, and other independent study progress also remain local.
- Community tips and materials are separate sharing features. Community material attachments use the private `community-materials` storage bucket and the approval/review workflow; they are not personal-library attachments.
- Profile data is stored in the signed-in user's profile row. Do not treat a local demo session as a cloud account.

Community moderation requires an account to be provisioned as a moderator in the database. The community migration includes a commented bootstrap query; use a test account and grant only the role needed.

## Verify before release

Use the [testing guide](TESTING.md) to test signup, confirmation, recovery, account separation, explicit local import, sync conflicts/deletions, community visibility, and moderator actions against a dedicated test project. Verify the deployed redirect URLs and policies. A successful TypeScript check or build is not an end-to-end cloud test.

# Testing FacheeBook

Run automated checks from the project root:

```bash
npm ci
npm test
npm run lint
npm run build
```

`npm test` runs the focused unit tests, including hosting URL configuration. `npm run lint` runs the TypeScript check. The build creates the web app and bundled server; these commands do not verify a live Supabase project or an Android device. The optional `node smoke-test.cjs` checks a running production server and requires Google Chrome; see the script and the README for its environment requirements.

## Local study workflows

Use non-sensitive data. The original [study-skills sample](samples/active-recall-and-spaced-practice.txt) and [algorithms sample](samples/intro-to-algorithms.txt) exercise document upload and study workflows.

- Open the app in local mode. Add, edit, find, filter, and delete a material; verify its details and reading progress after refreshing.
- Upload a sample text file, preview and download it, and confirm that a failed or unsupported upload is reported.
- Create and restore a backup. Import it into test data, repeat the import, and confirm existing records are not duplicated or unexpectedly replaced. Also try a malformed file and cancel an import.
- Exercise flashcards, quiz feedback, the focus timer (including pause, reload, and returning from a background tab), daily goals, reminders, and calendar events.
- Save a study tip and profile change; verify the UI reports failure when an operation cannot be saved.
- Use a narrow viewport and keyboard navigation. Check dialogs, form controls, focus visibility, tap targets, and the on-screen keyboard.

## Authentication and cloud data

Use a dedicated Supabase test project and test accounts only. Complete the setup in [`SUPABASE-SETUP.md`](SUPABASE-SETUP.md) before testing cloud features.

- Test account creation, email confirmation, sign-in, password recovery/update, and sign-out.
- Sign in with two test accounts on one device and verify their personal study data stays separate.
- Check material and personal study-tip sync, edits on another device, deletion, offline changes, and duplicate-ID conflicts. Confirm the app asks before applying conflicting changes.
- Explicitly import an existing local library into an account and verify the local library remains intact.
- Confirm attachment file contents, voice recordings, flashcards, goals, timer state, and other non-material study progress are not represented as synced data.
- Test community post submission, approval-gated visibility, reporting, comments/reactions, and moderator actions only after applying the community migrations and provisioning a test moderator.

Do not use production student data or a production account for these checks. Do not report cloud behavior as verified until it has been tested against the configured project.

## Android release checks

For a device build, set `VITE_API_BASE_URL` as described in the README, then run:

```powershell
npm run build
npx cap sync android
.\android\gradlew.bat -p android assembleDebug --no-daemon
```

Test sign-in and recovery redirects, keyboard resizing, safe areas, file picking, notifications, background/resume behavior, and community uploads on a physical device. A browser-sized viewport is not a physical-device test.

## Record results

For release verification, record the date, app commit, browser/device, test account/project type, checks run, failures, and anything not tested. Keep credentials and personal data out of test notes.

# FacheeBook product and usability guide

This guide describes the product intent and a practical way to learn whether the app is clear and useful for students. It is not a claim that every feature has passed testing; use the [testing guide](TESTING.md) for technical checks.

## Product promise

> Open FacheeBook, know what to study next, and find your study materials without confusion.

FacheeBook should help students spend more time learning and less time losing study time to distractions. Use this promise to guide navigation, feature placement, wording, and future development.

## Organize around two clear places

### Home

Home is the student's daily starting point. It should answer:

- What should I work on today?
- How do I continue what I was studying?
- Am I making progress toward today's goal?
- Is there something important coming up?

Keep Home focused on a clear next action, a small progress summary, useful upcoming work, and a few relevant shortcuts. It should not become a second library, a crowded dashboard, or an endless feed.

### Library

The Library is where students find and manage study materials. Make titles, subjects, status, and progress easy to scan. Keep search and useful filters straightforward, and put less-used editing details out of the way until needed.

### Supporting tools

Flashcards, quizzes, the timer, calendar, tips, roadmap, backup, profile, and account tools support learning but do not all need equal prominence. Keep occasional setup and maintenance actions in a sensible menu. Do not remove a working feature just because it is secondary; make its purpose and location clearer first. Avoid engagement loops and notifications that compete with studying.

## Product and writing principles

1. **Study first:** prominent actions should help a student learn, plan, or continue.
2. **One clear next step:** make the main action on each screen easy to identify.
3. **Simple organization:** Home is for today's work; Library is for finding and managing materials.
4. **Plain language:** prefer short, familiar words and explain unfamiliar terms.
5. **Calm and respectful:** encourage progress without pressure or shame.
6. **Honest feedback:** distinguish data saved on this device from data synced to an account. Never report success when an action failed.
7. **Protect study work:** warn before destructive actions and avoid silently discarding local or unsynced data.
8. **Mobile-friendly:** primary actions, controls, text, and dialogs must work on small screens and with the on-screen keyboard.
9. **Incremental changes:** test focused changes and preserve working behavior unless a deliberate change is approved.

## English and Afaan Oromoo

The first audience includes Ethiopian students, especially Afaan Oromoo speakers and students who may not be comfortable with complex English.

- Use simple English throughout the app.
- Prefer familiar labels such as **Today**, **Study**, **Materials**, **Progress**, and **Settings**.
- Add Afaan Oromoo where wording is clear and checked with Oromo-speaking students.
- **Library / ManKitaa** is one name to explore, not a translation to assume is correct. Ask fluent speakers which wording feels natural, respectful, and easy to read.
- Keep translated labels short enough for mobile navigation.

Ask students whether labels make sense without help, whether they prefer both languages together or a language choice, and whether dates, times, numbers, and reminders are clear.

## A small student usability test

Test with a few students from the intended audience, including Oromo-speaking students where possible. A small test can expose confusing wording and navigation; it does not represent every student's experience.

### Before testing

- Use a test account and non-sensitive sample materials.
- Do not use real student passwords, private documents, or production data.
- Test cloud features only against a configured test project and test accounts.
- Use both a phone-sized screen and a desktop browser.
- Tell the student: “We are testing the app, not you. Please say what you expect and what feels confusing.”

### Ask the student to try

1. Open the app and explain what Home is for.
2. Find a material they were studying and continue it.
3. Find a material for a particular subject or status.
4. Add a material, then find it in the Library.
5. Change its reading progress, leave the app, return, and check whether the change remains.
6. Find a useful study tool, such as flashcards or the timer, without being told where it is.
7. Find where to change a study preference or reminder, if available.
8. Explain whether study data is saved on this device, synced, or unclear.
9. Explain an Afaan Oromoo label, if present.

Do not guide the student immediately. Note where they hesitate, choose the wrong place, or expect something different.

| Task | Finished without help? | Hesitation or confusion | Wording/control | Notes |
| --- | --- | --- | --- | --- |
|  | Yes / Partly / No |  |  |  |

Afterward, ask what felt easiest and hardest to find, what felt unnecessary or distracting, what they expected on Home, and what one change would help them study.

Look for patterns across students rather than treating one preference as proof. Balance findings with the product's purpose and accessibility needs.

## Current implementation boundaries

- The app supports local study workflows and Supabase email/password accounts.
- When configured, personal cloud sync covers study-material records and personal study tips. The user must explicitly import existing local data into an account.
- Personal attachment file contents, voice recordings, flashcards, goals, timer state, and other study progress are not part of that personal cloud sync.
- Community tips and materials use separate Supabase-backed sharing workflows; community material uploads have their own private storage and approval flow.
- Source code and a successful build do not establish that a cloud migration, permissions policy, or end-to-end student workflow has been tested. Verify the configured project and device before making release or reliability claims.

See [Supabase setup](SUPABASE-SETUP.md) for cloud configuration and [testing](TESTING.md) for verification steps.

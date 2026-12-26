# Contributing to FacheeBook

Bug reports, product ideas, and focused improvements are welcome. For questions and early discussion, use GitHub Discussions; use Issues for actionable bugs and feature requests.

## Development setup

1. Install Node.js and npm.
2. Run `npm ci`.
3. Run `npm run dev` to start the local app.
4. Before opening a pull request, run:

   ```bash
   npm test
   npm run lint
   npm run build
   ```

Cloud workflows require a separately configured Supabase test project. Never test with production student data or commit `.env.local`, credentials, or private study materials.

## Optional SonarQube analysis

The SonarQube workflow runs when the repository has a `SONAR_PROJECT_KEY` Actions variable and both `SONAR_TOKEN` and `SONAR_HOST_URL` Actions secrets. Without the project variable, the analysis job is skipped; without either secret, the scan step is skipped with a warning.

## Pull requests

- Keep each pull request focused and explain the user problem it solves.
- Link the related issue when one exists.
- Describe behavior changes and how you tested them; do not claim a check passed unless you ran it.
- Include screenshots for visible UI changes and note the browser/device used.
- Call out database migration, privacy, or account-data implications.
- Do not include generated build output, secrets, or unrelated changes.

The repository is licensed under the [MIT License](LICENSE).

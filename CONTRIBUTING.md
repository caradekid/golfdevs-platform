# Contributing

Thank you. Open an issue before a large change, so we can agree on it first.

- One branch and one pull request per change, with `npm run typecheck` and `npm test` passing.
- If it changes the app, raise the version in `package.json` and describe it in [CHANGELOG.md](CHANGELOG.md): MINOR for
  something new, PATCH for a fix. Merging publishes that release.
- Changes to screens or emails follow [docs/design.md](docs/design.md).
- Code and documents in English. Every sentence shown on screen or emailed goes through `t()` with its translations (`src/lib/i18n/`).

## Contributor agreement

To keep the project's ownership clear, by opening a pull request you agree that:

1. You wrote the contribution, or have the right to submit it (if your employer has rights over your work, you have their permission).
2. You keep your copyright, and grant Eloy RS a perpetual, worldwide, royalty-free, irrevocable licence to use, modify,
   distribute and sublicense your contribution under any licence, including proprietary ones, with the patent rights needed to do so.
3. The project stays available under AGPL-3.0; your contribution is provided as it is, without warranty.

The pull request form asks you to confirm it.

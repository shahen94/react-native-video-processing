# Changesets

Each pull request that changes the published package adds a changeset: a short Markdown file saying how the version should move and what to put in the changelog.

```sh
pnpm changeset
```

Pick `patch` for fixes, `minor` for new features and `major` for breaking changes, then write one or two sentences for users. Commit the generated file with the rest of the pull request. Changes that don't affect the package (CI, the example app, docs) don't need one.

After merging, the Release workflow opens a "Version packages" pull request that collects the pending changesets into `package.json` and `CHANGELOG.md`. Merging that pull request publishes the new version once a maintainer approves the `npm` environment.

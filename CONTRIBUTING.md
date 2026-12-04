# Contributing

Contributions are always welcome, no matter how large or small!

We want this community to be friendly and respectful to each other. Please follow it in all your interactions with the project. Before contributing, please read the [code of conduct](./CODE_OF_CONDUCT.md).

## Development workflow

This project is a monorepo managed with [pnpm workspaces](https://pnpm.io/workspaces). It contains the following packages:

- The library package in the root directory.
- An example app in the `example/` directory.

Tool versions (Node.js, pnpm, the JDK for Android, Ruby for CocoaPods and Maestro) are pinned in [`mise.toml`](./mise.toml). With [mise](https://mise.jdx.dev) installed, run this in the root directory to get them and the dependencies:

```sh
mise install
pnpm install
```

The Android build also needs the Android SDK with NDK 27.1 and CMake, which mise does not manage.

The [example app](/example/) demonstrates usage of the library. You need to run it to test any changes you make.

It is configured to use the local version of the library, so any changes you make to the library's source code will be reflected in the example app. Changes to the library's JavaScript code will be reflected in the example app without a rebuild, but native code changes will require a rebuild of the example app.

If you want to use Android Studio or Xcode to edit the native code, you can open the `example/android` or `example/ios` directories respectively in those editors. To edit the Objective-C or Swift files, open `example/ios/VideoProcessingExample.xcworkspace` in Xcode and find the source files at `Pods > Development Pods > react-native-video-processing`.

To edit the Java or Kotlin files, open `example/android` in Android studio and find the source files at `react-native-video-processing` under `Android`.

You can use various commands from the root directory to work with the project.

To start the packager:

```sh
pnpm example start
```

To run the example app on Android:

```sh
pnpm example android
```

To run the example app on iOS:

```sh
pnpm example ios
```

Run the unit tests:

```sh
pnpm test
```

Make sure your code passes TypeScript:

```sh
pnpm typecheck
```

To check for linting errors, run the following:

```sh
pnpm lint
```

To fix formatting errors, run the following:

```sh
pnpm lint --fix
```

The example app runs a self-test of every API on launch. To run it the way CI does, build the app and run the Maestro flow:

```sh
maestro test example/.maestro/selftest.yaml
```

### Scripts

The `package.json` file contains various scripts for common tasks:

- `pnpm install`: install dependencies.
- `pnpm test`: run the Jest unit tests.
- `pnpm typecheck`: type-check files with TypeScript.
- `pnpm lint`: lint files with [ESLint](https://eslint.org/).
- `pnpm example start`: start the Metro server for the example app.
- `pnpm example android`: run the example app on Android.
- `pnpm example ios`: run the example app on iOS.

### Changesets

If your pull request changes the published package, add a changeset:

```sh
pnpm changeset
```

Choose `patch` for a fix, `minor` for a new feature or `major` for a breaking change, and write a sentence or two for the changelog. Commit the file it creates. CI, example app and docs-only changes don't need one.

### Releasing

Releases are automated by `.github/workflows/release.yml`:

1. When pull requests with changesets reach `master`, the workflow opens or updates a "Version packages" pull request. It bumps `package.json` and writes `CHANGELOG.md` from the pending changesets.
2. Merging that pull request starts the publish job. It waits for a maintainer to approve the `npm` environment, then publishes to npm, tags `vX.Y.Z` and creates a GitHub release with the changelog section.

To publish prereleases, run `pnpm changeset pre enter beta` and commit the result. Versions then come out as `X.Y.Z-beta.N` under the `beta` npm tag. Run `pnpm changeset pre exit` to go back to normal releases.

### Sending a pull request

> **Working on your first pull request?** You can learn how from this _free_ series: [How to Contribute to an Open Source Project on GitHub](https://app.egghead.io/playlists/how-to-contribute-to-an-open-source-project-on-github).

When you're sending a pull request:

- Prefer small pull requests focused on one change.
- Verify that linters and tests are passing.
- Review the documentation to make sure it looks good.
- Follow the pull request template when opening a pull request.
- For pull requests that change the API or implementation, discuss with maintainers first by opening an issue.

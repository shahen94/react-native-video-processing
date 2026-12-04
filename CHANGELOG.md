# react-native-video-processing

## 3.0.0-beta.0

### Major Changes

- [#409](https://github.com/shahen94/react-native-video-processing/pull/409) [`fde3663`](https://github.com/shahen94/react-native-video-processing/commit/fde3663d0a2dc46b3948b7931c56fae1ed4e9751) Thanks [@shahen94](https://github.com/shahen94)! - Rewrite for the React Native New Architecture (RN 0.81+), with one promise-based API on iOS and Android. Processing now uses AVFoundation and Core Image on iOS and Media3 Transformer on Android; the bundled ffmpeg binaries, GPUImage, `VideoPlayer` and `ProcessingManager` are gone. Adds `merge`, `reverse` and `boomerang` on both platforms, a `process()` API that combines them in one encode, progress events, `AbortSignal` cancellation, error codes and a cross-platform `<Trimmer />`. See [MIGRATION.md](https://github.com/shahen94/react-native-video-processing/blob/master/MIGRATION.md) for upgrading from 1.x.

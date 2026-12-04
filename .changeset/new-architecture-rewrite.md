---
"react-native-video-processing": major
---

Rewrite for the React Native New Architecture (RN 0.81+), with one promise-based API on iOS and Android. Processing now uses AVFoundation and Core Image on iOS and Media3 Transformer on Android; the bundled ffmpeg binaries, GPUImage, `VideoPlayer` and `ProcessingManager` are gone. Adds `merge`, `reverse` and `boomerang` on both platforms, a `process()` API that combines them in one encode, progress events, `AbortSignal` cancellation, error codes and a cross-platform `<Trimmer />`. See [MIGRATION.md](https://github.com/shahen94/react-native-video-processing/blob/master/MIGRATION.md) for upgrading from 1.x.

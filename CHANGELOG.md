# react-native-video-processing

## 3.0.0-beta.4

### Patch Changes

- [#430](https://github.com/shahen94/react-native-video-processing/pull/430) [`9db3c70`](https://github.com/shahen94/react-native-video-processing/commit/9db3c70f4db6e941fd0d53e62341d8b91031d7af) Thanks [@shahen94](https://github.com/shahen94)! - Asking for the same remote video several times at once no longer fails with `E_SOURCE`. Each request downloaded its own copy and they collided when storing it; parallel requests now share one download. On iOS, cancelling a job while its source is downloading now rejects with `E_CANCELLED` instead of `E_SOURCE`.

## 3.0.0-beta.3

### Minor Changes

- [#422](https://github.com/shahen94/react-native-video-processing/pull/422) [`afb56b1`](https://github.com/shahen94/react-native-video-processing/commit/afb56b1da715b1c549c1ef16fd71fdfa7d4fe7fd) Thanks [@shahen94](https://github.com/shahen94)! - Adds `blur` and `lut` filters. `blur` takes a radius relative to the frame's shorter side; `lut` applies a 3D lookup table from a `.cube` file. Both work on thumbnails too.

- [#422](https://github.com/shahen94/react-native-video-processing/pull/422) [`afb56b1`](https://github.com/shahen94/react-native-video-processing/commit/afb56b1da715b1c549c1ef16fd71fdfa7d4fe7fd) Thanks [@shahen94](https://github.com/shahen94)! - Adds custom shaders: import a GLSL `.frag` file and use it as a `shader` filter on exports and thumbnails. Wrap your Metro config with `withShaders` from `react-native-video-processing/metro` to compile them.

- [#422](https://github.com/shahen94/react-native-video-processing/pull/422) [`afb56b1`](https://github.com/shahen94/react-native-video-processing/commit/afb56b1da715b1c549c1ef16fd71fdfa7d4fe7fd) Thanks [@shahen94](https://github.com/shahen94)! - Adds `vignette` and `grain` filters. They work anywhere `filters` does, including thumbnails, and run in order with the colour filters.

## 3.0.0-beta.2

### Minor Changes

- [#418](https://github.com/shahen94/react-native-video-processing/pull/418) [`24f3aca`](https://github.com/shahen94/react-native-video-processing/commit/24f3acaa5bf6e61f6a8c7f6efeff19cb7a04a821) Thanks [@shahen94](https://github.com/shahen94)! - Adds colour filters: `brightness`, `contrast`, `saturation`, `hue`, `grayscale`, `sepia` and `invert`, through a new `filters` option on processing calls and thumbnails, plus `presets` (`vintage`, `noir`, `fade`, `vivid`, `warm`) and `filterMatrix()`. Filters follow CSS `filter()` semantics, combine into one pass, and produce the same colours on iOS and Android.

- [#419](https://github.com/shahen94/react-native-video-processing/pull/419) [`1470b97`](https://github.com/shahen94/react-native-video-processing/commit/1470b9761c105f3ab34d025e89673975d6c62685) Thanks [@shahen94](https://github.com/shahen94)! - Adds `ProcessingBuilder` for combining trims, crops, reversals, merges, filters and output options into one export, with `thumbnail()` previews. Edits can be stored as plain data with `toSpec()` and restored with `ProcessingBuilder.fromSpec()`, and `process()` now also accepts that spec. Existing functions, including `process(segments, options)`, are unchanged.

### Patch Changes

- [#418](https://github.com/shahen94/react-native-video-processing/pull/418) [`24f3aca`](https://github.com/shahen94/react-native-video-processing/commit/24f3acaa5bf6e61f6a8c7f6efeff19cb7a04a821) Thanks [@shahen94](https://github.com/shahen94)! - Android thumbnails are now read at full 8-bit colour on Android 9 and later. They were decoded as 16-bit RGB565, which banded gradients and shifted colours by up to 8 levels.

## 3.0.0-beta.1

### Patch Changes

- [#416](https://github.com/shahen94/react-native-video-processing/pull/416) [`9851209`](https://github.com/shahen94/react-native-video-processing/commit/98512099dfe448921aaa871241445c1da7603e02) Thanks [@shahen94](https://github.com/shahen94)! - Plain file paths with characters such as `#`, `?`, `%` or spaces in them now work as sources. They were turned into `file://` URIs without encoding, so a path like `/videos/clip#1.mp4` was cut off at the `#`.

## 3.0.0-beta.0

### Major Changes

- [#409](https://github.com/shahen94/react-native-video-processing/pull/409) [`fde3663`](https://github.com/shahen94/react-native-video-processing/commit/fde3663d0a2dc46b3948b7931c56fae1ed4e9751) Thanks [@shahen94](https://github.com/shahen94)! - Rewrite for the React Native New Architecture (RN 0.81+), with one promise-based API on iOS and Android. Processing now uses AVFoundation and Core Image on iOS and Media3 Transformer on Android; the bundled ffmpeg binaries, GPUImage, `VideoPlayer` and `ProcessingManager` are gone. Adds `merge`, `reverse` and `boomerang` on both platforms, a `process()` API that combines them in one encode, progress events, `AbortSignal` cancellation, error codes and a cross-platform `<Trimmer />`. See [MIGRATION.md](https://github.com/shahen94/react-native-video-processing/blob/master/MIGRATION.md) for upgrading from 1.x.

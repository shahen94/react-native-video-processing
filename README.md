## react-native-video-processing

[![npm version](https://badge.fury.io/js/react-native-video-processing.svg)](https://badge.fury.io/js/react-native-video-processing) ![npm package](https://img.shields.io/npm/dm/react-native-video-processing.svg)

Trim, crop, compress, merge, reverse and thumbnail videos on iOS and Android, using the platforms' own media stacks: AVFoundation + Core Image on iOS, Media3 Transformer on Android. No ffmpeg binaries.

- One promise-based API, identical on both platforms
- Progress callbacks and `AbortSignal` cancellation
- A cross-platform `<Trimmer />` component
- TypeScript, Turbo Module (New Architecture)

> **Upgrading from 1.x?** v3 is a rewrite with a new API. See [MIGRATION.md](MIGRATION.md).

### Requirements

| | Minimum |
|---|---|
| React Native | 0.81, New Architecture (tested on 0.88) |
| iOS | 15.1 |
| Android | API 24 |

### Installation

v3 is in beta, so install it from the `beta` tag (the default `latest` tag is still 1.x):

```sh
npm install react-native-video-processing@beta   # or yarn / pnpm / bun
cd ios && pod install
```

Nothing else to link. Expo apps need a development build (`npx expo prebuild`); Expo Go is not supported.

### Usage

```ts
import {
  getVideoInfo,
  getThumbnails,
  trim,
  crop,
  compress,
  merge,
  reverse,
  boomerang,
} from 'react-native-video-processing';

const info = await getVideoInfo('file:///path/to/video.mp4');
// { duration, width, height, rotation, frameRate, bitrate, fileSize, hasAudio, videoCodec }

const { uri } = await trim(source, { startTime: 2, endTime: 7.5 });

await compress(source, {
  width: 1280, // fits inside 1280 wide, keeping the aspect ratio; never upscales
  bitrate: 2_500_000,
  removeAudio: true,
  onProgress: (progress) => console.log(progress), // 0…1
});

await crop(source, { x: 0, y: 0, width: 720, height: 720 }, { endTime: 10 });
await merge([first, second, third]);
await reverse(source, { startTime: 0, endTime: 3 });
await boomerang(source, { endTime: 2 });

const thumbnails = await getThumbnails(source, { count: 10 }, { maxHeight: 120 });
```

Every operation writes an H.264/AAC `.mp4` to the app's cache directory and resolves with its `file://` URI. Move it somewhere permanent if you need to keep it.

#### Sources

A source can be a `file://` URI or absolute path, an `http(s)://` URL (downloaded first), a `content://` URI on Android, `{ uri }`, or a `require()`d asset. `ph://` Photos URIs aren't supported; most pickers can return a file URI instead.

#### Cancelling

```ts
const controller = new AbortController();
const job = compress(source, { signal: controller.signal });
controller.abort(); // job rejects with code E_CANCELLED and partial output is deleted
```

#### Combining operations

`ProcessingBuilder` puts several operations into one export:

```ts
import { ProcessingBuilder, presets } from 'react-native-video-processing';

const { uri } = await new ProcessingBuilder(clip)
  .trim(2, 8)
  .crop({ x: 0, y: 280, width: 1080, height: 1080 })
  .append(outro, (c) => c.trim(0, 2))
  .filter(presets.vintage)
  .resize({ width: 720 })
  .bitrate(2_000_000)
  .export({ onProgress: setProgress });
```

- `trim`, `crop` and `reverse` change the most recently added clip. Calling `trim` or `crop` again narrows the earlier one: `trim(2, 8).trim(1, 3)` keeps seconds 3 to 5 of the source.
- `filter`, `resize`, `bitrate` and `removeAudio` apply to the whole result. Frames always go through crop, then filters, then scaling, whatever order you call the methods in; only the order of `filter` calls matters.
- `append` adds a clip, and `boomerang` adds the current clip played backwards.
- Every method returns a new builder, so a base edit can be branched, for example to preview several looks with `thumbnail(time)`.

`toSpec()` turns an edit into plain data that can be stored as JSON, and `ProcessingBuilder.fromSpec(spec)` reads it back. `process(spec)` runs a spec directly:

```ts
import { process } from 'react-native-video-processing';

await process({
  clips: [
    { source: intro, endTime: 2 },
    { source: clip, startTime: 5, endTime: 9, crop: { x: 0, y: 280, width: 1080, height: 1080 } },
    { source: clip, startTime: 5, endTime: 9, reverse: true },
  ],
  filters: presets.warm,
  width: 720,
  bitrate: 2_000_000,
});
```

`trim`, `crop`, `merge`, `reverse` and `boomerang`, and the original `process(segments, options)` form, all still work and build the same edits.

The output takes the size of the first segment (after cropping), fitted inside `width`/`height`. Later segments are letterboxed to that size.

Crop rectangles are in display pixels with a top-left origin, so a portrait phone video is cropped the way it appears on screen.

Reversed segments are silent. `boomerang` output is silent.

#### Filters

Filters go in `filters`, on any processing call and on thumbnails, so a filter picker can show previews that match the export:

```ts
import { compress, getThumbnail, presets } from 'react-native-video-processing';

await compress(source, {
  filters: [
    { type: 'saturation', amount: -0.3 },
    { type: 'contrast', amount: 0.2 },
  ],
});

await compress(source, {
  filters: [...presets.vintage, { type: 'vignette', amount: 0.5 }],
});

const preview = await getThumbnail(source, 1, { filters: presets.noir });
```

| Filter | Options | Neutral value |
|---|---|---|
| `brightness`, `contrast`, `saturation` | `amount` from -1 to 1 | 0 |
| `hue` | `degrees` | 0 |
| `grayscale`, `sepia`, `invert` | `amount` from 0 to 1, default 1 | 0 |
| `vignette` | `amount` from 0 to 1; `radius` from 0 to 1, default 0.5 | `amount` 0 |
| `grain` | `amount` from 0 to 1 | 0 |
| `blur` | `radius` from 0 to 0.1, as a fraction of the frame's shorter side | 0 |
| `lut` | `source`: a `.cube` file, as a URI, path or `require()` | none |
| `shader` | `shader`: an imported `.frag` file; `params`: its values | none |

Filters apply in order, after cropping. The colour filters behave like CSS `filter()` functions, and adjacent ones are combined into a single colour matrix, so a long list costs no more than one filter. `vignette` darkens towards the corners, starting `radius` of the way out from the centre. `grain` adds film grain that changes every frame. `blur` is a Gaussian blur whose standard deviation is `radius` times the frame's shorter side, so it looks the same at any resolution. `lut` maps colours through a 3D lookup table from a `.cube` file (up to 65 points per side, input domain 0–1), as exported by most grading tools. Each of these four costs one GPU pass, and so does each custom shader.

To `require()` a `.cube` file, add the extension to Metro's asset types:

```js
// metro.config.js
config.resolver.assetExts.push('cube');
```

`presets` has `vintage`, `noir`, `fade`, `vivid` and `warm`, which are plain filter lists you can extend. `filterMatrix(filters)` returns the combined 4×5 matrix of a list of colour filters, for showing the same look elsewhere in your UI.

#### Custom shaders

Write your own effect as a GLSL function in a `.frag` file. It's compiled for both platforms while Metro bundles your app, with nothing else to install:

```glsl
// vhs.frag
uniform float uAmount;

vec4 effect(sampler2D image, vec2 uv) {
  float shift = uAmount * 0.01 * sin(uv.y * 200.0 + uTime * 6.0);
  vec4 colour = sampleImage(image, uv);
  colour.r = sampleImage(image, uv + vec2(shift, 0.0)).r;
  colour.b = sampleImage(image, uv - vec2(shift, 0.0)).b;
  return colour;
}
```

```ts
import vhs from './vhs.frag';

await compress(source, {
  filters: [{ type: 'shader', shader: vhs, params: { uAmount: 0.6 } }],
});
```

Wrap your Metro config, then restart Metro:

```js
// metro.config.js
const { withShaders } = require('react-native-video-processing/metro');

module.exports = withShaders(mergeConfig(getDefaultConfig(__dirname), config));
```

For TypeScript, add `/// <reference types="react-native-video-processing/frag" />` to a `.d.ts` file in your project.

Inside `effect`, `uv` runs from (0, 0) at the top left to (1, 1) at the bottom right, and you can use:

- `sampleImage(image, uv)`: the frame's colour at `uv`, clamped at the edges. `texture` and `texture2D` do the same.
- `uTime`: seconds since the start of the output. It's approximate in reversed segments.
- `uResolution` and `uPixel`: the frame's size in pixels, and the size of one pixel in `uv` units.
- Your own `uniform`s: `float`, `vec2`, `vec3`, `vec4` or `mat4`. Each one needs a value in `params`, which is a number or an array of numbers.

Loops need constant bounds, because Android runs GLSL ES 1.00. Mistakes are reported by Metro with the file, and the line where there is one.

#### Errors

Rejections carry a `code`:

| Code | Meaning |
|---|---|
| `E_INVALID_OPTIONS` | Bad options, such as a crop outside the frame or a start past the end |
| `E_SOURCE` | The source can't be found, downloaded or read |
| `E_CANCELLED` | Aborted through the `signal` |
| `E_PROCESSING` | Decoding or encoding failed |

### Trimmer

```tsx
import { Trimmer } from 'react-native-video-processing';

<Trimmer
  source={uri}
  minDuration={1}
  maxDuration={15}
  currentTime={playerTime} // optional playhead
  onChange={({ startTime, endTime }) => seek(startTime)}
  onChangeEnd={(range) => setRange(range)}
/>;
```

It fetches the duration and fills its width with thumbnails. Pass `duration` if you already have it. Styling props: `height`, `handleWidth`, `themeColor`, `overlayColor`, `playheadColor`, `style`.

For playback, use [`react-native-video`](https://github.com/TheWidlarzGroup/react-native-video) or [`expo-video`](https://docs.expo.dev/versions/latest/sdk/video/).

### Development

```sh
mise install    # Node, pnpm, JDK, Ruby and Maestro, as pinned in mise.toml
pnpm install
pnpm test       # Jest unit tests
pnpm typecheck && pnpm lint
pnpm example ios       # or: pnpm example android
```

The example app runs a self-test of every API against the clips in `example/assets/fixtures` on launch and shows pass/fail for each. CI runs it on an iOS simulator and an Android emulator through Maestro (`example/.maestro/selftest.yaml`). Regenerate the clips with `scripts/make-fixtures.sh`.

##
If this project was helpful to you, please <html>
 <a href="https://www.buymeacoffee.com/FnENSxi" target="_blank"><img src="https://bmc-cdn.nyc3.digitaloceanspaces.com/BMC-button-images/custom_images/yellow_img.png" alt="Buy Me A Coffee" style="height: auto !important;width: auto;" ></a>
 </html>

## License

MIT

## react-native-video-processing

[![npm version](https://badge.fury.io/js/react-native-video-processing.svg)](https://badge.fury.io/js/react-native-video-processing) ![npm package](https://img.shields.io/npm/dm/react-native-video-processing.svg)

Trim, crop, compress, merge, reverse, filter and thumbnail videos on iOS and Android, using the platforms' own media stacks: AVFoundation + Core Image on iOS, Media3 Transformer on Android. No ffmpeg binaries.

- One promise-based API, identical on both platforms
- `ProcessingBuilder` combines any number of changes into one export
- Filters, LUTs and your own GLSL shaders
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

Start a `ProcessingBuilder` with a video, add the changes you want, and call `export()`:

```ts
import { ProcessingBuilder } from 'react-native-video-processing';

const { uri } = await new ProcessingBuilder('file:///path/to/video.mp4')
  .trim(2, 8)
  .resize({ width: 720 })
  .export();
```

All the changes go into one export, so you don't re-encode the video once per change. The result is an H.264/AAC `.mp4` in the app's cache directory, and `uri` is its `file://` URI. Move it somewhere permanent if you need to keep it.

A source can be a `file://` URI or absolute path, an `http(s)://` URL (downloaded first), a `content://` URI on Android, `{ uri }`, or a `require()`d asset. `ph://` Photos URIs aren't supported; most pickers can return a file URI instead.

### Examples

**One change:** [compress](#compress) · [resize](#resize) · [trim](#trim) · [crop](#crop) · [remove the audio](#remove-the-audio) · [reverse](#reverse) · [boomerang](#boomerang) · [merge](#merge) · [add filters](#add-filters)

**Around an export:** [show progress](#show-progress) · [cancel](#cancel) · [get thumbnails](#get-thumbnails) · [read video info](#read-video-info)

**Several changes:** [combining](#combining)

In all of them, `video` is any source, and everything comes from the same import:

```ts
import {
  ProcessingBuilder,
  presets,
  getThumbnail,
  getThumbnails,
  getVideoInfo,
} from 'react-native-video-processing';
```

#### Compress

```ts
await new ProcessingBuilder(video).export();
```

With no options, the bitrate follows the source and is capped at about 6 Mbps for 1080p at 30 fps, so camera footage shrinks. Choose a smaller size, a lower bitrate or both for a smaller file:

```ts
await new ProcessingBuilder(video)
  .resize({ width: 1280 })
  .bitrate(2_500_000) // bits per second
  .export();
```

#### Resize

```ts
await new ProcessingBuilder(video).resize({ width: 720 }).export();
await new ProcessingBuilder(video).resize({ height: 480 }).export();
await new ProcessingBuilder(video).resize({ width: 1280, height: 1280 }).export();
```

The video is fitted inside the box you give. It keeps its aspect ratio and is never scaled up.

#### Trim

```ts
await new ProcessingBuilder(video).trim(2, 7.5).export(); // seconds 2 to 7.5
await new ProcessingBuilder(video).trim(5).export(); // from second 5 to the end
```

#### Crop

```ts
await new ProcessingBuilder(video)
  .crop({ x: 0, y: 280, width: 1080, height: 1080 })
  .export();
```

The rectangle is in display pixels from the top left, so a portrait phone video is cropped the way it appears on screen. To crop the largest centred square:

```ts
const { width, height } = await getVideoInfo(video);
const side = Math.min(width, height);

await new ProcessingBuilder(video)
  .crop({ x: (width - side) / 2, y: (height - side) / 2, width: side, height: side })
  .export();
```

#### Remove the audio

```ts
await new ProcessingBuilder(video).removeAudio().export();
```

#### Reverse

```ts
await new ProcessingBuilder(video).reverse().export();
```

Reversed clips are silent.

#### Boomerang

```ts
await new ProcessingBuilder(video).trim(0, 2).boomerang().export();
```

This plays the clip forwards, then backwards. The whole output is silent.

#### Merge

```ts
await new ProcessingBuilder(first).append(second).append(third).export();
```

The output takes the size of the first clip. Clips with another shape are letterboxed to fit.

#### Add filters

```ts
// A ready-made look: vintage, noir, fade, vivid or warm
await new ProcessingBuilder(video).filter(presets.vintage).export();

// Your own mix, applied in this order
await new ProcessingBuilder(video)
  .filter({ type: 'saturation', amount: -0.3 }, { type: 'contrast', amount: 0.2 })
  .export();

// A look with more on top
await new ProcessingBuilder(video)
  .filter(presets.noir, { type: 'vignette', amount: 0.5 }, { type: 'grain', amount: 0.2 })
  .export();
```

See [Filters](#filters) for the full list, including blur and LUTs, and [Custom shaders](#custom-shaders) for writing your own.

#### Show progress

```ts
await new ProcessingBuilder(video)
  .resize({ width: 720 })
  .export({ onProgress: (progress) => setProgress(progress) }); // 0 to 1
```

#### Cancel

```ts
const controller = new AbortController();
const job = new ProcessingBuilder(video).export({ signal: controller.signal });

controller.abort(); // job rejects with code E_CANCELLED and partial output is deleted
```

#### Get thumbnails

```ts
const { uri } = await getThumbnail(video, 1.5); // the frame at 1.5 seconds
const strip = await getThumbnails(video, { count: 10 }, { maxHeight: 120 }); // evenly spaced
```

#### Read video info

```ts
const info = await getVideoInfo(video);
// { uri, duration, width, height, rotation, frameRate, bitrate, fileSize, hasAudio, videoCodec }
```

### Combining

Chain any of the methods above. These are complete edits you can start from.

**Trim and compress**, for an upload:

```ts
await new ProcessingBuilder(video)
  .trim(0, 30)
  .resize({ width: 1280 })
  .bitrate(2_500_000)
  .export();
```

**Trim, crop and mute**, for a square, silent clip in a feed:

```ts
await new ProcessingBuilder(video)
  .trim(2, 8)
  .crop({ x: 0, y: 420, width: 1080, height: 1080 })
  .resize({ width: 720 })
  .removeAudio()
  .export();
```

**Crop, filter and compress:**

```ts
await new ProcessingBuilder(video)
  .crop({ x: 0, y: 420, width: 1080, height: 1080 })
  .filter(presets.warm)
  .bitrate(2_000_000)
  .export();
```

**Boomerang with a look:**

```ts
await new ProcessingBuilder(video)
  .trim(3, 4.5)
  .boomerang()
  .filter(presets.vivid)
  .resize({ width: 720 })
  .export();
```

**Merge clips with their own trim, crop or direction:**

```ts
await new ProcessingBuilder(intro)
  .trim(0, 2)
  .append(video, (clip) => clip.trim(5, 9).crop({ x: 0, y: 420, width: 1080, height: 1080 }))
  .append(video, (clip) => clip.trim(5, 9).reverse())
  .append(outro)
  .export();
```

**Everything at once:**

```ts
const { uri } = await new ProcessingBuilder(video)
  .trim(2, 8)
  .crop({ x: 0, y: 420, width: 1080, height: 1080 })
  .append(outro, (clip) => clip.trim(0, 2))
  .filter(presets.vintage, { type: 'vignette', amount: 0.4 })
  .resize({ width: 720 })
  .bitrate(2_000_000)
  .removeAudio()
  .export({ onProgress: setProgress, signal: controller.signal });
```

**Preview several looks, then export one.** Every method returns a new builder, so one edit can branch into many:

```ts
const edit = new ProcessingBuilder(video).trim(2, 8).resize({ width: 720 });

const previews = await Promise.all([
  edit.filter(presets.vintage).thumbnail(1, { maxWidth: 200 }),
  edit.filter(presets.noir).thumbnail(1, { maxWidth: 200 }),
  edit.filter(presets.warm).thumbnail(1, { maxWidth: 200 }),
]);

await edit.filter(presets.noir).export();
```

`thumbnail` shows the first clip with the filters. It doesn't apply crops.

**Save an edit and finish it later:**

```ts
const saved = JSON.stringify(edit.toSpec());

await ProcessingBuilder.fromSpec(JSON.parse(saved)).export();
```

This works when every source is a string or `{ uri }`, because `require()`d asset numbers can change between builds.

#### How methods combine

| Method | Applies to | Called again |
|---|---|---|
| `trim`, `crop` | The last clip added | Narrows the earlier one: `trim(2, 8).trim(1, 3)` keeps seconds 3 to 5 |
| `reverse` | The last clip added | Turns it back |
| `append` | Adds a clip | Adds another |
| `boomerang` | Adds the last clip again, reversed, and mutes the output | Adds it once more, forwards |
| `filter` | The whole output | Adds more filters after the earlier ones |
| `resize`, `bitrate` | The whole output | Replaces the earlier value |
| `removeAudio` | The whole output | No change |

Frames always go through crop, then filters, then scaling, whatever order you call the methods in.

#### In a component: `useVideoProcessing`

The hook keeps an edit in a component, as an alternative to `ProcessingBuilder`:

```tsx
import { Button, Text } from 'react-native';
import {
  presets,
  Trimmer,
  useVideoProcessing,
  VideoPreview,
} from 'react-native-video-processing';

function Editor({ source }: { source: string }) {
  const [video, uri, edit] = useVideoProcessing(source);

  const save = async () => {
    edit.compress({ width: 720 });
    await edit.export();
  };

  return (
    <>
      <VideoPreview edit={video} style={{ aspectRatio: 16 / 9 }} loop />
      <Trimmer
        source={source}
        onChange={({ startTime, endTime }) => edit.trim(startTime, endTime)}
      />
      <Button title="Noir" onPress={() => edit.filter(presets.noir)} />
      <Button title="Save" onPress={save} />
      {uri && <Text>Saved to {uri}</Text>}
    </>
  );
}
```

- `video` is the current edit, for `VideoPreview`.
- `uri` is the exported file. It's `null` until `export()` finishes, and again once the edit changes.
- `edit` has the builder's methods, plus `compress({ width, height, bitrate })` and `reset()`. It stays the same object between renders.

**Calling a method again replaces what it set before**, so you can call it from a slider or a trimmer. That's different from the builder, where a second `trim` narrows the first and `filter` adds to the list:

- `edit.trim` and `edit.crop` always count from the original video.
- `edit.filter(a, b)` sets all the filters, and `edit.filter()` removes them.
- `edit.reverse(false)`, `edit.boomerang(false)` and `edit.removeAudio(false)` undo those changes.
- `edit.append` is the exception: each call adds another clip.

Passing a different `source` starts a new edit.

#### Single-call functions

For one change, these do the same as the builder. They take the output options (`width`, `height`, `bitrate`, `removeAudio`, `filters`) plus `onProgress` and `signal`. `crop`, `reverse` and `boomerang` also take `startTime` and `endTime`.

| Function | Same as |
|---|---|
| `compress(video, options)` | `new ProcessingBuilder(video).export()` |
| `trim(video, { startTime, endTime, ...options })` | `.trim(startTime, endTime)` |
| `crop(video, rect, options)` | `.crop(rect)` |
| `reverse(video, options)` | `.reverse()` |
| `boomerang(video, options)` | `.boomerang()` |
| `merge([first, second], options)` | `.append(second)` |
| `process(spec)` | `ProcessingBuilder.fromSpec(spec)` |

### Filters

Pass filters to `.filter()`, one or several at a time. They work on exports and on thumbnails, so a filter picker can show previews that match the export:

```ts
import { ProcessingBuilder, presets } from 'react-native-video-processing';

const edit = new ProcessingBuilder(video).filter(
  presets.vintage,
  { type: 'blur', radius: 0.01 },
  { type: 'lut', source: require('./teal-orange.cube') }
);

const preview = await edit.thumbnail(1);
const { uri } = await edit.export();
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

### Custom shaders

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

await new ProcessingBuilder(video)
  .filter({ type: 'shader', shader: vhs, params: { uAmount: 0.6 } })
  .export();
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

### Errors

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

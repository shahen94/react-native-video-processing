import { ProcessingBuilder, type ClipBuilder } from './ProcessingBuilder';
import type {
  CropRect,
  Filter,
  JobOptions,
  ProcessResult,
  VideoSource,
} from './types';

/**
 * The state behind `useVideoProcessing`. It lives outside React so that a call
 * made right after another, like `edit.compress()` then `edit.export()`, sees it.
 */
export function createEditStore(source: VideoSource): EditStore {
  const untouched: EditState = {
    builder: new ProcessingBuilder(source),
    uri: null,
  };
  const listeners = new Set<() => void>();
  let settings: EditSettings = {};
  let state = untouched;

  const setState = (next: EditState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };
  const change = (changes: EditSettings): VideoEdit => {
    const next = { ...settings, ...changes };
    // Throws for invalid values, before anything has changed.
    const builder = buildEdit(source, next);
    settings = next;
    setState({ builder, uri: null });
    return edit;
  };

  const edit: VideoEdit = {
    trim: (startTime, endTime) => change({ trim: [startTime, endTime] }),
    crop: (crop) => change({ crop }),
    reverse: (reverse = true) => change({ reverse }),
    boomerang: (boomerang = true) => change({ boomerang }),
    append: (clip, configure) =>
      change({ appended: [...(settings.appended ?? []), [clip, configure]] }),
    filter: (...filters) => change({ filters: filters.flat() }),
    compress: ({ width, height, bitrate } = {}) =>
      change({ size: toSize(width, height), bitrate }),
    resize: ({ width, height }) => change({ size: { width, height } }),
    bitrate: (bitrate) => change({ bitrate }),
    removeAudio: (removeAudio = true) => change({ removeAudio }),
    reset: () => {
      settings = {};
      setState(untouched);
      return edit;
    },
    export: async (options) => {
      const exported = state.builder;
      const result = await exported.export(options);
      const isStillCurrent = state.builder === exported;
      if (isStillCurrent) {
        setState({ builder: exported, uri: result.uri });
      }
      return result;
    },
  };

  return {
    edit,
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

function buildEdit(
  source: VideoSource,
  settings: EditSettings
): ProcessingBuilder {
  const { trim, crop, size, bitrate, filters = [], appended = [] } = settings;
  let builder = new ProcessingBuilder(source);

  if (trim) {
    builder = builder.trim(...trim);
  }
  if (crop) {
    builder = builder.crop(crop);
  }
  if (settings.reverse) {
    builder = builder.reverse();
  }
  if (settings.boomerang) {
    builder = builder.boomerang();
  }
  builder = appended.reduce(
    (edited, [clip, configure]) => edited.append(clip, configure),
    builder
  );
  if (filters.length > 0) {
    builder = builder.filter(filters);
  }
  if (size) {
    builder = builder.resize(size);
  }
  if (bitrate !== undefined) {
    builder = builder.bitrate(bitrate);
  }
  return settings.removeAudio ? builder.removeAudio() : builder;
}

function toSize(width?: number, height?: number): Size | undefined {
  const hasSize = width !== undefined || height !== undefined;
  return hasSize ? { width, height } : undefined;
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * Changes an edit in place. Unlike `ProcessingBuilder`, calling a method again
 * replaces what it set before, so it can be called from a slider or a trimmer.
 * The object stays the same between renders, and its methods can be chained.
 */
export type VideoEdit = {
  /** Seconds in the source video. */
  trim: (startTime: number, endTime?: number) => VideoEdit;
  /** Display pixels of the source, origin top-left. */
  crop: (rect: CropRect) => VideoEdit;
  /** Plays the video backwards, without sound. Pass `false` to undo it. */
  reverse: (enabled?: boolean) => VideoEdit;
  /** Plays the video forwards, then backwards, without sound. Pass `false` to undo it. */
  boomerang: (enabled?: boolean) => VideoEdit;
  /** Adds a clip after the video. This one adds up: each call adds another clip. */
  append: (
    source: VideoSource,
    configure?: (clip: ClipBuilder) => ClipBuilder
  ) => VideoEdit;
  /** Sets all the filters. Pass several to combine them, or none to remove them. */
  filter: (...filters: Array<Filter | Filter[]>) => VideoEdit;
  /** Sets the size and bitrate together. Anything left out goes back to its default. */
  compress: (options?: Size & { bitrate?: number }) => VideoEdit;
  resize: (size: Size) => VideoEdit;
  bitrate: (bitsPerSecond: number) => VideoEdit;
  /** Pass `false` to undo it. */
  removeAudio: (enabled?: boolean) => VideoEdit;
  /** Goes back to the unedited video. */
  reset: () => VideoEdit;
  /** Runs the edit as it is now. The hook's `uri` is set when it finishes. */
  export: (options?: JobOptions) => Promise<ProcessResult>;
};

type Size = { width?: number; height?: number };

type EditSettings = {
  trim?: [startTime: number, endTime?: number];
  crop?: CropRect;
  reverse?: boolean;
  boomerang?: boolean;
  appended?: Array<
    [VideoSource, ((clip: ClipBuilder) => ClipBuilder) | undefined]
  >;
  filters?: Filter[];
  size?: Size;
  bitrate?: number;
  removeAudio?: boolean;
};

type EditState = {
  builder: ProcessingBuilder;
  /** The exported file, until the edit changes again. */
  uri: string | null;
};

type EditStore = {
  edit: VideoEdit;
  getState: () => EditState;
  subscribe: (listener: () => void) => () => void;
};

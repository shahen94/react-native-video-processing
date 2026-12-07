import {
  useEffect,
  useImperativeHandle,
  useRef,
  type ComponentRef,
  type Ref,
} from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { VideoProcessingError } from '../errors';
import type { VideoProcessingErrorCode } from '../types';
import { toPreviewProps, type PreviewEdit } from './previewProps';
import NativePreview, {
  Commands,
} from './VideoProcessingPreviewNativeComponent';

/**
 * Plays an edit with its trim, crop and filters applied live, without
 * exporting it. Changing the filters keeps the playback position.
 */
export function VideoPreview({
  edit,
  paused = false,
  muted = false,
  loop = false,
  onLoad,
  onProgress,
  onEnd,
  onError,
  ref,
  style,
  testID,
}: VideoPreviewProps) {
  const native = useRef<ComponentRef<typeof NativePreview>>(null);
  const { props, error } = checkEdit(edit);
  const reportError = useRef(onError);

  useEffect(() => {
    reportError.current = onError;
  });

  useEffect(() => {
    if (error) {
      reportError.current?.(error);
    }
    // A new error object is made on every render; its message says whether it changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error?.message]);

  useImperativeHandle(
    ref,
    () => ({
      seek: (time) => {
        if (native.current) {
          Commands.seek(native.current, time);
        }
      },
    }),
    []
  );

  if (!props) {
    return <View style={style} testID={testID} />;
  }
  return (
    <NativePreview
      ref={native}
      style={style}
      testID={testID}
      clip={props.clip}
      output={props.output}
      paused={paused}
      muted={muted || props.isSilent}
      loop={loop}
      onPreviewLoad={({ nativeEvent: { duration, width, height } }) =>
        onLoad?.({ duration, width, height })
      }
      onPreviewProgress={({ nativeEvent: { currentTime, duration } }) =>
        onProgress?.({ currentTime, duration })
      }
      onPreviewEnd={() => onEnd?.()}
      onPreviewError={({ nativeEvent: { code, message } }) =>
        onError?.(
          new VideoProcessingError(code as VideoProcessingErrorCode, message)
        )
      }
    />
  );
}

function checkEdit(edit: PreviewEdit): CheckedEdit {
  try {
    return { props: toPreviewProps(edit) };
  } catch (error) {
    if (error instanceof VideoProcessingError) {
      return { error };
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type VideoPreviewProps = {
  /** The edit to play, as passed to `process` or built with `ProcessingBuilder`. One clip, not reversed. */
  edit: PreviewEdit;
  paused?: boolean;
  muted?: boolean;
  /** Starts again at the end instead of stopping on the last frame. */
  loop?: boolean;
  /** The trimmed duration in seconds, and the cropped size in pixels. */
  onLoad?: (event: PreviewLoadEvent) => void;
  /** Called about ten times a second during playback, and after seeking. */
  onProgress?: (event: PreviewProgressEvent) => void;
  /** Called at the end of the clip, unless `loop` is set. */
  onEnd?: () => void;
  onError?: (error: VideoProcessingError) => void;
  ref?: Ref<VideoPreviewRef>;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

export type VideoPreviewRef = {
  /** Seconds from the start of the trimmed clip. */
  seek: (time: number) => void;
};

export type PreviewLoadEvent = {
  duration: number;
  width: number;
  height: number;
};

/** Seconds from the start of the trimmed clip. */
export type PreviewProgressEvent = {
  currentTime: number;
  duration: number;
};

type CheckedEdit = {
  props?: ReturnType<typeof toPreviewProps>;
  error?: VideoProcessingError;
};

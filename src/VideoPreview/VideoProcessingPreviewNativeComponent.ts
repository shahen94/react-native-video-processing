import {
  codegenNativeCommands,
  codegenNativeComponent,
  type CodegenTypes,
  type HostComponent,
  type ViewProps,
} from 'react-native';
import type * as React from 'react';

type LoadEvent = Readonly<{
  duration: CodegenTypes.Double;
  width: CodegenTypes.Int32;
  height: CodegenTypes.Int32;
}>;

type ProgressEvent = Readonly<{
  currentTime: CodegenTypes.Double;
  duration: CodegenTypes.Double;
}>;

type ErrorEvent = Readonly<{
  code: string;
  message: string;
}>;

export interface NativeProps extends ViewProps {
  /** A NativeSegment. Changing it loads the clip again. */
  clip: CodegenTypes.UnsafeMixed;
  /** A NativeOutput, of which only `effects` is read. Changing it keeps the playback position. */
  output: CodegenTypes.UnsafeMixed;
  paused?: CodegenTypes.WithDefault<boolean, false>;
  muted?: CodegenTypes.WithDefault<boolean, false>;
  loop?: CodegenTypes.WithDefault<boolean, false>;
  onPreviewLoad?: CodegenTypes.DirectEventHandler<LoadEvent>;
  onPreviewProgress?: CodegenTypes.DirectEventHandler<ProgressEvent>;
  onPreviewEnd?: CodegenTypes.DirectEventHandler<null>;
  onPreviewError?: CodegenTypes.DirectEventHandler<ErrorEvent>;
}

type ComponentType = HostComponent<NativeProps>;

interface NativeCommands {
  seek: (
    viewRef: React.ElementRef<ComponentType>,
    time: CodegenTypes.Double
  ) => void;
}

export const Commands: NativeCommands = codegenNativeCommands<NativeCommands>({
  supportedCommands: ['seek'],
});

export default codegenNativeComponent<NativeProps>('VideoProcessingPreview');

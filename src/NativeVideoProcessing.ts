import {
  TurboModuleRegistry,
  type CodegenTypes,
  type TurboModule,
} from 'react-native';

export default TurboModuleRegistry.getEnforcing<Spec>('VideoProcessing');

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type NativeVideoInfo = {
  uri: string;
  duration: number;
  width: number;
  height: number;
  rotation: number;
  frameRate: number;
  bitrate: number;
  fileSize: number;
  hasAudio: boolean;
  videoCodec: string;
};

export type NativeThumbnail = {
  uri: string;
  time: number;
  width: number;
  height: number;
};

export type NativeProcessResult = {
  uri: string;
};

export type NativeProgressEvent = {
  jobId: string;
  progress: number;
};

export interface Spec extends TurboModule {
  getVideoInfo(source: string): Promise<NativeVideoInfo>;
  getThumbnails(
    source: string,
    times: ReadonlyArray<number>,
    options: CodegenTypes.UnsafeObject
  ): Promise<ReadonlyArray<NativeThumbnail>>;
  process(
    jobId: string,
    segments: ReadonlyArray<CodegenTypes.UnsafeObject>,
    output: CodegenTypes.UnsafeObject
  ): Promise<NativeProcessResult>;
  cancel(jobId: string): void;

  readonly onProgress: CodegenTypes.EventEmitter<NativeProgressEvent>;
}

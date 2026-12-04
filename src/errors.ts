import type { VideoProcessingErrorCode } from './types';

export class VideoProcessingError extends Error {
  readonly code: VideoProcessingErrorCode;

  constructor(code: VideoProcessingErrorCode, message: string) {
    super(message);
    this.name = 'VideoProcessingError';
    this.code = code;
  }
}

export function invalidOptions(message: string): VideoProcessingError {
  return new VideoProcessingError('E_INVALID_OPTIONS', message);
}

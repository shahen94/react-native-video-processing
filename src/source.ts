import { Image } from 'react-native';
import { invalidOptions } from './errors';
import type { VideoSource } from './types';

export function resolveSource(source: VideoSource): string {
  const uri = extractUri(source);
  if (!uri) {
    throw invalidOptions('source must be a non-empty URI, path or asset');
  }
  return uri.startsWith('/') ? `file://${uri}` : uri;
}

function extractUri(source: VideoSource): string | undefined {
  if (typeof source === 'number') {
    return Image.resolveAssetSource(source)?.uri;
  }
  if (typeof source === 'string') {
    return source.trim();
  }
  return source?.uri?.trim();
}

import { invalidOptions } from '../errors';
import { ProcessingBuilder } from '../ProcessingBuilder';
import {
  toNativeOutput,
  toNativeSegment,
  type NativeOutput,
  type NativeSegment,
} from '../validation';
import type { ProcessingSpec } from '../types';

/** Checks an edit the way `process` does, and keeps what a preview needs from it. */
export function toPreviewProps(edit: PreviewEdit): PreviewProps {
  const spec = edit instanceof ProcessingBuilder ? edit.toSpec() : edit;
  const [clip, ...others] = spec?.clips ?? [];

  if (!clip || others.length > 0) {
    throw invalidOptions('VideoPreview plays edits with exactly one clip');
  }
  if (clip.reverse) {
    throw invalidOptions('VideoPreview cannot play reversed clips');
  }
  const { effects, removeAudio } = toNativeOutput(spec);

  return {
    clip: toNativeSegment(clip, 0),
    output: effects ? { effects } : {},
    isSilent: removeAudio === true,
  };
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type PreviewEdit = ProcessingBuilder | ProcessingSpec;

type PreviewProps = {
  clip: NativeSegment;
  output: Pick<NativeOutput, 'effects'>;
  isSilent: boolean;
};

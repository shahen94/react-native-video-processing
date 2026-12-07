import { useState, useSyncExternalStore } from 'react';
import type { ProcessingBuilder } from './ProcessingBuilder';
import { resolveSource } from './source';
import type { VideoSource } from './types';
import { createEditStore, type VideoEdit } from './videoEdit';

/**
 * Keeps an edit of `source` in a component. Returns the current edit, which
 * `VideoPreview` plays; the exported file's URI, which is `null` until `export`
 * finishes and again once the edit changes; and the methods that change it.
 *
 * A different `source` starts a new edit.
 */
export function useVideoProcessing(
  source: VideoSource
): [video: ProcessingBuilder, uri: string | null, edit: VideoEdit] {
  const key = resolveSource(source);
  const [current, setCurrent] = useState(() => newEdit(key, source));
  let { store } = current;

  if (current.key !== key) {
    const next = newEdit(key, source);
    store = next.store;
    setCurrent(next);
  }
  const { builder, uri } = useSyncExternalStore(
    store.subscribe,
    store.getState,
    store.getState
  );

  return [builder, uri, store.edit];
}

function newEdit(key: string, source: VideoSource) {
  return { key, store: createEditStore(source) };
}

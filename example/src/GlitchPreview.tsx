import { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import {
  getThumbnails,
  getVideoInfo,
  ProcessingBuilder,
  type VideoSource,
} from 'react-native-video-processing';
import glitch from './shaders/glitch.frag';

const FRAMES_PER_SECOND = 12;

/** Exports `source` through glitch.frag, then loops over frames of the exported file. */
export function GlitchPreview({ source }: GlitchPreviewProps) {
  const [frames, setFrames] = useState<string[]>([]);
  const [current, setCurrent] = useState(0);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let isCurrent = true;
    exportFrames(source).then(
      (uris) => isCurrent && setFrames(uris),
      (reason) => isCurrent && setError(String(reason))
    );
    return () => {
      isCurrent = false;
    };
  }, [source]);

  useEffect(() => {
    if (frames.length === 0) {
      return;
    }
    const timer = setInterval(
      () => setCurrent((index) => (index + 1) % frames.length),
      1000 / FRAMES_PER_SECOND
    );
    return () => clearInterval(timer);
  }, [frames]);

  return (
    <View style={styles.container} testID="glitch-preview">
      <Text style={styles.heading}>Custom shader: glitch.frag</Text>
      <View style={styles.screen}>
        {frames.map((uri, index) => (
          <Image
            key={uri}
            source={{ uri }}
            fadeDuration={0}
            style={[styles.frame, index !== current && styles.hidden]}
          />
        ))}
      </View>
      {error && <Text style={styles.error}>{error}</Text>}
    </View>
  );
}

async function exportFrames(source: VideoSource): Promise<string[]> {
  const { uri } = await new ProcessingBuilder(source)
    .filter({ type: 'shader', shader: glitch, params: { uAmount: 0.8 } })
    .resize({ width: 640 })
    .removeAudio()
    .export();
  const { duration } = await getVideoInfo(uri);
  const thumbnails = await getThumbnails(uri, {
    count: Math.round(duration * FRAMES_PER_SECOND),
  });
  return thumbnails.map((thumbnail) => thumbnail.uri);
}

const styles = StyleSheet.create({
  container: { gap: 8, paddingBottom: 12 },
  heading: { color: '#fff', fontSize: 17, fontWeight: '600' },
  screen: {
    aspectRatio: 16 / 9,
    backgroundColor: '#222',
    borderRadius: 8,
    overflow: 'hidden',
  },
  frame: { position: 'absolute', width: '100%', height: '100%' },
  hidden: { opacity: 0 },
  error: { color: '#ff8a80', fontSize: 12 },
});

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type GlitchPreviewProps = {
  source: VideoSource;
};

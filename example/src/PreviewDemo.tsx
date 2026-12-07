import { useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  ProcessingBuilder,
  VideoPreview,
  type PreviewProgressEvent,
  type TrimRange,
  type VideoPreviewRef,
  type VideoSource,
} from 'react-native-video-processing';
import glitch from './shaders/glitch.frag';

/** Plays `source` through glitch.frag live; the slider changes the shader's `uAmount`. */
export function PreviewDemo({ source, range }: PreviewDemoProps) {
  const preview = useRef<VideoPreviewRef>(null);
  const [amount, setAmount] = useState(0.8);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState<PreviewProgressEvent>();
  const [error, setError] = useState<string>();

  const clip = new ProcessingBuilder(source);
  const trimmed = range ? clip.trim(range.startTime, range.endTime) : clip;
  const edit = trimmed.filter({
    type: 'shader',
    shader: glitch,
    params: { uAmount: amount },
  });

  return (
    <View style={styles.container}>
      <Text style={styles.heading}>VideoPreview: glitch.frag</Text>
      <VideoPreview
        ref={preview}
        testID="video-preview"
        style={styles.screen}
        edit={edit}
        paused={paused}
        loop
        muted
        onProgress={setProgress}
        onError={(reason) => setError(`${reason.code}: ${reason.message}`)}
      />
      <View style={styles.controls}>
        <Pressable
          testID="preview-toggle"
          onPress={() => setPaused((value) => !value)}
        >
          <Text style={styles.button}>{paused ? 'Play' : 'Pause'}</Text>
        </Pressable>
        <Pressable
          testID="preview-restart"
          onPress={() => preview.current?.seek(0)}
        >
          <Text style={styles.button}>Restart</Text>
        </Pressable>
        <Text testID="preview-time" style={styles.caption}>
          {progress
            ? `${progress.currentTime.toFixed(1)} / ${progress.duration.toFixed(1)}s`
            : 'Loading…'}
        </Text>
      </View>
      <Slider testID="preview-amount" value={amount} onChange={setAmount} />
      <Text testID="preview-amount-value" style={styles.caption}>
        Strength {amount.toFixed(2)}
      </Text>
      {error && <Text style={styles.error}>{error}</Text>}
    </View>
  );
}

/** A 0–1 slider, so the example doesn't need a dependency for one. */
function Slider({ value, onChange, testID }: SliderProps) {
  const width = useRef(1);
  const pan = useMemo(() => {
    const move = (x: number) =>
      onChange(Math.min(1, Math.max(0, x / width.current)));
    let startX = 0;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: ({ nativeEvent }) => {
        startX = nativeEvent.locationX;
        move(startX);
      },
      onPanResponderMove: (_, { dx }) => move(startX + dx),
    });
  }, [onChange]);

  return (
    <View
      testID={testID}
      style={styles.slider}
      onLayout={({ nativeEvent }) => {
        width.current = nativeEvent.layout.width;
      }}
      {...pan.panHandlers}
    >
      <View
        pointerEvents="none"
        style={[styles.fill, { width: `${value * 100}%` }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 8, paddingBottom: 12 },
  heading: { color: '#fff', fontSize: 17, fontWeight: '600' },
  screen: { aspectRatio: 16 / 9, borderRadius: 8, overflow: 'hidden' },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  button: { color: '#F5A623', fontSize: 16, fontWeight: '600' },
  caption: { color: '#aaa', fontVariant: ['tabular-nums'] },
  slider: {
    height: 28,
    borderRadius: 14,
    backgroundColor: '#333',
    overflow: 'hidden',
  },
  fill: { height: '100%', backgroundColor: '#F5A623' },
  error: { color: '#ff8a80', fontSize: 12 },
});

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type PreviewDemoProps = {
  source: VideoSource;
  range?: TrimRange;
};

type SliderProps = {
  value: number;
  onChange: (value: number) => void;
  testID: string;
};

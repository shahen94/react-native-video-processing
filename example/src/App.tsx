import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  Trimmer,
  useVideoProcessing,
  type TrimRange,
} from 'react-native-video-processing';
import { FilterGallery } from './FilterGallery';
import { PreviewDemo } from './PreviewDemo';
import { cases, runSelfTest, type CaseResult } from './selfTest';

const landscape = require('../assets/fixtures/landscape.mp4');

export default function App({ isVirtualDevice = false }: AppProps) {
  const [results, setResults] = useState<CaseResult[]>([]);
  const [range, setRange] = useState<TrimRange>();
  const [video, uri, edit] = useVideoProcessing(landscape);
  const isDone = results.length === cases.length;
  const failed = results.filter((result) => !result.passed);
  const failures = failed.length;
  const skips = results.filter((result) => result.skipped).length;

  useEffect(() => {
    runSelfTest({ isVirtualDevice }, (result) =>
      setResults((previous) => [...previous, result])
    ).then((all) => {
      console.log(`SELFTEST ${JSON.stringify(all)}`);
    });
  }, [isVirtualDevice]);

  return (
    <View style={styles.screen}>
      <View style={styles.section}>
        <Text style={styles.heading}>Trimmer</Text>
        <View style={styles.padded}>
          <Trimmer
            testID="trimmer"
            source={landscape}
            minDuration={0.5}
            onChange={(next) => {
              setRange(next);
              edit.trim(next.startTime, next.endTime);
            }}
            currentTime={range?.startTime}
          />
          <Text style={styles.caption}>
            {range
              ? `${range.startTime.toFixed(2)}s – ${range.endTime.toFixed(2)}s`
              : 'Drag a handle'}
          </Text>
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.heading}>Filters</Text>
        <FilterGallery source={landscape} time={1.5} />
      </View>

      <Text testID="selftest-summary" style={styles.heading}>
        {isDone
          ? failures === 0
            ? `All ${cases.length} passed${skips > 0 ? ` (${skips} skipped)` : ''}`
            : `${failures} of ${cases.length} failed`
          : `Running ${results.length + 1} of ${cases.length}…`}
      </Text>
      {failures > 0 && (
        <Text testID="selftest-failures" style={styles.failures}>
          {failed
            .map((result) => `❌ ${result.name}: ${result.detail}`)
            .join('\n')}
        </Text>
      )}
      <ScrollView contentContainerStyle={styles.results}>
        {/* Waits for the self-test, so the two don't compete for decoders. */}
        {isDone && <PreviewDemo video={video} uri={uri} edit={edit} />}
        {results.map((result) => (
          <View key={result.name} style={styles.row}>
            <Text style={styles.name}>
              {resultIcon(result)} {result.name} ({result.ms} ms)
            </Text>
            <Text style={styles.detail}>{result.detail}</Text>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

function resultIcon(result: CaseResult): string {
  if (result.skipped) {
    return '⏭️';
  }
  return result.passed ? '✅' : '❌';
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#111', paddingTop: 64 },
  section: { paddingVertical: 12, gap: 8 },
  padded: { paddingHorizontal: 16, gap: 8 },
  heading: {
    color: '#fff',
    fontSize: 17,
    fontWeight: '600',
    paddingHorizontal: 16,
  },
  caption: { color: '#aaa', fontVariant: ['tabular-nums'] },
  results: { padding: 16, gap: 10 },
  row: { gap: 2 },
  name: { color: '#fff' },
  detail: { color: '#888', fontSize: 12 },
  failures: {
    color: '#ff8a80',
    fontSize: 12,
    paddingHorizontal: 16,
    paddingTop: 6,
  },
});

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type AppProps = {
  isVirtualDevice?: boolean;
};

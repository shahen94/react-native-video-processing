import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Trimmer, type TrimRange } from 'react-native-video-processing';
import { FilterGallery } from './FilterGallery';
import { cases, runSelfTest, type CaseResult } from './selfTest';

const landscape = require('../assets/fixtures/landscape.mp4');

export default function App({ isVirtualDevice = false }: AppProps) {
  const [results, setResults] = useState<CaseResult[]>([]);
  const [range, setRange] = useState<TrimRange>();
  const isDone = results.length === cases.length;
  const failures = results.filter((result) => !result.passed).length;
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
            onChange={setRange}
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
      <ScrollView contentContainerStyle={styles.results}>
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
});

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type AppProps = {
  isVirtualDevice?: boolean;
};

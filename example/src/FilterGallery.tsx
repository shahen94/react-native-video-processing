import { useEffect, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  getThumbnail,
  presets,
  type Filter,
  type VideoSource,
} from 'react-native-video-processing';

const LOOKS: Look[] = [
  { name: 'original', filters: [] },
  ...Object.entries(presets).map(([name, filters]) => ({ name, filters })),
  { name: 'invert', filters: [{ type: 'invert' }] },
  { name: 'vignette', filters: [{ type: 'vignette', amount: 0.8 }] },
  { name: 'grain', filters: [{ type: 'grain', amount: 0.4 }] },
];

/** One frame of `source` through each preset, rendered natively by getThumbnail({ filters }). */
export function FilterGallery({ source, time }: FilterGalleryProps) {
  const [previews, setPreviews] = useState<Record<string, string>>({});

  useEffect(() => {
    let isCurrent = true;
    LOOKS.forEach((look) => {
      getThumbnail(source, time, {
        maxHeight: 240,
        filters: look.filters,
      }).then(
        (thumbnail) => {
          if (isCurrent) {
            setPreviews((previous) => ({
              ...previous,
              [look.name]: thumbnail.uri,
            }));
          }
        },
        (error) => console.warn(`Preview for ${look.name} failed`, error)
      );
    });
    return () => {
      isCurrent = false;
    };
  }, [source, time]);

  return (
    <ScrollView
      horizontal
      contentContainerStyle={styles.row}
      showsHorizontalScrollIndicator={false}
    >
      {LOOKS.map((look) => (
        <View
          key={look.name}
          style={styles.item}
          testID={`filter-${look.name}`}
        >
          {previews[look.name] ? (
            <Image source={{ uri: previews[look.name] }} style={styles.image} />
          ) : (
            <View style={[styles.image, styles.placeholder]} />
          )}
          <Text style={styles.label}>{look.name}</Text>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { gap: 10, paddingHorizontal: 16 },
  item: { alignItems: 'center', gap: 4 },
  image: { width: 128, height: 72, borderRadius: 6 },
  placeholder: { backgroundColor: '#222' },
  label: { color: '#ccc', fontSize: 12 },
});

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type Look = { name: string; filters: Filter[] };

type FilterGalleryProps = {
  source: VideoSource;
  time: number;
};

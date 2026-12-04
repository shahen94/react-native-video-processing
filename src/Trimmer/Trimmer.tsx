import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  Image,
  PanResponder,
  PixelRatio,
  StyleSheet,
  View,
  type ColorValue,
  type LayoutChangeEvent,
  type PanResponderInstance,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { getThumbnails, getVideoInfo } from '../VideoProcessing';
import { resolveSource } from '../source';
import type { Thumbnail, VideoSource } from '../types';
import {
  initialRange,
  moveEnd,
  moveStart,
  offsetToTime,
  thumbnailCount,
  timeToOffset,
  type TrimRange,
} from './trimmerMath';

export function Trimmer({
  source,
  duration: durationProp,
  startTime,
  endTime,
  minDuration = 0,
  maxDuration = Number.POSITIVE_INFINITY,
  currentTime,
  height = 56,
  handleWidth = 16,
  themeColor = '#F5A623',
  overlayColor = 'rgba(0, 0, 0, 0.6)',
  playheadColor = '#FFFFFF',
  onChange,
  onChangeEnd,
  style,
  testID,
}: TrimmerProps) {
  const uri = resolveSource(source);
  const [fetchedDuration, setFetchedDuration] = useState<number>();
  const [width, setWidth] = useState(0);
  const [thumbnails, setThumbnails] = useState<Thumbnail[]>([]);
  const [range, setRange] = useState<TrimRange>({ startTime: 0, endTime: 0 });

  const duration = durationProp ?? fetchedDuration ?? 0;
  const trackWidth = Math.max(0, width - handleWidth * 2);
  const limits = useMemo(
    () => ({ duration, minDuration, maxDuration }),
    [duration, minDuration, maxDuration]
  );

  useEffect(() => {
    if (durationProp !== undefined) {
      return;
    }
    let isCurrent = true;
    getVideoInfo(uri).then(
      (info) => isCurrent && setFetchedDuration(info.duration),
      () => isCurrent && setFetchedDuration(0)
    );
    return () => {
      isCurrent = false;
    };
  }, [uri, durationProp]);

  useEffect(() => {
    setRange(initialRange({ startTime, endTime }, limits));
    // Re-seed only when the video changes, not on every parent render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uri, duration]);

  useEffect(() => {
    const count = thumbnailCount(trackWidth, height);
    if (count === 0 || duration <= 0) {
      return;
    }
    let isCurrent = true;
    getThumbnails(
      uri,
      { count, endTime: duration },
      { maxHeight: PixelRatio.getPixelSizeForLayoutSize(height) }
    ).then(
      (images) => isCurrent && setThumbnails(images),
      () => isCurrent && setThumbnails([])
    );
    return () => {
      isCurrent = false;
    };
  }, [uri, duration, trackWidth, height]);

  const latest = useRef({ range, limits, trackWidth, onChange, onChangeEnd });
  latest.current = { range, limits, trackWidth, onChange, onChangeEnd };

  const startResponder = useEdgeResponder('start', latest, setRange);
  const endResponder = useEdgeResponder('end', latest, setRange);

  const startOffset = timeToOffset(range.startTime, duration, trackWidth);
  const endOffset = timeToOffset(range.endTime, duration, trackWidth);
  const isPlayheadVisible = currentTime !== undefined && duration > 0;

  return (
    <View
      testID={testID}
      style={[styles.container, { height }, style]}
      onLayout={(event: LayoutChangeEvent) =>
        setWidth(event.nativeEvent.layout.width)
      }
    >
      <View style={[styles.track, { left: handleWidth, width: trackWidth }]}>
        {thumbnails.map((thumbnail) => (
          <Image
            key={`${thumbnail.time}`}
            testID={testID && `${testID}-thumbnail`}
            source={{ uri: thumbnail.uri }}
            style={[
              styles.thumbnail,
              { width: trackWidth / thumbnails.length },
            ]}
          />
        ))}
      </View>

      <View
        pointerEvents="none"
        style={[
          styles.overlay,
          {
            left: handleWidth,
            width: startOffset,
            backgroundColor: overlayColor,
          },
        ]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.overlay,
          {
            left: handleWidth + endOffset,
            width: trackWidth - endOffset,
            backgroundColor: overlayColor,
          },
        ]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.selection,
          {
            left: handleWidth + startOffset,
            width: endOffset - startOffset,
            borderColor: themeColor,
          },
        ]}
      />

      {isPlayheadVisible && (
        <View
          pointerEvents="none"
          style={[
            styles.playhead,
            {
              left:
                handleWidth + timeToOffset(currentTime, duration, trackWidth),
              backgroundColor: playheadColor,
            },
          ]}
        />
      )}

      <View
        testID={testID && `${testID}-start-handle`}
        hitSlop={HANDLE_HIT_SLOP}
        style={[
          styles.handle,
          {
            left: startOffset,
            width: handleWidth,
            backgroundColor: themeColor,
          },
        ]}
        {...startResponder.panHandlers}
      />
      <View
        testID={testID && `${testID}-end-handle`}
        hitSlop={HANDLE_HIT_SLOP}
        style={[
          styles.handle,
          {
            left: handleWidth + endOffset,
            width: handleWidth,
            backgroundColor: themeColor,
          },
        ]}
        {...endResponder.panHandlers}
      />
    </View>
  );
}

function useEdgeResponder(
  edge: Edge,
  latest: RefObject<LatestState>,
  setRange: (range: TrimRange) => void
): PanResponderInstance {
  const responder = useRef<PanResponderInstance | null>(null);

  if (!responder.current) {
    let rangeAtGrant: TrimRange = latest.current.range;
    let current: TrimRange = rangeAtGrant;

    responder.current = PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        rangeAtGrant = latest.current.range;
        current = rangeAtGrant;
      },
      onPanResponderMove: (_event, gesture) => {
        const { limits, trackWidth, onChange } = latest.current;
        const delta = offsetToTime(gesture.dx, limits.duration, trackWidth);
        current =
          edge === 'start'
            ? moveStart(rangeAtGrant, rangeAtGrant.startTime + delta, limits)
            : moveEnd(rangeAtGrant, rangeAtGrant.endTime + delta, limits);
        setRange(current);
        onChange?.(current);
      },
      onPanResponderRelease: () => latest.current.onChangeEnd?.(current),
      onPanResponderTerminate: () => latest.current.onChangeEnd?.(current),
    });
  }
  return responder.current;
}

const HANDLE_HIT_SLOP = { top: 8, bottom: 8, left: 12, right: 12 };

const styles = StyleSheet.create({
  container: {
    width: '100%',
    justifyContent: 'center',
  },
  track: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    flexDirection: 'row',
    overflow: 'hidden',
    backgroundColor: '#222',
  },
  thumbnail: {
    height: '100%',
    resizeMode: 'cover',
  },
  overlay: {
    position: 'absolute',
    top: 0,
    bottom: 0,
  },
  selection: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    borderTopWidth: 3,
    borderBottomWidth: 3,
  },
  playhead: {
    position: 'absolute',
    top: -4,
    bottom: -4,
    width: 2,
    marginLeft: -1,
  },
  handle: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    borderRadius: 4,
  },
});

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type TrimmerProps = {
  source: VideoSource;
  /** Seconds. Fetched from the source when omitted. */
  duration?: number;
  /** Initial selection, in seconds. Applied again when `source` changes. */
  startTime?: number;
  endTime?: number;
  minDuration?: number;
  maxDuration?: number;
  /** Draws a playhead at this time, in seconds. */
  currentTime?: number;
  height?: number;
  handleWidth?: number;
  themeColor?: ColorValue;
  overlayColor?: ColorValue;
  playheadColor?: ColorValue;
  onChange?: (range: TrimRange) => void;
  onChangeEnd?: (range: TrimRange) => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

type Edge = 'start' | 'end';

type LatestState = {
  range: TrimRange;
  limits: { duration: number; minDuration: number; maxDuration: number };
  trackWidth: number;
  onChange?: (range: TrimRange) => void;
  onChangeEnd?: (range: TrimRange) => void;
};

import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Trimmer } from '../Trimmer';
import { getThumbnails, getVideoInfo } from '../../VideoProcessing';

jest.mock('../../VideoProcessing', () => ({
  getVideoInfo: jest.fn(async () => ({ duration: 10 })),
  getThumbnails: jest.fn(async (_uri: string, spec: { count: number }) =>
    Array.from({ length: spec.count }, (_, i) => ({
      uri: `file:///thumb-${i}.jpg`,
      time: i,
      width: 56,
      height: 56,
    }))
  ),
}));

const HANDLE_WIDTH = 16;
const LAYOUT_WIDTH = 400 + HANDLE_WIDTH * 2;

async function renderTrimmer(
  props: Partial<React.ComponentProps<typeof Trimmer>> = {}
) {
  await render(<Trimmer testID="trimmer" source="file:///a.mp4" {...props} />);
  await fireEvent.layout(screen.getByTestId('trimmer'), {
    width: LAYOUT_WIDTH,
    height: 56,
  });
  await act(async () => {});
}

async function drag(handle: 'start' | 'end', dx: number) {
  const element = screen.getByTestId(`trimmer-${handle}-handle`);
  await fireEvent(element, 'responderGrant', {
    touchHistory: { touchBank: [] },
  });
  await fireEvent(element, 'responderMove', {
    touchHistory: {
      numberActiveTouches: 1,
      indexOfSingleActiveTouch: 0,
      mostRecentTimeStamp: 1,
      touchBank: [
        {
          touchActive: true,
          startPageX: 0,
          startPageY: 0,
          currentPageX: dx,
          currentPageY: 0,
          previousPageX: 0,
          previousPageY: 0,
          currentTimeStamp: 1,
          previousTimeStamp: 0,
        },
      ],
    },
  });
  await fireEvent(element, 'responderRelease', {
    touchHistory: { touchBank: [] },
  });
}

beforeEach(() => jest.clearAllMocks());

it('fetches the duration and fills the track with thumbnails', async () => {
  await renderTrimmer();

  expect(getVideoInfo).toHaveBeenCalledWith('file:///a.mp4');
  expect(getThumbnails).toHaveBeenCalledWith(
    'file:///a.mp4',
    { count: Math.ceil(400 / 56), endTime: 10 },
    expect.any(Object)
  );
  expect(screen.getAllByTestId('trimmer-thumbnail')).toHaveLength(8);
});

it('skips the info request when the duration is given', async () => {
  await renderTrimmer({ duration: 10 });

  expect(getVideoInfo).not.toHaveBeenCalled();
});

it('reports the new range while dragging the start handle and on release', async () => {
  const onChange = jest.fn();
  const onChangeEnd = jest.fn();
  await renderTrimmer({ duration: 10, onChange, onChangeEnd });

  await drag('start', 80);

  expect(onChange).toHaveBeenLastCalledWith({ startTime: 2, endTime: 10 });
  expect(onChangeEnd).toHaveBeenCalledWith({ startTime: 2, endTime: 10 });
});

it('keeps the selection at least minDuration long', async () => {
  const onChangeEnd = jest.fn();
  await renderTrimmer({ duration: 10, minDuration: 3, onChangeEnd });

  await drag('end', -400);

  expect(onChangeEnd).toHaveBeenCalledWith({ startTime: 0, endTime: 3 });
});

it('starts from the requested range, clamped to maxDuration', async () => {
  const onChangeEnd = jest.fn();
  await renderTrimmer({
    duration: 10,
    startTime: 2,
    endTime: 9,
    maxDuration: 4,
    onChangeEnd,
  });

  await drag('end', 0);

  expect(onChangeEnd).toHaveBeenCalledWith({ startTime: 2, endTime: 6 });
});

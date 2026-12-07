import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { filterMatrix } from '../../filters';
import { ProcessingBuilder } from '../../ProcessingBuilder';
import { VideoPreview, type VideoPreviewRef } from '../VideoPreview';
import { Commands } from '../VideoProcessingPreviewNativeComponent';

jest.mock('../../NativeVideoProcessing', () => ({
  __esModule: true,
  default: {},
}));

jest.mock('../VideoProcessingPreviewNativeComponent', () => {
  const { View } = jest.requireActual('react-native');
  return { __esModule: true, default: View, Commands: { seek: jest.fn() } };
});

const CLIP = 'file:///clip.mp4';
const props = () => screen.getByTestId('preview').props;

beforeEach(() => jest.clearAllMocks());

it('passes the clip and its filters as process would', async () => {
  const edit = new ProcessingBuilder(CLIP)
    .trim(1, 3)
    .crop({ x: 0, y: 10, width: 100, height: 50 })
    .filter({ type: 'invert' })
    .resize({ width: 320 })
    .bitrate(1_000_000);
  await render(<VideoPreview testID="preview" edit={edit} loop />);

  expect(props()).toMatchObject({
    clip: {
      source: CLIP,
      startTime: 1,
      endTime: 3,
      crop: { x: 0, y: 10, width: 100, height: 50 },
    },
    paused: false,
    muted: false,
    loop: true,
  });
  expect(props().output).toEqual({
    effects: [
      { type: 'colorMatrix', matrix: filterMatrix([{ type: 'invert' }]) },
    ],
  });
});

it('accepts a plain-object edit and is silent when its audio is removed', async () => {
  await render(
    <VideoPreview
      testID="preview"
      edit={{ clips: [{ source: CLIP }], removeAudio: true }}
    />
  );

  expect(props()).toMatchObject({
    clip: { source: CLIP },
    output: {},
    muted: true,
  });
});

it.each([
  ['more than one clip', new ProcessingBuilder(CLIP).append(CLIP)],
  ['a reversed clip', new ProcessingBuilder(CLIP).reverse()],
  ['no clips', { clips: [] }],
  [
    'a bad filter',
    new ProcessingBuilder(CLIP).filter({ type: 'blur', radius: 5 }),
  ],
])('reports an edit with %s once, without crashing', async (_name, edit) => {
  const onError = jest.fn();
  const element = (
    <VideoPreview testID="preview" edit={edit} onError={onError} />
  );
  const { rerender } = await render(element);
  await rerender(
    <VideoPreview testID="preview" edit={edit} onError={onError} paused />
  );

  expect(onError).toHaveBeenCalledTimes(1);
  expect(onError).toHaveBeenCalledWith(
    expect.objectContaining({ code: 'E_INVALID_OPTIONS' })
  );
  expect(props().clip).toBeUndefined();
});

it('forwards events without their native wrapper', async () => {
  const handlers = {
    onLoad: jest.fn(),
    onProgress: jest.fn(),
    onEnd: jest.fn(),
    onError: jest.fn(),
  };
  await render(
    <VideoPreview
      testID="preview"
      edit={new ProcessingBuilder(CLIP)}
      {...handlers}
    />
  );
  const view = screen.getByTestId('preview');
  const load = { duration: 2, width: 640, height: 360 };
  const progress = { currentTime: 0.5, duration: 2 };
  const error = { code: 'E_SOURCE', message: 'gone' };

  await fireEvent(view, 'previewLoad', { nativeEvent: load });
  await fireEvent(view, 'previewProgress', { nativeEvent: progress });
  await fireEvent(view, 'previewEnd', { nativeEvent: null });
  await fireEvent(view, 'previewError', { nativeEvent: error });

  expect(handlers.onLoad).toHaveBeenCalledWith(load);
  expect(handlers.onProgress).toHaveBeenCalledWith(progress);
  expect(handlers.onEnd).toHaveBeenCalledWith();
  expect(handlers.onError).toHaveBeenCalledWith(expect.objectContaining(error));
});

it('seeks through its ref', async () => {
  const ref = createRef<VideoPreviewRef>();
  await render(<VideoPreview ref={ref} edit={new ProcessingBuilder(CLIP)} />);

  ref.current?.seek(1.5);

  expect(Commands.seek).toHaveBeenCalledWith(expect.anything(), 1.5);
});

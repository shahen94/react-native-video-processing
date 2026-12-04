import { Image } from 'react-native';
import { resolveSource } from '../source';

describe('resolveSource', () => {
  it('keeps URIs with a scheme as they are', () => {
    expect(resolveSource('file:///a.mp4')).toBe('file:///a.mp4');
    expect(resolveSource('content://media/external/video/1')).toBe(
      'content://media/external/video/1'
    );
    expect(resolveSource('https://example.com/a.mp4')).toBe(
      'https://example.com/a.mp4'
    );
  });

  it('turns absolute paths into file URIs', () => {
    expect(resolveSource('/var/mobile/a.mp4')).toBe('file:///var/mobile/a.mp4');
  });

  it('encodes characters in paths that have a meaning in URIs', () => {
    expect(resolveSource('/videos/clip #1.mp4')).toBe(
      'file:///videos/clip%20%231.mp4'
    );
    expect(resolveSource('/videos/100% done?.mp4')).toBe(
      'file:///videos/100%25%20done%3F.mp4'
    );
  });

  it('leaves URIs that are already encoded alone', () => {
    expect(resolveSource('file:///videos/clip%20%231.mp4')).toBe(
      'file:///videos/clip%20%231.mp4'
    );
  });

  it('reads the uri of a source object', () => {
    expect(resolveSource({ uri: ' file:///a.mp4 ' })).toBe('file:///a.mp4');
  });

  it('resolves require()d assets', () => {
    jest.spyOn(Image, 'resolveAssetSource').mockReturnValueOnce({
      uri: 'http://localhost:8081/assets/a.mp4',
      width: 0,
      height: 0,
      scale: 1,
    });

    expect(resolveSource(42)).toBe('http://localhost:8081/assets/a.mp4');
  });

  it('throws E_INVALID_OPTIONS for empty sources', () => {
    expect(() => resolveSource('')).toThrow(
      expect.objectContaining({ code: 'E_INVALID_OPTIONS' })
    );
    expect(() => resolveSource({ uri: '' })).toThrow(
      expect.objectContaining({ code: 'E_INVALID_OPTIONS' })
    );
  });
});

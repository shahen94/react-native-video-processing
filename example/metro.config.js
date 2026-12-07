const path = require('path');
const { getDefaultConfig } = require('@react-native/metro-config');
const { withMetroConfig } = require('react-native-monorepo-config');
const { withShaders } = require('../shader-compiler/metro');

const root = path.resolve(__dirname, '..');

/**
 * Metro configuration
 * https://facebook.github.io/metro/docs/configuration
 *
 * @type {import('metro-config').MetroConfig}
 */
const config = withMetroConfig(getDefaultConfig(__dirname), {
  root,
  dirname: __dirname,
  workspaces: ['example'],
  conditions: ['react-native-video-processing-source'],
});

// LUT fixtures are .cube files loaded with require(), like the video fixtures.
config.resolver.assetExts.push('cube');

module.exports = withShaders(config);

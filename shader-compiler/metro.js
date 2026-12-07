/**
 * Lets an app import `.frag` files as shaders:
 *
 *   module.exports = withShaders(mergeConfig(getDefaultConfig(__dirname), config));
 */
function withShaders(config) {
  return {
    ...config,
    transformerPath: require.resolve('./metro-transformer'),
    transformer: {
      ...config.transformer,
      shaderUpstreamTransformerPath: config.transformerPath,
    },
    resolver: {
      ...config.resolver,
      sourceExts: [...config.resolver.sourceExts, 'frag'],
    },
  };
}

module.exports = { withShaders };

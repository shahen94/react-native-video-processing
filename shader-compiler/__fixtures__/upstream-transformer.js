module.exports = {
  transform: async (_config, _projectRoot, filename, data) => ({
    filename,
    code: data.toString(),
  }),
  getCacheKey: () => 'upstream-key',
};

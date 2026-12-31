// Our own screens go through lib/i18n's JSX runtime, which shows them in the rider's language.
// Packages keep React's.
module.exports = (api) => {
  api.cache(true);
  return {
    overrides: [
      { test: /node_modules/, presets: ['babel-preset-expo'] },
      { exclude: /node_modules/, presets: [['babel-preset-expo', { jsxImportSource: '@/lib/i18n' }]] },
    ],
  };
};

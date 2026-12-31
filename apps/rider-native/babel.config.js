// Our own screens go through lib/i18n's JSX runtime, which shows them in the rider's language.
// Packages keep React's. (Functions, not patterns: Metro also reads this without a file name.)
const isPackage = (file) => !!file && file.includes('node_modules');

module.exports = (api) => {
  api.cache(true);
  return {
    overrides: [
      { test: isPackage, presets: ['babel-preset-expo'] },
      { exclude: isPackage, presets: [['babel-preset-expo', { jsxImportSource: '@/lib/i18n' }]] },
    ],
  };
};

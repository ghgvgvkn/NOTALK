module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    plugins: [
      ['module-resolver', {
        alias: { '@engine': '../engine/src' },
        extensions: ['.ts', '.tsx', '.js', '.jsx', '.json'],
      }],
      // Reanimated 4 ships its worklets plugin under react-native-worklets.
      // Must stay last.
      'react-native-worklets/plugin',
    ],
  };
};

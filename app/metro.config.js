// Metro must be told about ../engine — it lives outside the app root, and the
// app imports it as @engine/*. Without watchFolders the bundler cannot see it.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const engineRoot = path.resolve(projectRoot, '../engine');

const config = getDefaultConfig(projectRoot);

config.watchFolders = [engineRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
];
config.resolver.extraNodeModules = {
  '@engine': path.resolve(engineRoot, 'src'),
};

module.exports = config;

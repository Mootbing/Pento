const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// Required for react-native-skia
config.resolver.sourceExts = [...config.resolver.sourceExts, "mjs"];

module.exports = config;

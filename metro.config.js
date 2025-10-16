const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');
const path = require('path');

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */

const defaultConfig = getDefaultConfig(__dirname);

const config = {
    resolver: {
        assetExts: [
            // Keep default extensions
            ...defaultConfig.resolver.assetExts,
            // Add your custom ones
            'bin',
            'png',
            'jpg',
            'jpeg',
            'gif',
            'webp',
            'svg',
            'ttf',
            'otf',
            'woff',
            'woff2',
        ],
        extraNodeModules: {
            'navigation': path.resolve(__dirname, './src/navigation'),
            'hooks': path.resolve(__dirname, './src/hooks'),
            'screens': path.resolve(__dirname, './src/screens'),
            'services': path.resolve(__dirname, './src/services'),
            'types': path.resolve(__dirname, './src/types'),
            'constants': path.resolve(__dirname, './src/constants'),
            'assets': path.resolve(__dirname, './src/assets'),
        },
    },
};

module.exports = mergeConfig(defaultConfig, config);

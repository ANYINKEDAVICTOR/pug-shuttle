module.exports = ({ config }) => {
  const plugins = [...(config.plugins ?? [])];
  const androidMapsKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_ANDROID_API_KEY;
  const projectId = process.env.EAS_PROJECT_ID ?? config.extra?.eas?.projectId;
  const appEnv = process.env.EXPO_PUBLIC_APP_ENV ?? 'development';

  if (androidMapsKey) {
    plugins.push(['react-native-maps', { androidGoogleMapsApiKey: androidMapsKey }]);
  }

  return {
    ...config,
    plugins,
    extra: {
      ...config.extra,
      appEnv,
      apiUrl: process.env.EXPO_PUBLIC_API_URL ?? '',
      webSocketUrl: process.env.EXPO_PUBLIC_WS_URL ?? '',
      ...(projectId ? { eas: { ...config.extra?.eas, projectId } } : {}),
      googleMapsApiKey: process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY || '',
    },
  };
};

import 'react-native-reanimated';
import '../src/backgroundLocationTask';

import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { SettingsProvider, useSettings } from '../src/settings';
import { addNotificationResponseListener, setNotificationHandler } from '../src/notificationService';
import ToastHost from '../components/ToastHost';

setNotificationHandler();

function Navigation() {
  const { colors, isDark, reduceMotion, signedIn, hydrated } = useSettings();
  const router = useRouter();
  const segments = useSegments();

  useEffect(() => {
    if (!hydrated) return;
    const onLogin = segments[0] === 'login';
    const onSharedRide = segments[0] === 'share';
    if (signedIn && onLogin) router.replace('/(tabs)');
    else if (!signedIn && !onLogin && !onSharedRide) router.replace('/login');
  }, [hydrated, router, segments, signedIn]);

  useEffect(() => {
    const subscription = addNotificationResponseListener((data) => {
      if (!signedIn || typeof data.route !== 'string') return;
      if (data.route === '/notifications' || data.route === '/map' || data.route === '/stops') {
        router.push(data.route);
      }
    });
    return () => subscription.remove();
  }, [router, signedIn]);

  if (!hydrated) return <View style={[styles.loading, { backgroundColor: colors.background }]} />;
  return (
    <View style={[styles.viewport, Platform.OS === 'web' && styles.webViewport]}>
      <View style={[styles.appFrame, { backgroundColor: colors.background }]}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.background },
            animation: reduceMotion ? 'none' : 'fade_from_bottom',
          }}
        >
          <Stack.Screen name="login" />
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="notifications" options={{ presentation: 'card' }} />
          <Stack.Screen name="share/[token]" />
        </Stack>
        <ToastHost />
      </View>
    </View>
  );
}

export default function RootLayout() {
  return (
    <SettingsProvider>
      <Navigation />
    </SettingsProvider>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1 },
  viewport: { flex: 1 },
  webViewport: { alignItems: 'center', backgroundColor: '#E8E9F1' },
  appFrame: { flex: 1, width: '100%', maxWidth: Platform.OS === 'web' ? 430 : undefined, overflow: 'hidden' },
});

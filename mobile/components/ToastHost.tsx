import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSettings } from '../src/settings';

export default function ToastHost() {
  const { colors, toastMessage, clearToast } = useSettings();

  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => clearToast(toastMessage), 3_500);
    return () => clearTimeout(timer);
  }, [clearToast, toastMessage]);

  if (!toastMessage) return null;
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <View
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        style={[styles.toast, { backgroundColor: colors.redSoft, borderColor: colors.red }]}
      >
        <Text style={[styles.text, { color: colors.red }]}>{toastMessage}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    bottom: 96,
    left: 18,
    right: 18,
    maxWidth: 394,
    alignSelf: 'center',
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
    justifyContent: 'center',
    elevation: 8,
    shadowColor: '#000000',
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  text: { fontSize: 13, lineHeight: 18, fontWeight: '700', textAlign: 'center' },
});

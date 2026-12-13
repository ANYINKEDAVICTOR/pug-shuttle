import * as Linking from 'expo-linking';
import { Alert, Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { ShieldAlert } from 'lucide-react-native';
import Svg, { Circle } from 'react-native-svg';
import { useState } from 'react';
import { requestLocationPermission, getCurrentLocation } from '../src/locationService';
import { APP_CONFIG } from '../src/config';
import { useSettings } from '../src/settings';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const RING_CIRCUMFERENCE = 2 * Math.PI * 20;

export default function SafetyButton() {
  const { colors } = useSettings();
  const [progress] = useState(() => new Animated.Value(0));

  const shareWithTransportOffice = async () => {
    if (!(await requestLocationPermission())) {
      Alert.alert('Location needed', 'Allow location access before sending an SOS location.');
      return;
    }
    const location = await getCurrentLocation();
    const message = `PUG Shuttle SOS: I need help. My live location is https://maps.google.com/?q=${location.latitude},${location.longitude}`;
    const phone = APP_CONFIG.transportOfficePhone;
    if (phone) {
      await Linking.openURL(`https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(message)}`);
      Alert.alert('SOS sent', 'WhatsApp opened with your exact location. Confirm the message before sending.');
    } else {
      await Linking.openURL(`sms:?body=${encodeURIComponent(message)}`);
      Alert.alert('SOS ready', 'Your SMS app opened with the location message.');
    }
  };

  return (
    <View style={styles.container}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Hold for SOS"
        accessibilityHint="Hold for two seconds to share your live location with the Transport Office."
        onPressIn={() => {
          progress.setValue(0);
          Animated.timing(progress, { toValue: 1, duration: 2000, useNativeDriver: false }).start();
        }}
        onPressOut={() => {
          progress.stopAnimation();
          progress.setValue(0);
        }}
        onLongPress={() => void shareWithTransportOffice()}
        delayLongPress={2000}
        style={[styles.button, { backgroundColor: colors.red, borderColor: colors.text }]}
      >
        <View style={styles.iconWrap}>
          <Svg width={48} height={48} viewBox="0 0 48 48" style={StyleSheet.absoluteFill}>
            <Circle cx={24} cy={24} r={20} fill="none" stroke="#FFFFFF88" strokeWidth={3} />
            <AnimatedCircle
              cx={24}
              cy={24}
              r={20}
              fill="none"
              stroke="#FFFFFF"
              strokeWidth={3}
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={progress.interpolate({ inputRange: [0, 1], outputRange: [RING_CIRCUMFERENCE, 0] })}
              transform="rotate(-90 24 24)"
            />
          </Svg>
          <ShieldAlert size={18} color={colors.onDanger} />
        </View>
        <Text style={[styles.text, { color: colors.onDanger }]}>Hold for SOS</Text>
      </Pressable>
      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.explanation, { color: colors.muted }]}>Shares your live location with the Transport Office</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 7 },
  button: { minHeight: 60, borderWidth: 2, borderRadius: 16, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 10 },
  iconWrap: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  text: { fontWeight: '900', fontSize: 14 },
  explanation: { fontSize: 11, textAlign: 'center' },
});

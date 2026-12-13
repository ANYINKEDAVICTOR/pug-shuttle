import { Share2 } from 'lucide-react-native';
import * as ExpoLinking from 'expo-linking';
import { useState } from 'react';
import { Alert, Platform, Share } from 'react-native';
import { api } from '../src/api';
import { useSettings } from '../src/settings';
import { formatAccraTime } from '../src/serviceTime';
import { PillButton, Muted } from './ui';

function shareUrl(token: string): string {
  const configuredAppUrl = process.env.EXPO_PUBLIC_APP_URL?.trim().replace(/\/+$/, '');
  const appBase = Platform.OS === 'web' && typeof window !== 'undefined'
    ? window.location.origin
    : configuredAppUrl;
  return appBase
    ? `${appBase}/share/${encodeURIComponent(token)}`
    : ExpoLinking.createURL(`share/${encodeURIComponent(token)}`);
}

export default function ShareRideButton() {
  const { colors } = useSettings();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const shareRide = async () => {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      const session = await api.createRideShare();
      const url = shareUrl(session.token);
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        setMessage(`Live ride link copied · expires ${formatAccraTime(session.expiresAt)}.`);
      } else {
        await Share.share({ message: `Follow my live PUG Shuttle ride: ${url}` });
        setMessage(`Share link expires ${formatAccraTime(session.expiresAt)}.`);
      }
    } catch (error) {
      const text = error instanceof Error ? error.message : 'Please try again.';
      setMessage(text);
      if (Platform.OS !== 'web') Alert.alert('Unable to share ride', text);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PillButton label={busy ? 'Preparing link…' : 'Share Live Ride'} icon={<Share2 size={15} color={colors.onPrimary} />} onPress={() => void shareRide()} loading={busy} compact />
      {message ? <Muted style={{ color: colors.muted }}>{message}</Muted> : null}
    </>
  );
}

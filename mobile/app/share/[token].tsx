import { useLocalSearchParams } from 'expo-router';
import { Clock3, MapPin, Radio } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Card, Label, Muted, Page, ScreenTitle, StatusPill } from '../../components/ui';
import { api } from '../../src/api';
import { useSettings } from '../../src/settings';
import type { PublicRideShare } from '../../src/types';
import { formatAccraTime } from '../../src/serviceTime';

export default function SharedRideScreen() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { colors, dataSaver } = useSettings();
  const [ride, setRide] = useState<PublicRideShare | null>(null);
  const [error, setError] = useState('');
  const refresh = useCallback(() => {
    if (!token) return;
    void api.publicRideShare(token).then((value) => {
      setRide(value);
      setError('');
    }).catch((failure: unknown) => {
      setError(failure instanceof Error ? failure.message : 'This live ride link is unavailable.');
    });
  }, [token]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, dataSaver ? 60_000 : 10_000);
    return () => clearInterval(timer);
  }, [dataSaver, refresh]);

  return (
    <Page>
      <ScreenTitle title="Shared shuttle ride" subtitle="View-only live location · no rider details are shared" />
      {ride ? (
        <Card style={styles.card}>
          <View style={styles.heading}>
            <View style={[styles.icon, { backgroundColor: colors.primarySoft }]}><Radio size={19} color={colors.primary} /></View>
            <View style={styles.copy}><Label>{ride.shuttleId}</Label><Muted>{ride.routeName}</Muted></View>
            <StatusPill label="LIVE" tone="green" />
          </View>
          <Label>{ride.direction === 'hostel_to_campus' ? 'To Main Campus' : 'To University Hostel'}</Label>
          <View style={styles.etaRow}>
            <Clock3 size={18} color={colors.primary} />
            <Text style={[styles.eta, { color: colors.text }]}>{ride.etaMinutes} min</Text>
            <Muted>estimated arrival</Muted>
          </View>
          <View style={[styles.progressTrack, { backgroundColor: colors.surfaceAlt }]}>
            <View style={[styles.progressFill, { width: `${Math.round(ride.routeProgress * 100)}%`, backgroundColor: colors.primary }]} />
          </View>
          <Muted>{Math.round(ride.routeProgress * 100)}% along route · {ride.distanceRemainingKm.toFixed(1)} km remaining</Muted>
          <View style={styles.nextStop}>
            <MapPin size={16} color={colors.primary} />
            <Label>{ride.nextStop ? `Next stop · ${ride.nextStop}` : 'No upcoming stop'}</Label>
          </View>
          <Muted>Updated {formatAccraTime(ride.updatedAt)} · link expires {formatAccraTime(ride.expiresAt)}</Muted>
        </Card>
      ) : <Card><Label>{error ? 'Ride link unavailable' : 'Loading shared ride…'}</Label>{error ? <Muted>{error}</Muted> : null}</Card>}
      <Muted style={styles.privacy}>This link expires within two hours and stops updating when the ride ends.</Muted>
    </Page>
  );
}

const styles = StyleSheet.create({
  card: { gap: 13 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, gap: 3 },
  etaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  eta: { fontSize: 24, fontWeight: '900' },
  progressTrack: { height: 8, borderRadius: 5, overflow: 'hidden' },
  progressFill: { height: 8, borderRadius: 5 },
  nextStop: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  privacy: { textAlign: 'center' },
});

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Check, LocateFixed, MapPin } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { api } from '../src/api';
import { getCurrentLocation, requestLocationPermission } from '../src/locationService';
import { useSettings } from '../src/settings';
import { selectedBoardingStopKey } from '../src/storageKeys';
import type { BusTelemetry, Coordinate, Stop, StopArrival } from '../src/types';
import { Card, Label, Muted } from './ui';

function haversineKm(from: Coordinate, to: Coordinate): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const latitudeDelta = radians(to.latitude - from.latitude);
  const longitudeDelta = radians(to.longitude - from.longitude);
  const a = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude)) * Math.sin(longitudeDelta / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export default function WalkToStopCard({
  userId,
  stops,
  bus,
}: {
  userId: string;
  stops: Stop[];
  bus: BusTelemetry;
}) {
  const { colors, dataSaver } = useSettings();
  const [selectedStopId, setSelectedStopId] = useState(stops[0]?.id ?? '');
  const [deviceLocation, setDeviceLocation] = useState<Coordinate | null>(null);
  const [walkMinutes, setWalkMinutes] = useState<number | null>(null);
  const [walkDistanceKm, setWalkDistanceKm] = useState<number | null>(null);
  const [arrivals, setArrivals] = useState<StopArrival[]>([]);
  const [arrivalError, setArrivalError] = useState('');
  const [walkError, setWalkError] = useState('');
  const [locating, setLocating] = useState(false);
  const key = selectedBoardingStopKey(userId);
  const selectedStop = useMemo(
    () => stops.find((stop) => stop.id === selectedStopId) ?? stops[0],
    [selectedStopId, stops],
  );
  const nextArrival = arrivals.find((arrival) => arrival.direction === bus.direction) ?? arrivals[0];
  const resolvedStopId = selectedStop?.id;
  const leaveInMinutes = nextArrival && walkMinutes !== null
    ? nextArrival.minutesAway - walkMinutes
    : null;

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(key).then((value) => {
      if (active && value && stops.some((stop) => stop.id === value)) setSelectedStopId(value);
    }).catch((error: unknown) => console.error('Unable to load the selected boarding stop:', error));
    return () => { active = false; };
  }, [key, stops]);

  useEffect(() => {
    if (!resolvedStopId) return;
    let active = true;
    const refresh = () => {
      void api.stopArrivals(resolvedStopId).then((response) => {
        if (!active) return;
        setArrivals(response.arrivals);
        setArrivalError('');
      }).catch((error: unknown) => {
        if (!active) return;
        setArrivalError(error instanceof Error ? error.message : 'Arrivals are unavailable.');
      });
    };
    refresh();
    const timer = setInterval(refresh, dataSaver ? 120_000 : 30_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [dataSaver, resolvedStopId]);

  const selectStop = (stop: Stop) => {
    setSelectedStopId(stop.id);
    void AsyncStorage.setItem(key, stop.id).catch((error: unknown) => {
      console.error('Unable to save the selected boarding stop:', error);
    });
  };

  const calculateWalk = async () => {
    if (!selectedStop || locating) return;
    setLocating(true);
    setWalkError('');
    try {
      if (!(await requestLocationPermission())) throw new Error('Allow optional location access to calculate your walk.');
      const location = await getCurrentLocation();
      const distance = haversineKm(location, selectedStop) * 1.25;
      setDeviceLocation(location);
      setWalkDistanceKm(distance);
      setWalkMinutes(Math.max(1, Math.ceil(distance / 4.8 * 60)));
    } catch (error) {
      setWalkError(error instanceof Error ? error.message : 'Your current location could not be read.');
    } finally {
      setLocating(false);
    }
  };

  if (!selectedStop) return null;
  return (
    <Card style={styles.card}>
      <View style={styles.header}>
        <View style={[styles.icon, { backgroundColor: colors.primarySoft }]}><MapPin size={17} color={colors.primary} /></View>
        <View style={styles.copy}><Label>When to leave</Label><Muted>Walking estimate stays on this device.</Muted></View>
      </View>
      <View style={styles.stopChoices}>
        {stops.map((stop) => {
          const selected = stop.id === selectedStop.id;
          return (
            <Pressable
              key={stop.id}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => selectStop(stop)}
              style={[styles.stopChip, {
                backgroundColor: selected ? colors.primarySelected : colors.surface,
                borderColor: selected ? colors.primarySelected : colors.border,
              }]}
            >
              {selected ? <Check size={15} color={colors.onPrimarySelected} /> : null}
              <Text numberOfLines={2} style={{ color: selected ? colors.onPrimarySelected : colors.text, fontSize: 14, fontWeight: '800', textAlign: 'center', flexShrink: 1 }}>{stop.name}</Text>
            </Pressable>
          );
        })}
      </View>
      <Pressable
        accessibilityRole="button"
        disabled={locating}
        onPress={() => void calculateWalk()}
        style={[styles.locationButton, { backgroundColor: colors.primarySoft, opacity: locating ? 0.6 : 1 }]}
      >
        <LocateFixed size={15} color={colors.primary} />
        <Text style={[styles.locationText, { color: colors.primary }]}>{locating ? 'Calculating…' : deviceLocation ? 'Refresh my walk' : 'Calculate walk from my location'}</Text>
      </Pressable>
      {walkError ? <Muted style={{ color: colors.red }}>{walkError}</Muted> : null}
      {walkMinutes !== null && walkDistanceKm !== null ? (
        <View style={[styles.result, { backgroundColor: colors.surfaceAlt }]}>
          <Label>~{walkMinutes} min walk · {walkDistanceKm.toFixed(1)} km to {selectedStop.name}</Label>
          <Muted>{leaveInMinutes === null
            ? arrivalError || 'Waiting for the next shuttle estimate.'
            : leaveInMinutes <= 0
              ? `Leave now to catch ${nextArrival?.source === 'live' ? nextArrival.shuttleId : 'the next shuttle'}!`
              : `Leave in ${leaveInMinutes} min to catch ${nextArrival?.source === 'live' ? nextArrival.shuttleId : 'the next shuttle'}.`}</Muted>
          {nextArrival ? <Muted>{nextArrival.source === 'live' ? 'LIVE GPS' : 'Scheduled'} · shuttle in {nextArrival.minutesAway} min</Muted> : null}
        </View>
      ) : arrivalError ? <Muted>{arrivalError}</Muted> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, gap: 3 },
  stopChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  stopChip: { maxWidth: '100%', minHeight: 44, borderRadius: 9, borderWidth: 1, paddingHorizontal: 9, paddingVertical: 7, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  locationButton: { minHeight: 44, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  locationText: { fontSize: 12, fontWeight: '900' },
  result: { borderRadius: 13, padding: 11, gap: 4 },
});

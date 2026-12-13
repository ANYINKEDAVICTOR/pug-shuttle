import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ArrowRight, MapPin } from 'lucide-react-native';
import type { BusTelemetry, Stop } from '../src/types';
import { useSettings } from '../src/settings';
import { Card, Label, Muted, PillButton } from './ui';

export default function TripPlannerCard({ stops, bus }: { stops: Stop[]; bus: BusTelemetry }) {
  const { colors } = useSettings();
  const [fromId, setFromId] = useState(stops[0]?.id ?? '');
  const [toId, setToId] = useState(stops[6]?.id ?? stops[stops.length - 1]?.id ?? '');
  const [planned, setPlanned] = useState(false);

  const result = useMemo(() => {
    const from = stops.find((stop) => stop.id === fromId);
    const to = stops.find((stop) => stop.id === toId);
    if (!from || !to) return null;
    const fromEta = bus.stops.find((item) => item.stopId === from.id)?.etaMinutes ?? bus.etaMinutes;
    return { from, to, wait: Math.max(0, fromEta), ride: 8 + Math.abs(from.order - to.order) * 2, walk: 6 };
  }, [bus, fromId, stops, toId]);

  return (
    <Card style={styles.card}>
      <Label>Simple trip planner</Label>
      <View style={styles.routeRow}>
        <View style={styles.stopColumn}>
          <Muted>From</Muted>
          <View style={styles.options}>
            {stops.slice(0, 4).map((stop) => (
              <Pressable key={stop.id} accessibilityRole="button" accessibilityLabel={`From ${stop.name}`} accessibilityState={{ selected: fromId === stop.id }} onPress={() => { setFromId(stop.id); setPlanned(false); }} style={[styles.stopChip, { backgroundColor: fromId === stop.id ? colors.primarySelected : colors.surface, borderColor: fromId === stop.id ? colors.primarySelected : colors.border }]}>
                <Text style={{ flexShrink: 1, color: fromId === stop.id ? colors.onPrimarySelected : colors.text, fontSize: 12, fontWeight: '800' }}>{fromId === stop.id ? '✓ ' : ''}{stop.name}</Text>
              </Pressable>
            ))}
          </View>
        </View>
        <ArrowRight size={18} color={colors.muted} />
        <View style={styles.stopColumn}>
          <Muted>To</Muted>
          <View style={styles.options}>
            {stops.slice(4).map((stop) => (
              <Pressable key={stop.id} accessibilityRole="button" accessibilityLabel={`To ${stop.name}`} accessibilityState={{ selected: toId === stop.id }} onPress={() => { setToId(stop.id); setPlanned(false); }} style={[styles.stopChip, { backgroundColor: toId === stop.id ? colors.primarySelected : colors.surface, borderColor: toId === stop.id ? colors.primarySelected : colors.border }]}>
                <Text style={{ flexShrink: 1, color: toId === stop.id ? colors.onPrimarySelected : colors.text, fontSize: 12, fontWeight: '800' }}>{toId === stop.id ? '✓ ' : ''}{stop.name}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </View>
      <PillButton label="Plan trip" onPress={() => setPlanned(true)} icon={<MapPin size={16} color={colors.onPrimary} />} />
      {planned && result ? (
        <View style={[styles.result, { backgroundColor: colors.primarySoft }]}>
          <Label>{bus.busId} · {result.wait} min wait</Label>
          <Muted>{result.ride} min ride · {result.walk} min walk to {result.from.landmark}</Muted>
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12 },
  routeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stopColumn: { flex: 1, gap: 6 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  stopChip: { maxWidth: '100%', minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 8, justifyContent: 'center' },
  result: { borderRadius: 12, padding: 12, gap: 3 },
});

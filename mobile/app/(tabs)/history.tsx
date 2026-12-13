import { Check, Download, Route, Star, ThumbsDown, ThumbsUp, TrendingUp } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { api } from '../../src/api';
import { demoRoutes, demoTrips } from '../../src/mockData';
import { shareTripsCsv } from '../../src/exportTrips';
import { useSettings } from '../../src/settings';
import { Card, Label, Muted, Page, ScreenTitle, SectionTitle, StatusPill } from '../../components/ui';
import type { ShuttleRating, Trip, TripHistoryResponse, TripRange } from '../../src/types';

const ranges: TripRange[] = ['all', 'week', 'month'];

function displayDate(date: string): string {
  const parsed = new Date(`${date}T12:00:00`);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (parsed.toDateString() === today.toDateString()) return `Today, ${parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  if (parsed.toDateString() === yesterday.toDateString()) return `Yesterday, ${parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  return parsed.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

function displayTime(time: string): string {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  const suffix = hours >= 12 ? 'PM' : 'AM';
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${suffix}`;
}

function averageDuration(trips: Trip[]): number {
  return trips.length
    ? Math.round(trips.reduce((total, trip) => total + trip.durationMinutes, 0) / trips.length)
    : 0;
}

export default function HistoryScreen() {
  const { colors, user, setOfflineMode, dataSaver } = useSettings();
  const [history, setHistory] = useState<TripHistoryResponse>({
    trips: demoTrips,
    totalTrips: demoTrips.length,
    averageDurationMinutes: averageDuration(demoTrips),
  });
  const [range, setRange] = useState<TripRange>('week');
  const [scope, setScope] = useState<'my' | 'campus'>('my');
  const [ratings, setRatings] = useState<ShuttleRating[]>([]);
  const [ratingTrip, setRatingTrip] = useState<Trip | null>(null);
  const [ratingStars, setRatingStars] = useState(5);
  const [ratingTags, setRatingTags] = useState<ShuttleRating['tags']>([]);
  const [ratingComments, setRatingComments] = useState<Record<string, string>>({});
  const [ratingBusy, setRatingBusy] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      void api.trips(range, scope === 'my' ? user.id : undefined, scope).then((response) => {
        if (!active) return;
        setHistory(response);
        setOfflineMode(false);
      }).catch(() => {
        if (active) setOfflineMode(true);
      });
      void api.ratings().then((response) => {
        if (active) setRatings(response.ratings);
      }).catch((error: unknown) => console.error('Unable to load trip ratings:', error));
    };
    refresh();
    const timer = setInterval(refresh, dataSaver ? 60_000 : 15_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [dataSaver, range, scope, user.id, setOfflineMode]);

  const filteredTrips = useMemo(
    () => [...history.trips].sort((a, b) => `${b.date} ${b.departureTime}`.localeCompare(`${a.date} ${a.departureTime}`)),
    [history.trips],
  );
  const routeNames = Object.fromEntries(demoRoutes.map((route) => [route.id, route.name]));
  const rangeLabel = scope === 'campus' ? 'Today' : range === 'week' ? 'This Week' : range === 'month' ? 'This Month' : 'All Trips';
  const count = history.totalTrips;
  const average = history.averageDurationMinutes;

  const exportCsv = async () => {
    setExporting(true);
    try {
      await shareTripsCsv(filteredTrips, routeNames);
    } catch (error) {
      Alert.alert('Unable to export', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setExporting(false);
    }
  };

  const submitRating = async () => {
    if (!ratingTrip || ratingBusy) return;
    setRatingBusy(true);
    try {
      const result = await api.rateTrip(ratingTrip.id, ratingStars, ratingTags, ratingComments[ratingTrip.id]);
      setRatings((current) => [...current.filter((item) => item.tripId !== ratingTrip.id), result.rating]);
      setRatingTrip(null);
    } catch (error) {
      Alert.alert('Unable to submit rating', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setRatingBusy(false);
    }
  };

  const submitQuickRating = async (trip: Trip, stars: 1 | 5) => {
    if (ratingBusy) return;
    setRatingBusy(true);
    try {
      const result = await api.rateTrip(trip.id, stars, [], ratingComments[trip.id]);
      setRatings((current) => [...current.filter((item) => item.tripId !== trip.id), result.rating]);
    } catch (error) {
      Alert.alert('Unable to submit rating', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setRatingBusy(false);
    }
  };

  return (
    <Page>
      <ScreenTitle
        title="Trip history"
        subtitle="Campus rides at a glance"
        right={
          <Pressable accessibilityRole="button" accessibilityLabel="Export trip history as CSV" onPress={() => void exportCsv()} style={[styles.exportButton, { backgroundColor: colors.primarySoft, borderColor: colors.primary }]}>
            <Download size={17} color={colors.primary} />
          </Pressable>
        }
      />
      <View style={[styles.scopeBar, { backgroundColor: colors.surfaceAlt }]}>
        {([
          { value: 'my', label: 'My Trips' },
          { value: 'campus', label: 'Campus Runs' },
        ] as const).map((item) => {
          const active = scope === item.value;
          return (
            <Pressable key={item.value} onPress={() => setScope(item.value)} accessibilityRole="button" accessibilityState={{ selected: active }} style={[styles.scopeItem, active ? { backgroundColor: colors.primarySelected, borderColor: colors.primarySelected } : { backgroundColor: colors.surface, borderColor: colors.border }, { borderWidth: 1 }]}>
              {active ? <Check size={14} color={colors.onPrimarySelected} /> : null}
              <Text style={[styles.rangeText, { color: active ? colors.onPrimarySelected : colors.text }]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {scope === 'my' ? (
        <View style={[styles.rangeBar, { backgroundColor: colors.surfaceAlt }]}>
          {ranges.map((item) => {
            const active = range === item;
            const label = item === 'week' ? 'This Week' : item === 'month' ? 'This Month' : 'All Trips';
            return (
              <Pressable key={item} onPress={() => setRange(item)} accessibilityRole="button" accessibilityState={{ selected: active }} style={[styles.rangeItem, active ? { backgroundColor: colors.primarySelected, borderColor: colors.primarySelected } : { backgroundColor: colors.surface, borderColor: colors.border }, { borderWidth: 1 }]}>
                {active ? <Check size={14} color={colors.onPrimarySelected} /> : null}
                <Text style={[styles.rangeText, { color: active ? colors.onPrimarySelected : colors.text }]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : <Muted>Completed shuttle runs for today · Ghana local schedule</Muted>}
      <View style={styles.metricRow}>
        <LinearMetric label={rangeLabel} value={`${count} trips`} icon={<Route size={17} color="#FFFFFF" />} colors={['#16734B', '#0E5A38']} />
        <LinearMetric label="Avg Duration" value={`${average} min`} icon={<TrendingUp size={17} color="#FFFFFF" />} colors={['#16734B', '#0E5A38']} />
      </View>
      <SectionTitle title={scope === 'my' ? 'Recent trips' : 'Campus Recent Runs'} action={<Muted>{filteredTrips.length} records</Muted>} />
      {filteredTrips.length === 0 ? (
        <Card style={styles.empty}>
          <View style={[styles.emptyIcon, { backgroundColor: colors.primarySoft }]}><Route size={22} color={colors.primary} /></View>
          <Label>No trips in this range</Label>
          <Muted style={styles.emptyCopy}>{scope === 'campus'
            ? 'Completed campus runs will appear here after a shuttle finishes a route.'
            : 'Your ride appears as soon as you check in and completes at the destination or shift end.'}</Muted>
        </Card>
      ) : filteredTrips.map((trip) => {
        const route = demoRoutes.find((candidate) => candidate.id === trip.routeId);
        const rated = ratings.some((rating) => rating.tripId === trip.id);
        return (
          <Card key={trip.id} style={styles.tripCard}>
            <View style={[styles.routeDot, { backgroundColor: route?.color ?? colors.primary }]} />
            <View style={styles.tripBody}>
              <View style={styles.tripTop}><Label>{trip.label}</Label><StatusPill label={trip.status === 'completed' ? 'Completed' : 'On board'} tone={trip.status === 'completed' ? 'green' : 'orange'} /></View>
              <Muted>{displayDate(trip.date)} · {trip.shuttleId}</Muted>
              {trip.status === 'completed'
                ? <View style={styles.timeRow}><Text style={[styles.tripTime, { color: colors.text }]}>{displayTime(trip.departureTime)}</Text><View style={[styles.timeLine, { backgroundColor: colors.border }]} /><Text style={[styles.tripTime, { color: colors.text }]}>{displayTime(trip.arrivalTime)}</Text><Muted>{trip.durationMinutes} min</Muted></View>
                : <Muted>Ride in progress · history updates when the shuttle reaches its destination.</Muted>}
              {scope === 'my' && trip.kind === 'rider' && trip.status === 'completed' ? (
                rated ? <Muted>Thanks for rating this ride.</Muted> : (
                  <View style={styles.quickRating}>
                    <TextInput
                      accessibilityLabel={`Optional comment for ${trip.shuttleId} ride`}
                      placeholder="Optional comment"
                      placeholderTextColor={colors.muted}
                      value={ratingComments[trip.id] ?? ''}
                      onChangeText={(value) => setRatingComments((current) => ({ ...current, [trip.id]: value.slice(0, 300) }))}
                      maxLength={300}
                      style={[styles.ratingComment, { color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
                    />
                    <Pressable accessibilityRole="button" accessibilityLabel="Rate ride positively" disabled={ratingBusy} onPress={() => void submitQuickRating(trip, 5)} style={[styles.thumbButton, { backgroundColor: colors.greenSoft }]}>
                      <ThumbsUp size={18} color={colors.green} />
                    </Pressable>
                    <Pressable accessibilityRole="button" accessibilityLabel="Rate ride negatively" disabled={ratingBusy} onPress={() => void submitQuickRating(trip, 1)} style={[styles.thumbButton, { backgroundColor: colors.redSoft }]}>
                      <ThumbsDown size={18} color={colors.red} />
                    </Pressable>
                  </View>
                )
              ) : null}
            </View>
          </Card>
        );
      })}
      <Pressable accessibilityRole="button" accessibilityLabel="Export this trip range as CSV" onPress={() => void exportCsv()} disabled={exporting || filteredTrips.length === 0} style={[styles.csvLink, { borderColor: colors.primary, opacity: filteredTrips.length === 0 ? 0.5 : 1 }]}>
        <Download size={15} color={colors.primary} /><Text style={[styles.csvText, { color: colors.primary }]}>{exporting ? 'Preparing CSV…' : 'Export this range as CSV'}</Text>
      </Pressable>
      <Modal visible={Boolean(ratingTrip)} transparent animationType="slide" onRequestClose={() => setRatingTrip(null)}>
        <View style={styles.ratingBackdrop}>
          <Card style={styles.ratingModal}>
            <View style={styles.ratingHeading}><View style={styles.tripBody}><Label>Rate your ride</Label><Muted>{ratingTrip?.shuttleId} · {ratingTrip?.label}</Muted></View><Pressable accessibilityRole="button" accessibilityLabel="Close ride rating" onPress={() => setRatingTrip(null)} style={styles.closeRating}><Text style={{ color: colors.muted, fontSize: 22 }}>×</Text></Pressable></View>
            <View style={styles.stars}>
              {[1, 2, 3, 4, 5].map((star) => (
                <Pressable key={star} style={styles.starButton} accessibilityRole="button" accessibilityLabel={`${star} star${star === 1 ? '' : 's'}`} accessibilityState={{ selected: ratingStars === star }} onPress={() => setRatingStars(star)}>
                  <Star size={30} color={star <= ratingStars ? colors.gold : colors.border} fill={star <= ratingStars ? colors.gold : 'transparent'} />
                </Pressable>
              ))}
            </View>
            <View style={styles.tags}>
              {(['On Time', 'Safe Driving', 'Clean', 'Crowded'] as const).map((tag) => {
                const selected = ratingTags.includes(tag);
                return (
                  <Pressable key={tag} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => setRatingTags((current) => selected ? current.filter((value) => value !== tag) : [...current, tag])} style={[styles.tag, { backgroundColor: selected ? colors.primary : colors.surfaceAlt }]}>
                    <Text style={{ color: selected ? colors.onPrimary : colors.text, fontSize: 12, fontWeight: '800' }}>{tag}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Pressable accessibilityRole="button" disabled={ratingBusy} onPress={() => void submitRating()} style={[styles.submitRating, { backgroundColor: colors.primary, opacity: ratingBusy ? 0.6 : 1 }]}>
              <Text style={[styles.submitRatingText, { color: colors.onPrimary }]}>{ratingBusy ? 'Submitting…' : 'Submit rating'}</Text>
            </Pressable>
          </Card>
        </View>
      </Modal>
    </Page>
  );
}

function LinearMetric({
  label,
  value,
  icon,
  colors: gradientColors,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  colors: [string, string];
}) {
  return (
    <LinearGradient colors={gradientColors} style={styles.metricCard}>
      <View style={[styles.metricIcon, { backgroundColor: 'rgba(255,255,255,0.2)' }]}>{icon}</View>
      <Text style={[styles.metricLabel, { color: '#FFFFFF' }]}>{label}</Text>
      <Text style={[styles.metricValue, { color: '#FFFFFF' }]}>{value}</Text>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  exportButton: { width: 44, height: 44, borderWidth: 1, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  scopeBar: { borderRadius: 14, flexDirection: 'row', padding: 4 },
  scopeItem: { flex: 1, borderRadius: 11, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 5, minHeight: 44 },
  rangeBar: { borderRadius: 14, flexDirection: 'row', padding: 4 },
  rangeItem: { flex: 1, borderRadius: 11, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 5, minHeight: 44 },
  rangeText: { fontSize: 12, fontWeight: '800' },
  metricRow: { flexDirection: 'row', gap: 12 },
  metricCard: { flex: 1, minHeight: 121, borderRadius: 22, padding: 15, gap: 5 },
  metricIcon: { width: 33, height: 33, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginBottom: 3 },
  metricLabel: { opacity: 0.9, fontSize: 11, fontWeight: '800' },
  metricValue: { fontSize: 21, fontWeight: '900' },
  empty: { alignItems: 'center', paddingVertical: 26 },
  emptyIcon: { width: 50, height: 50, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  emptyCopy: { textAlign: 'center', maxWidth: 250 },
  tripCard: { flexDirection: 'row', gap: 12, padding: 15 },
  routeDot: { width: 4, borderRadius: 4 },
  tripBody: { flex: 1, gap: 7 },
  tripTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 2 },
  tripTime: { fontSize: 12, fontWeight: '800' },
  timeLine: { height: 1, width: 18 },
  rateButton: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', paddingVertical: 4 },
  quickRating: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  ratingComment: { minHeight: 44, flex: 1, borderRadius: 10, borderWidth: 1, paddingHorizontal: 10, fontSize: 12 },
  thumbButton: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  rateText: { fontSize: 11, fontWeight: '900' },
  csvLink: { minHeight: 44, borderWidth: 1, borderRadius: 10, flexDirection: 'row', alignSelf: 'center', alignItems: 'center', gap: 7, padding: 8 },
  csvText: { fontSize: 12, fontWeight: '800' },
  ratingBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.42)' },
  ratingModal: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0, gap: 18, padding: 22 },
  ratingHeading: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  closeRating: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  stars: { flexDirection: 'row', justifyContent: 'center', gap: 12 },
  starButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  tags: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 8 },
  tag: { minHeight: 44, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 12, justifyContent: 'center' },
  submitRating: { minHeight: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  submitRatingText: { fontSize: 12, fontWeight: '900' },
});

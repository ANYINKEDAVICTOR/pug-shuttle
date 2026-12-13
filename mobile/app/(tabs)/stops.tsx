import AsyncStorage from '@react-native-async-storage/async-storage';
import { BellRing, Check, Clock3, MapPin, Radio, Search, ShieldCheck } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Animated, Pressable, RefreshControl, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { cancelLocalNotification, getNotificationPermission, requestNotificationPermission, scheduleLocalNotification } from '../../src/notificationService';
import { api } from '../../src/api';
import { useSettings } from '../../src/settings';
import { useTransit } from '../../src/useTransit';
import { Card, Label, LastUpdated, Muted, Page, ScreenTitle } from '../../components/ui';
import { explainNotificationEnablement } from '../../src/notificationConsent';
import { arrivalNotificationTiming } from '../../src/notificationSchedule';
import type { BusTelemetry, Direction, Stop, StopArrivalsResponse, StopArrival } from '../../src/types';
import WalkToStopCard from '../../components/WalkToStopCard';
import SupportTicketForm from '../../components/SupportTicketForm';
import TransportOfficeActions from '../../components/TransportOfficeActions';
import { formatAccraTime, isWithinServiceHours } from '../../src/serviceTime';

const STOP_ARRIVALS_CACHE_KEY = 'pug-shuttle.stop-arrivals-cache.v1';

function etaMinutes(stopId: string, bus: BusTelemetry): number | null {
  const eta = bus.stops.find((item) => item.stopId === stopId)?.etaMinutes;
  return eta ?? (stopId === bus.nextStopId ? bus.etaMinutes : null);
}

function LiveArrivalBadge() {
  const { colors, reduceMotion, dataSaver } = useSettings();
  const [opacity] = useState(() => new Animated.Value(0.45));

  useEffect(() => {
    if (reduceMotion || dataSaver) {
      opacity.setValue(1);
      return;
    }
    const animation = Animated.timing(opacity, { toValue: 1, duration: 300, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [dataSaver, opacity, reduceMotion]);

  return (
    <View style={styles.arrivalSource}>
      <Animated.View style={{ opacity }}><Radio size={13} color={colors.green} /></Animated.View>
      <Text style={[styles.arrivalSourceText, { color: colors.green }]}>LIVE GPS</Text>
    </View>
  );
}

function ArrivalItem({ arrival, liveAllowed }: { arrival: StopArrival; liveAllowed: boolean }) {
  const { colors } = useSettings();
  const time = formatAccraTime(arrival.arrivalTime);
  return (
    <View style={[styles.arrivalItem, { backgroundColor: colors.surfaceAlt }]}>
      {arrival.source === 'live' && liveAllowed ? <LiveArrivalBadge /> : (
        <View style={styles.arrivalSource}>
          <Clock3 size={12} color={colors.muted} />
          <Text style={[styles.arrivalSourceText, { color: colors.muted }]}>SCHEDULED</Text>
        </View>
      )}
      <Text style={[styles.arrivalTime, { color: colors.text }]}>{arrival.minutesAway} min · {time}</Text>
    </View>
  );
}

export default function StopsScreen() {
  const { colors, user, dataSaver } = useSettings();
  const { buses, stops, routes, refresh, lastUpdatedAt } = useTransit();
  const bus = buses.find((item) => item.busId === (user.assignedShuttleId ?? 'PUG 01')) ?? buses[0]!;
  const route = routes.find((item) => item.id === user.assignedRouteId) ?? routes[0];
  const [query, setQuery] = useState('');
  const [directionFilter, setDirectionFilter] = useState<'all' | Direction>('all');
  const [showAheadOnly, setShowAheadOnly] = useState(false);
  const [arrivalsByStop, setArrivalsByStop] = useState<Record<string, StopArrivalsResponse>>({});
  const [arrivalsError, setArrivalsError] = useState('');
  const [supportFormVisible, setSupportFormVisible] = useState(false);
  const [alerts, setAlerts] = useState<Record<string, boolean>>({});
  const [notificationIds, setNotificationIds] = useState<Record<string, string>>({});
  const [permissionGranted, setPermissionGranted] = useState(false);
  const [notifyMinutes, setNotifyMinutes] = useState<3 | 5 | 10>(5);
  const [savingStopAlert, setSavingStopAlert] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const alertKey = `pug-shuttle.stop-alerts.v2.${user.id}`;
  const stopIds = stops.map((stop) => stop.id).join('|');
  const serviceOpen = isWithinServiceHours(new Date(clockNow)) && bus.status === 'active';
  const alertStop = stops.find((stop) => stop.id === bus.nextStopId && etaMinutes(stop.id, bus) !== null)
    ?? stops.find((stop) => etaMinutes(stop.id, bus) !== null);

  useEffect(() => {
    const timer = setInterval(() => setClockNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!stopIds) return;
    let active = true;
    void AsyncStorage.getItem(STOP_ARRIVALS_CACHE_KEY).then((value) => {
      if (!active || !value) return;
      const cached = JSON.parse(value) as Record<string, StopArrivalsResponse>;
      const relevant: Record<string, StopArrivalsResponse> = {};
      stopIds.split('|').forEach((stopId) => {
        const arrival = cached[stopId];
        if (arrival) relevant[stopId] = arrival;
      });
      setArrivalsByStop((current) => ({ ...relevant, ...current }));
    }).catch((error: unknown) => console.error('Unable to restore cached stop arrivals:', error));
    const refreshArrivals = async () => {
      const requestedStopIds = stopIds.split('|');
      const results = await Promise.all(requestedStopIds.map(async (stopId) => {
        try {
          return await api.stopArrivals(stopId);
        } catch {
          return null;
        }
      }));
      if (!active) return;
      const available = results.filter((item): item is StopArrivalsResponse => item !== null);
      if (available.length) {
        setArrivalsByStop((current) => {
          const next = { ...current, ...Object.fromEntries(available.map((item) => [item.stopId, item])) };
          void AsyncStorage.setItem(STOP_ARRIVALS_CACHE_KEY, JSON.stringify(next)).catch((error: unknown) => {
            console.error('Unable to cache stop arrivals:', error);
          });
          return next;
        });
      }
      setArrivalsError(available.length === requestedStopIds.length ? '' : 'Some scheduled arrivals could not be loaded.');
    };
    void refreshArrivals();
    const timer = setInterval(() => { void refreshArrivals(); }, dataSaver ? 120_000 : 30_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [dataSaver, stopIds]);

  useEffect(() => {
    let active = true;
    void api.profile(user.id).then((profile) => {
      if (active) setNotifyMinutes(profile.preferences.notifyMinutes);
    }).catch(() => {
      if (active) setNotifyMinutes(5);
    });
    void AsyncStorage.getItem(alertKey).then((value) => {
      if (!active || !value) return;
      const saved = JSON.parse(value) as { alerts?: Record<string, boolean>; notificationIds?: Record<string, string> };
      setAlerts(saved.alerts ?? {});
      setNotificationIds(saved.notificationIds ?? {});
    }).catch(() => undefined);
    void getNotificationPermission().then((granted) => {
      if (active) setPermissionGranted(granted);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [alertKey, user.id]);

  const activeDirection = directionFilter === 'all' ? bus.direction : directionFilter;
  const directionBus = buses.find((item) => item.direction === activeDirection) ?? bus;
  const orderedStops = useMemo(() => {
    const ordered = (route?.stopIds ?? stops.map((stop) => stop.id))
      .map((id) => stops.find((stop) => stop.id === id))
      .filter((stop): stop is Stop => Boolean(stop));
    return activeDirection === 'campus_to_hostel' ? ordered.reverse() : ordered;
  }, [activeDirection, route?.stopIds, stops]);
  const nextStopIndex = orderedStops.findIndex((stop) => stop.id === (directionBus.nextStopId ?? directionBus.currentStopId));
  const aheadStopIds = useMemo(() => new Set(nextStopIndex >= 0
    ? orderedStops.slice(nextStopIndex).map((stop) => stop.id)
    : orderedStops.map((stop) => stop.id)), [nextStopIndex, orderedStops]);
  const visibleStops = useMemo(() => orderedStops.filter((stop) =>
    (!showAheadOnly || aheadStopIds.has(stop.id))
    && `${stop.name} ${stop.address}`.toLowerCase().includes(query.trim().toLowerCase())),
  [aheadStopIds, orderedStops, query, showAheadOnly]);
  const hasLastBusWarning = Object.values(arrivalsByStop).some((item) => item.lastBusWarning);

  const saveAlertSettings = async (
    nextAlerts: Record<string, boolean>,
    nextIds: Record<string, string>,
  ) => {
    await AsyncStorage.setItem(alertKey, JSON.stringify({ alerts: nextAlerts, notificationIds: nextIds }));
    setAlerts(nextAlerts);
    setNotificationIds(nextIds);
  };

  const toggleAlert = async (stop: Stop, leadTime = notifyMinutes) => {
    if (savingStopAlert) return;
    setSavingStopAlert(true);
    try {
      if (alerts[stop.id]) {
        const nextAlerts = { ...alerts, [stop.id]: false };
        const nextIds = { ...notificationIds };
        const scheduledId = nextIds[stop.id];
        if (scheduledId) await cancelLocalNotification(scheduledId);
        delete nextIds[stop.id];
        await saveAlertSettings(nextAlerts, nextIds);
        return;
      }

      const minutes = etaMinutes(stop.id, bus);
      if (minutes === null) throw new Error('A live ETA is not available for this stop yet.');
      const timing = arrivalNotificationTiming(minutes, leadTime);
      const shouldEnable = await explainNotificationEnablement(
        'Enable this arrival reminder?',
        `This device will show a local notification about ${bus.busId} arriving at ${stop.name} in about ${timing.leadMinutes} minutes.`,
      );
      if (!shouldEnable) return;
      const granted = await requestNotificationPermission();
      setPermissionGranted(granted);
      if (!granted) throw new Error('Allow notifications in your browser or device settings to enable a stop reminder.');
      const identifier = await scheduleLocalNotification({
        title: `${bus.busId} arriving in ${timing.leadMinutes} min`,
        body: `Estimated arrival at ${stop.name} in about ${minutes} minutes.`,
        data: { stopId: stop.id },
        delaySeconds: timing.delaySeconds,
      });
      await saveAlertSettings({ ...alerts, [stop.id]: true }, { ...notificationIds, [stop.id]: identifier });
    } catch (error) {
      Alert.alert('Unable to update stop alert', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSavingStopAlert(false);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await refresh();
      const results = await Promise.all(stops.map((stop) => api.stopArrivals(stop.id).catch((error: unknown) => {
        console.error(`Unable to refresh arrivals for ${stop.id}:`, error);
        return null;
      })));
      const available = results.filter((item): item is StopArrivalsResponse => item !== null);
      if (available.length) {
        setArrivalsByStop((current) => ({
          ...current,
          ...Object.fromEntries(available.map((item) => [item.stopId, item])),
        }));
      }
      setArrivalsError(available.length === stops.length ? '' : 'Some scheduled arrivals could not be loaded.');
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <Page refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={colors.primary} />}>
      <ScreenTitle title="Campus stops" subtitle="Live arrivals and waiting riders" />
      <LastUpdated timestamp={lastUpdatedAt} />
      <View style={[styles.search, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Search size={18} color={colors.muted} />
        <TextInput
          accessibilityLabel="Search campus stops"
          placeholder="Search stops or addresses"
          placeholderTextColor={colors.muted}
          value={query}
          onChangeText={setQuery}
          style={[styles.searchInput, { color: colors.text }]}
          returnKeyType="search"
        />
      </View>
      <View style={styles.tip}>
        <View style={[styles.tipIcon, { backgroundColor: colors.primarySoft }]}><BellRing size={17} color={colors.primary} /></View>
        <View style={styles.tipCopy}><Label style={styles.tipTitle}>Get notified when your bus is 5 minutes away</Label><Muted>{permissionGranted ? 'Device notification permission is enabled.' : 'You can turn this local reminder off any time.'}</Muted></View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={alertStop && alerts[alertStop.id] ? 'Arrival alert enabled' : 'Allow arrival alert'}
          disabled={!alertStop || savingStopAlert || Boolean(alertStop && alerts[alertStop.id])}
          onPress={() => alertStop && void toggleAlert(alertStop, 5)}
          style={[styles.allowAlert, { backgroundColor: colors.primary, opacity: !alertStop || savingStopAlert || Boolean(alertStop && alerts[alertStop.id]) ? 0.55 : 1 }]}
        >
          <Text style={{ color: colors.onPrimary, fontSize: 12, fontWeight: '900' }}>{alertStop && alerts[alertStop.id] ? 'Enabled' : 'Allow'}</Text>
        </Pressable>
      </View>
      <WalkToStopCard userId={user.id} stops={stops} bus={bus} />
      <Card style={styles.filters}>
        <Label>Direction</Label>
        <View style={styles.directionOptions}>
          {([
            { value: 'all', label: 'All Stops' },
            { value: 'hostel_to_campus', label: 'To Main Campus' },
            { value: 'campus_to_hostel', label: 'To Hostel' },
          ] as const).map((option) => {
            const selected = directionFilter === option.value;
            return (
              <Pressable key={option.value} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => setDirectionFilter(option.value)} style={[styles.directionButton, selected ? { backgroundColor: colors.primarySelected, borderColor: colors.primarySelected } : { backgroundColor: colors.surface, borderColor: colors.border }]}>
                {selected ? <Check size={16} color={colors.onPrimarySelected} /> : null}
                <Text style={{ color: selected ? colors.onPrimarySelected : colors.text, fontSize: 14, fontWeight: '800' }}>{option.label}</Text>
              </Pressable>
            );
          })}
        </View>
        <View style={styles.aheadRow}>
          <View style={styles.aheadCopy}><Label>Show stops ahead only</Label><Muted>Uses the shuttle&apos;s current direction and next stop.</Muted></View>
          <Switch accessibilityLabel="Show stops ahead only" value={showAheadOnly} onValueChange={setShowAheadOnly} trackColor={{ false: colors.border, true: colors.primary }} />
        </View>
      </Card>
      {hasLastBusWarning ? <Card style={styles.warning}><Label>Last shuttle today</Label><Muted>Service ends at 8:00 PM. Plan to board before the final departure.</Muted></Card> : null}
      {arrivalsError ? (
        <View style={styles.arrivalsError}>
          <Muted accessibilityRole="alert">{arrivalsError}</Muted>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retry arrival updates"
            onPress={() => void onRefresh()}
            style={[styles.retryButton, { backgroundColor: colors.primarySoft }]}
          >
            <Text style={{ color: colors.primary, fontWeight: '800' }}>Retry</Text>
          </Pressable>
        </View>
      ) : null}
      <View style={styles.listHeader}>
        <Label>{directionFilter === 'all' ? 'All stops' : directionFilter === 'hostel_to_campus' ? 'Stops to Main Campus' : 'Stops to Hostel'}</Label>
        <Muted>{visibleStops.length} locations</Muted>
      </View>
      {visibleStops.length === 0 ? (
        <Card><Label>No stops found</Label><Muted>Try another stop name.</Muted></Card>
      ) : visibleStops.map((stop) => {
        const isNextStop = directionBus.nextStopId === stop.id;
        const eta = etaMinutes(stop.id, directionBus);
        const stopArrivals = (arrivalsByStop[stop.id]?.arrivals ?? [])
          .filter((arrival) => directionFilter === 'all' || arrival.direction === directionFilter)
          .slice(0, 3);
        return (
          <Card key={stop.id} style={styles.stopCard}>
            <View style={[styles.pin, { backgroundColor: isNextStop ? colors.primarySoft : colors.surfaceAlt }]}>
              <MapPin size={18} color={isNextStop ? colors.primary : colors.muted} />
            </View>
            <View style={styles.stopMain}>
              <View style={styles.stopTop}>
                <Label style={styles.stopName}>{stop.name}</Label>
                {isNextStop ? <View style={[styles.next, { backgroundColor: colors.greenSoft }]}><Text style={[styles.nextText, { color: colors.green }]}>NEXT</Text></View> : null}
              </View>
              <Muted>{stop.address}</Muted>
              <Muted>{stop.landmark}</Muted>
              <View style={styles.stopFoot}>
                <Text style={[styles.eta, { color: colors.primary }]}>{eta === null ? 'ETA unavailable' : `${eta} min away`}</Text>
                <Text style={[styles.waiting, { color: colors.muted }]}>{stop.waitingCount ?? 0} waiting</Text>
              </View>
              <Muted>Next 3 arrivals</Muted>
              <View style={styles.arrivalList}>
                {stopArrivals.length
                  ? stopArrivals.map((arrival, index) => <ArrivalItem key={`${stop.id}-${arrival.arrivalTime}-${index}`} arrival={arrival} liveAllowed={serviceOpen} />)
                  : <Muted>No upcoming arrival for this direction.</Muted>}
              </View>
            </View>
            <Pressable
              accessibilityRole="switch"
              accessibilityLabel={`Arrival alert for ${stop.name}`}
              accessibilityState={{ checked: Boolean(alerts[stop.id]) }}
              disabled={savingStopAlert}
              onPress={() => void toggleAlert(stop)}
              style={[styles.alertToggle, { backgroundColor: alerts[stop.id] ? colors.primary : colors.surfaceAlt }]}
            >
              <BellRing size={16} color={alerts[stop.id] ? colors.onPrimary : colors.muted} />
            </Pressable>
          </Card>
        );
      })}
      <Card style={styles.privacy}>
        <ShieldCheck size={18} color={colors.green} />
        <View style={styles.tipCopy}><Label style={styles.tipTitle}>Location privacy</Label><Muted>Driver coordinates are shared only during an active shift. Rider location is not uploaded.</Muted></View>
      </Card>
      <TransportOfficeActions />
      {(user.role === 'student' || user.role === 'staff') ? (
        <Pressable accessibilityRole="button" onPress={() => setSupportFormVisible(true)} style={[styles.reportButton, { backgroundColor: colors.primarySoft }]}>
          <Text style={[styles.reportText, { color: colors.primary }]}>Report Lost Item / Issue</Text>
        </Pressable>
      ) : null}
      <SupportTicketForm visible={supportFormVisible} onClose={() => setSupportFormVisible(false)} busId={bus.busId} />
    </Page>
  );
}

const styles = StyleSheet.create({
  search: { height: 50, borderRadius: 16, borderWidth: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 15, gap: 10 },
  searchInput: { flex: 1, fontSize: 13, height: '100%' },
  tip: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  tipIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  tipCopy: { flex: 1, gap: 3 },
  tipTitle: { fontSize: 13 },
  allowAlert: { minHeight: 44, minWidth: 62, paddingHorizontal: 10, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  filters: { gap: 10 },
  directionOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  directionButton: { minHeight: 44, borderRadius: 10, borderWidth: 1, paddingHorizontal: 12, justifyContent: 'center' },
  aheadRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  aheadCopy: { flex: 1, gap: 2 },
  warning: { borderColor: '#D97706', borderWidth: 1 },
  arrivalsError: { gap: 6 },
  retryButton: { minHeight: 44, paddingHorizontal: 12, borderRadius: 10, alignSelf: 'flex-start', justifyContent: 'center' },
  listHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: -8 },
  stopCard: { flexDirection: 'row', gap: 12, padding: 14, alignItems: 'flex-start' },
  pin: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  stopMain: { flex: 1, gap: 4 },
  stopTop: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  stopName: { fontSize: 14 },
  next: { paddingHorizontal: 6, paddingVertical: 3, borderRadius: 6 },
  nextText: { fontSize: 8, fontWeight: '900' },
  stopFoot: { flexDirection: 'row', gap: 12, marginTop: 4 },
  eta: { fontSize: 11, fontWeight: '800' },
  waiting: { fontSize: 11 },
  arrivalList: { gap: 5, marginTop: 3 },
  arrivalItem: { borderRadius: 9, paddingHorizontal: 8, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 5 },
  arrivalSource: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  arrivalSourceText: { fontSize: 8, fontWeight: '900' },
  arrivalTime: { fontSize: 9, fontWeight: '800' },
  alertToggle: { width: 44, height: 44, borderRadius: 13, justifyContent: 'center', alignItems: 'center' },
  privacy: { flexDirection: 'row', gap: 10, padding: 14 },
  reportButton: { minHeight: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  reportText: { fontSize: 11, fontWeight: '900' },
});

import { Navigation2 } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { api } from '../../src/api';
import { getCurrentLocation, requestLocationPermission } from '../../src/locationService';
import { demoRoutes, demoTelemetry } from '../../src/mockData';
import { useSettings } from '../../src/settings';
import { useTransit } from '../../src/useTransit';
import { Card, Label, LastUpdated, Muted, Page, ScreenTitle, StatusPill } from '../../components/ui';
import ShuttleMap from '../../components/ShuttleMap';
import ShareRideButton from '../../components/ShareRideButton';
import type { MapLocation, MapRegion } from '../../components/ShuttleMap.types';
import type { Stop } from '../../src/types';
import { FEATURES, isSignalStale } from '../../src/config';
import { formatCountdown, getNextShuttleCountdown, isWithinServiceHours } from '../../src/serviceTime';

const initialRegion: MapRegion = {
  latitude: 6.6763,
  longitude: -0.7446,
  latitudeDelta: 0.008,
  longitudeDelta: 0.008,
};

export default function MapScreen() {
  const { colors, user } = useSettings();
  const { buses, stops, routes, refresh, lastUpdatedAt } = useTransit();
  const [region, setRegion] = useState(initialRegion);
  const [editing, setEditing] = useState(false);
  const [addingStop, setAddingStop] = useState(false);
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [previewCoordinate, setPreviewCoordinate] = useState<MapLocation | null>(null);
  const [userLocation, setUserLocation] = useState<MapLocation | null>(null);
  const [stopName, setStopName] = useState('');
  const [landmark, setLandmark] = useState('');
  const [routeOrder, setRouteOrder] = useState('');
  const [savingStop, setSavingStop] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const serviceNow = new Date(clockNow);
  const route = routes.find((item) => item.id === user.assignedRouteId) ?? demoRoutes[0]!;
  const bus = buses.find((item) => item.busId === (user.assignedShuttleId ?? 'PUG 01')) ?? buses[0] ?? demoTelemetry;
  const busRunning = bus.driverShiftActive || (isWithinServiceHours(serviceNow)
    && bus.status === 'active'
    && (bus.telemetryMode !== 'SIMULATED_DEMO' || FEATURES.DEMO_MODE));
  const demoSimulation = busRunning && FEATURES.DEMO_MODE && bus.telemetryMode === 'SIMULATED_DEMO';
  const liveUpdates = busRunning
    && (bus.telemetryMode === 'LIVE_DRIVER_GPS' || bus.telemetryMode === 'HARDWARE_TRACKER')
    && !isSignalStale(bus.updatedAt, clockNow);
  const activeBuses = busRunning
    ? [...new Map(buses.filter((item) => item.status === 'active'
      && (item.driverShiftActive
        ? item.telemetryMode === 'LIVE_DRIVER_GPS'
        : item.telemetryMode === 'HARDWARE_TRACKER'
          || (item.telemetryMode === 'SIMULATED_DEMO' && FEATURES.DEMO_MODE)))
      .map((item) => [item.busId, item])).values()]
    : [];
  const nextShuttle = getNextShuttleCountdown(serviceNow);
  const orderedStops = useMemo(
    () => route.stopIds.map((id) => stops.find((stop) => stop.id === id)).filter((stop): stop is Stop => Boolean(stop)),
    [route.stopIds, stops],
  );
  const selectedStop = stops.find((stop) => stop.id === selectedStopId) ?? null;
  const nextStop = stops.find((stop) => stop.id === bus.nextStopId);
  const travelStops = bus.direction === 'campus_to_hostel' ? [...orderedStops].reverse() : orderedStops;
  const currentStop = stops.find((stop) => stop.id === bus.currentStopId);
  const currentStopIndex = travelStops.findIndex((stop) => stop.id === bus.currentStopId);
  const nextStopIndex = travelStops.findIndex((stop) => stop.id === bus.nextStopId);
  const hasNextStop = Boolean(bus.nextStopId);
  const passedStops = nextStopIndex >= 0 ? nextStopIndex : currentStopIndex >= 0 ? currentStopIndex + 1 : 0;
  const routeProgress = travelStops.length ? passedStops / travelStops.length : 0;
  const progressLocation = currentStop && nextStop
    ? `Between ${currentStop.name} and ${nextStop.name}`
    : nextStop?.name ?? currentStop?.name ?? 'Route location unavailable';

  useEffect(() => {
    const timer = setInterval(() => setClockNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);

  const centerOnMe = async () => {
    try {
      if (!(await requestLocationPermission())) throw new Error('Allow location access to center the map.');
      const position = await getCurrentLocation();
      const location = { ...position, accuracyMeters: position.accuracyMeters };
      setUserLocation(location);
      setRegion({ ...position, latitudeDelta: 0.003, longitudeDelta: 0.003 });
    } catch (error) {
      Alert.alert('Location unavailable', error instanceof Error ? error.message : 'Your current location could not be read.');
    }
  };

  const captureGpsLocation = async () => {
    try {
      if (!(await requestLocationPermission())) throw new Error('Allow location access to capture this stop.');
      const position = await getCurrentLocation();
      const location = { ...position, accuracyMeters: position.accuracyMeters };
      setPreviewCoordinate(location);
      setUserLocation(location);
      setRegion({ ...position, latitudeDelta: 0.003, longitudeDelta: 0.003 });
    } catch (error) {
      Alert.alert('GPS capture unavailable', error instanceof Error ? error.message : 'The device location could not be read.');
    }
  };

  const startEditing = () => {
    const first = orderedStops[0];
    setSelectedStopId(first?.id ?? null);
    setStopName(first?.name ?? '');
    setLandmark(first?.landmark ?? '');
    setRouteOrder(first ? String(first.order) : '0');
    setPreviewCoordinate(null);
    setAddingStop(false);
    setEditing(true);
  };

  const chooseStop = (stop: Stop) => {
    setAddingStop(false);
    setSelectedStopId(stop.id);
    setStopName(stop.name);
    setLandmark(stop.landmark);
    setRouteOrder(String(stop.order));
    setPreviewCoordinate(null);
  };

  const startAddingStop = () => {
    setAddingStop(true);
    setSelectedStopId(null);
    setStopName('');
    setLandmark('');
    setRouteOrder(String(orderedStops.length));
    setPreviewCoordinate(null);
  };

  const saveStop = async () => {
    const order = Number(routeOrder);
    if (!previewCoordinate) {
      Alert.alert('Choose a map location', 'Tap the map, drag the selected stop pin, or use your current GPS before saving.');
      return;
    }
    if (!stopName.trim() || !landmark.trim() || !Number.isInteger(order) || order < 0) {
      Alert.alert('Stop details required', 'Enter a stop name, landmark, and a valid route order.');
      return;
    }
    setSavingStop(true);
    try {
      if (addingStop) {
        const created = await api.createStop({
          name: stopName.trim(),
          landmark: landmark.trim(),
          latitude: previewCoordinate.latitude,
          longitude: previewCoordinate.longitude,
          routeOrder: order,
          routeId: route.id,
        });
        setSelectedStopId(created.id);
      } else if (selectedStopId) {
        await api.updateStop(selectedStopId, {
          name: stopName.trim(),
          landmark: landmark.trim(),
          latitude: previewCoordinate.latitude,
          longitude: previewCoordinate.longitude,
          routeOrder: order,
        });
      } else {
        throw new Error('Select an existing stop or choose Add New Junction.');
      }
      await refresh();
      setPreviewCoordinate(null);
      Alert.alert('Stop saved', 'The surveyed coordinates and route geometry have been updated.');
    } catch (error) {
      Alert.alert('Unable to save stop', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSavingStop(false);
    }
  };

  const onMapTap = useCallback((coordinate: MapLocation) => {
    if (editing) setPreviewCoordinate(coordinate);
  }, [editing]);

  const onRefresh = async () => {
    setRefreshing(true);
    try { await refresh(); } finally { setRefreshing(false); }
  };

  return (
    <Page contentContainerStyle={styles.page} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={colors.primary} />}>
      <ScreenTitle title="Campus map" subtitle={busRunning ? `${liveUpdates ? 'Live' : 'Scheduled'} shuttle route · Okwahu Campus, Abetifi` : 'Shuttle route · Okwahu Campus, Abetifi'} />
      <LastUpdated timestamp={lastUpdatedAt} />
      {user.role === 'admin' ? (
        <View style={styles.surveyToggle}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={editing ? 'Close stop survey' : 'Edit or capture stops'}
            onPress={() => editing ? setEditing(false) : startEditing()}
            style={[styles.toggle, { backgroundColor: editing ? colors.primary : colors.surface, borderColor: colors.border }]}
          >
            <Text style={{ color: editing ? colors.onPrimary : colors.text, fontSize: 12, fontWeight: '800' }}>
              {editing ? 'Close stop survey' : 'Edit / Capture Stops'}
            </Text>
          </Pressable>
        </View>
      ) : null}
      {editing ? (
        <Card style={styles.editor}>
          <View style={styles.editorHeading}>
            <View style={styles.editorCopy}>
              <Label>On-map stop survey</Label>
              <Muted>Select a saved stop or add a new junction. Coordinates remain approximate until you capture and save them.</Muted>
            </View>
            <StatusPill label="ADMIN" tone="green" />
          </View>
          <View style={styles.selectionRow}>
            {orderedStops.map((stop) => (
              <Pressable
                key={stop.id}
                accessibilityRole="button"
                accessibilityLabel={`Edit ${stop.name}`}
                onPress={() => chooseStop(stop)}
                style={[styles.stopChip, { backgroundColor: selectedStopId === stop.id ? colors.primarySelected : colors.surfaceAlt, borderColor: selectedStopId === stop.id ? colors.primarySelected : colors.border, borderWidth: 1 }]}
              >
                <Text style={{ color: selectedStopId === stop.id ? colors.onPrimarySelected : colors.text, fontSize: 12, fontWeight: '800' }}>
                  {stop.name}
                </Text>
              </Pressable>
            ))}
            <Pressable accessibilityRole="button" onPress={startAddingStop} style={[styles.stopChip, { backgroundColor: addingStop ? colors.primarySelected : colors.greenSoft, borderColor: addingStop ? colors.primarySelected : colors.border, borderWidth: 1 }]}>
              <Text style={{ color: addingStop ? colors.onPrimarySelected : colors.green, fontSize: 12, fontWeight: '900' }}>+ Add junction</Text>
            </Pressable>
          </View>
          <TextInput
            accessibilityLabel="Stop name"
            value={stopName}
            onChangeText={setStopName}
            placeholder="Stop name"
            placeholderTextColor={colors.muted}
            style={[styles.input, { backgroundColor: colors.surfaceAlt, borderColor: colors.border, color: colors.text }]}
          />
          <View style={styles.inputRow}>
            <TextInput
              accessibilityLabel="Stop landmark"
              value={landmark}
              onChangeText={setLandmark}
              placeholder="Landmark / address"
              placeholderTextColor={colors.muted}
              style={[styles.input, styles.landmarkInput, { backgroundColor: colors.surfaceAlt, borderColor: colors.border, color: colors.text }]}
            />
            <TextInput
              accessibilityLabel="Route stop order"
              value={routeOrder}
              onChangeText={setRouteOrder}
              keyboardType="number-pad"
              placeholder="Order"
              placeholderTextColor={colors.muted}
              style={[styles.input, styles.orderInput, { backgroundColor: colors.surfaceAlt, borderColor: colors.border, color: colors.text }]}
            />
          </View>
          <View style={styles.coordinateRow}>
            <View style={styles.editorCopy}>
              <Label>{previewCoordinate ? `${previewCoordinate.latitude.toFixed(6)}, ${previewCoordinate.longitude.toFixed(6)}` : selectedStop ? `Saved: ${selectedStop.latitude.toFixed(6)}, ${selectedStop.longitude.toFixed(6)}` : 'Tap the map to set coordinates'}</Label>
              <Muted>{previewCoordinate?.accuracyMeters === null || previewCoordinate?.accuracyMeters === undefined
                ? (previewCoordinate ? 'Map pin selected · accuracy not measured' : `Saved status: ${selectedStop?.coordinateStatus ?? 'not saved'}`)
                : `GPS accuracy ±${Math.round(previewCoordinate.accuracyMeters)}m`}</Muted>
            </View>
            <Pressable accessibilityRole="button" onPress={() => void captureGpsLocation()} style={[styles.smallButton, { backgroundColor: colors.surfaceAlt }]}>
              <Text style={[styles.smallButtonText, { color: colors.primary }]}>Use My GPS</Text>
            </Pressable>
          </View>
          <Pressable
            accessibilityRole="button"
            disabled={savingStop}
            onPress={() => void saveStop()}
            style={[styles.saveButton, { backgroundColor: colors.primary, opacity: savingStop ? 0.6 : 1 }]}
          >
            <Text style={[styles.saveButtonText, { color: colors.onPrimary }]}>{savingStop ? 'Saving…' : addingStop ? '+ Add New Junction Here' : 'Save Stop Location'}</Text>
          </Pressable>
        </Card>
      ) : null}
      <ShuttleMap
        route={route}
        bus={bus}
        buses={activeBuses}
        stops={orderedStops}
        region={region}
        onRegionChange={setRegion}
        onCenterOnMe={() => void centerOnMe()}
        colors={colors}
        captureMode={editing}
        selectedStopId={selectedStopId}
        previewCoordinate={previewCoordinate}
        userLocation={userLocation}
        onMapTap={onMapTap}
      />
      {busRunning ? (
        <Card style={styles.liveProgress}>
          <View style={styles.progressHeading}>
            <View style={styles.busCopy}>
              <Label>{liveUpdates ? 'LIVE STREET · ONBOARD PROGRESS' : 'SCHEDULED ROUTE PROGRESS'}</Label>
              <Muted numberOfLines={2}>{progressLocation}</Muted>
            </View>
            <StatusPill label={liveUpdates ? 'LIVE' : demoSimulation ? 'DEMO' : 'SCHEDULED'} tone={liveUpdates ? 'green' : 'orange'} />
          </View>
          <View style={[styles.progressTrack, { backgroundColor: colors.surfaceAlt }]}>
            <View style={[styles.progressFill, { width: `${Math.min(100, Math.max(0, routeProgress * 100))}%`, backgroundColor: colors.green }]} />
          </View>
          <View style={styles.progressMeta}>
            <Muted>{Math.min(passedStops, Math.max(0, travelStops.length - (hasNextStop ? 1 : 0)))} of {travelStops.length} junctions passed</Muted>
            <Muted>{liveUpdates ? `${Math.round(bus.speedKph)} km/h · Next ETA ${bus.etaMinutes} min` : `Scheduled ETA · ${bus.etaMinutes} min`}</Muted>
          </View>
        </Card>
      ) : (
        <Card style={styles.nextShuttleCard}>
          <View style={[styles.busIcon, { backgroundColor: colors.primarySoft }]}><Navigation2 size={19} color={colors.primary} /></View>
          <View style={styles.busCopy}>
            <StatusPill label="Scheduled" tone="muted" />
            <Label>Next shuttle {nextShuttle.timeLabel}, in {formatCountdown(nextShuttle.minutesUntil)}</Label>
          </View>
        </Card>
      )}
      {busRunning ? (
        <Card style={styles.busCard}>
          <View style={styles.busHead}>
            <View style={[styles.busIcon, { backgroundColor: colors.primarySoft }]}><Navigation2 size={19} color={colors.primary} /></View>
            <View style={styles.busCopy}>
              <Label>{bus.busId} · {bus.routeName}</Label>
              <Muted>{liveUpdates ? 'Live updates' : demoSimulation ? 'Demo simulation' : 'Scheduled service'} · {bus.driverName}</Muted>
            </View>
            <View style={styles.eta}><Text style={[styles.etaValue, { color: colors.primary }]}>{bus.etaMinutes}</Text><Muted>{liveUpdates ? 'MIN' : 'SCHEDULED'}</Muted></View>
          </View>
          <View style={[styles.seatBar, { backgroundColor: colors.surfaceAlt }]}>
            <View style={[styles.seatFill, { width: `${bus.totalSeats ? (bus.seatsOccupied / bus.totalSeats) * 100 : 0}%`, backgroundColor: colors.green }]} />
          </View>
          <Muted>{bus.seatsOccupied} of {bus.totalSeats} seats occupied · {bus.seatsAvailable} free · {bus.waitingCount} waiting</Muted>
          <Muted>Next stop: {nextStop?.name ?? currentStop?.name ?? 'Route stop'}</Muted>
          <StatusPill
            label={liveUpdates && bus.telemetryMode === 'LIVE_DRIVER_GPS'
              ? `LIVE GPS · Updated ${Math.max(0, Math.floor((clockNow - Date.parse(bus.updatedAt)) / 1000))}s ago`
              : liveUpdates && bus.telemetryMode === 'HARDWARE_TRACKER' ? 'HARDWARE GPS'
                : bus.driverShiftActive && bus.telemetryMode === 'LIVE_DRIVER_GPS'
                  ? `GPS SIGNAL STALE · Updated ${Math.max(0, Math.floor((clockNow - Date.parse(bus.updatedAt)) / 1000))}s ago`
                  : bus.driverShiftActive ? 'WAITING FOR GPS' : demoSimulation ? 'DEMO SIM' : 'SCHEDULED'}
            tone={liveUpdates ? 'green' : 'orange'}
          />
          {liveUpdates && bus.telemetryMode === 'LIVE_DRIVER_GPS'
            ? <Muted>{Math.round(bus.speedKph)} km/h · ±{Math.round(bus.accuracyMeters ?? 0)}m</Muted>
            : null}
          {(user.role === 'student' || user.role === 'staff') ? <ShareRideButton /> : null}
        </Card>
      ) : null}
      <View style={styles.stopsTitle}><Label>Route stops</Label><Muted>{orderedStops.length} locations</Muted></View>
      <View style={styles.timeline}>
        {orderedStops.map((stop, index) => {
          const eta = busRunning ? bus.stops.find((item) => item.stopId === stop.id)?.etaMinutes : null;
          return (
            <View key={stop.id} style={styles.timelineRow}>
              <View style={styles.timelineRail}>
                <View style={[styles.timelineDot, { backgroundColor: stop.id === bus.nextStopId ? colors.primary : colors.surface, borderColor: route.color }]} />
                {index < orderedStops.length - 1 ? <View style={[styles.timelineLine, { backgroundColor: colors.border }]} /> : null}
              </View>
              <View style={styles.timelineInfo}>
                <Label>{stop.name}</Label>
                <Muted>{stop.address} · {stop.coordinateStatus}</Muted>
              </View>
              <Muted>{stop.id === bus.currentStopId && busRunning ? 'Now' : eta === null || eta === undefined ? 'Scheduled' : `${eta} min`}</Muted>
            </View>
          );
        })}
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  page: { paddingBottom: 120 },
  surveyToggle: { flexDirection: 'row', justifyContent: 'flex-end' },
  toggle: { minHeight: 44, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, justifyContent: 'center' },
  editor: { gap: 10 },
  editorHeading: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  editorCopy: { flex: 1, gap: 4 },
  selectionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  stopChip: { maxWidth: '100%', minHeight: 44, borderRadius: 10, paddingHorizontal: 9, paddingVertical: 7, justifyContent: 'center' },
  input: { minHeight: 44, borderRadius: 12, borderWidth: 1, paddingHorizontal: 11, fontSize: 12 },
  inputRow: { flexDirection: 'row', gap: 8 },
  landmarkInput: { flex: 1 },
  orderInput: { width: 76 },
  coordinateRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  smallButton: { minHeight: 44, borderRadius: 10, paddingHorizontal: 10, justifyContent: 'center' },
  smallButtonText: { fontSize: 12, fontWeight: '900' },
  saveButton: { minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  saveButtonText: { fontSize: 12, fontWeight: '900' },
  busCard: { gap: 12 },
  nextShuttleCard: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  liveProgress: { gap: 9, padding: 13 },
  progressHeading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  progressTrack: { height: 6, borderRadius: 4, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 4 },
  progressMeta: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  busHead: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  busIcon: { width: 42, height: 42, borderRadius: 14, justifyContent: 'center', alignItems: 'center' },
  busCopy: { flex: 1, gap: 4 },
  eta: { alignItems: 'center' },
  etaValue: { fontSize: 22, fontWeight: '900' },
  seatBar: { height: 7, borderRadius: 5, overflow: 'hidden' },
  seatFill: { height: 7, borderRadius: 5 },
  stopsTitle: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  timeline: { gap: 0 },
  timelineRow: { flexDirection: 'row', minHeight: 58, gap: 10, alignItems: 'center' },
  timelineRail: { width: 22, alignItems: 'center', alignSelf: 'stretch' },
  timelineDot: { marginTop: 16, width: 14, height: 14, borderRadius: 8, borderWidth: 2 },
  timelineLine: { width: 2, flex: 1, marginVertical: -1 },
  timelineInfo: { flex: 1, gap: 2, paddingVertical: 8 },
});

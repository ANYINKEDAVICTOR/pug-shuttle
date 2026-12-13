import MapView, { AnimatedRegion, Circle, Marker, Polyline, PROVIDER_GOOGLE, PROVIDER_DEFAULT, type MapMarkerProps, type MapPressEvent } from 'react-native-maps';
import { LocateFixed, MapPin } from 'lucide-react-native';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import type { ComponentType, ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import Svg, { Rect, Path } from 'react-native-svg';
import type { ShuttleMapProps } from './ShuttleMap.types';
import { FEATURES, isSignalStale } from '../src/config';
import { smoothHeading } from '../src/geo';
import { formatServiceClock } from '../src/serviceTime';
import { useSettings } from '../src/settings';

type MapType = 'street' | 'satellite' | 'hybrid';
type AnimatedBusMarkerProps = Omit<MapMarkerProps, 'coordinate' | 'rotation'> & {
  coordinate: AnimatedRegion;
  rotation: Animated.Value;
  children?: ReactNode;
};
// react-native-maps types its animated marker as static coordinates and omits custom children.
const AnimatedMarker = Marker.Animated as unknown as ComponentType<AnimatedBusMarkerProps>;

const darkMapStyle = [
  { elementType: 'geometry', stylers: [{ color: '#202c27' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#d8e6dd' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#18251f' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#394a41' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#14231f' }] },
  { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#26372e' }] },
];

export default function ShuttleMap({
  route,
  bus,
  buses = [bus],
  stops,
  region,
  onRegionChange,
  onCenterOnMe,
  colors,
  captureMode,
  selectedStopId,
  previewCoordinate,
  userLocation,
  onMapTap,
}: ShuttleMapProps) {
  const map = useRef<MapView>(null);
  const zoom = useRef(16);
  const [mapType, setMapType] = useState<MapType>('street');
  const [followingBus, setFollowingBus] = useState(false);
  const [headingUp, setHeadingUp] = useState(false);
  const [staleNow, setStaleNow] = useState(() => Date.now());
  const { dataSaver: dataSaverEnabled, reduceMotion } = useSettings();
  const dataSaver = FEATURES.DATA_SAVER && dataSaverEnabled;
  const animate = !dataSaver && !reduceMotion;
  const isDark = colors.surface === '#18251F';
  const activeBuses = useMemo(
    () => [...new Map(buses.filter((item) => item.status === 'active'
      && (item.driverShiftActive
        ? item.telemetryMode === 'LIVE_DRIVER_GPS'
        : item.telemetryMode === 'HARDWARE_TRACKER'
          || (item.telemetryMode === 'SIMULATED_DEMO' && FEATURES.DEMO_MODE)))
      .map((item) => [item.busId, item])).values()],
    [buses],
  );
  const selectedActiveBus = activeBuses.find((item) => item.busId === bus.busId);

  useEffect(() => {
    const timer = setInterval(() => setStaleNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (followingBus) {
      map.current?.animateToRegion({ ...region, latitude: bus.latitude, longitude: bus.longitude }, animate ? 250 : 0);
    }
  }, [animate, bus.latitude, bus.longitude, followingBus, region]);

  useEffect(() => {
    const camera = headingUp
      ? {
        center: { latitude: bus.latitude, longitude: bus.longitude },
        heading: bus.heading ?? 0,
        pitch: 0,
        zoom: zoom.current,
      }
      : { heading: 0, pitch: 0, zoom: zoom.current };
    map.current?.animateCamera(camera, { duration: animate ? 250 : 0 });
  }, [animate, bus.heading, bus.latitude, bus.longitude, headingUp]);

  const googleMapsKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY?.trim();

  const capturePoint = (event: MapPressEvent) => {
    if (!captureMode) return;
    const { latitude, longitude } = event.nativeEvent.coordinate;
    onMapTap({ latitude, longitude, accuracyMeters: null });
  };
  const changeZoom = (offset: number) => {
    zoom.current = Math.max(12, Math.min(21, zoom.current + offset));
    map.current?.animateCamera({ center: region, zoom: zoom.current }, { duration: animate ? 250 : 0 });
  };
  const fitTown = () => {
    map.current?.fitToCoordinates([
      { latitude: 6.6763, longitude: -0.7446 },
      ...stops.map(({ latitude, longitude }) => ({ latitude, longitude })),
    ], {
      edgePadding: { top: 55, right: 35, bottom: 85, left: 35 },
      animated: animate,
    });
  };
  const goToCampus = () => {
    zoom.current = 16;
    map.current?.animateToRegion({
      latitude: 6.6763,
      longitude: -0.7446,
      latitudeDelta: 0.006,
      longitudeDelta: 0.006,
    }, animate ? 350 : 0);
  };

  return (
    <View style={[styles.mapFrame, { borderColor: colors.border }]}>
      <MapView
        ref={map}
        style={StyleSheet.absoluteFill}
        initialRegion={region}
        region={region}
        minZoomLevel={12}
        onRegionChangeComplete={(nextRegion) => {
          zoom.current = Math.max(12, Math.min(21, Math.round(Math.log2(360 / Math.max(nextRegion.latitudeDelta, 0.00001)))));
          onRegionChange(nextRegion);
        }}
        onPress={capturePoint}
        provider={googleMapsKey ? PROVIDER_GOOGLE : PROVIDER_DEFAULT}
        mapType={dataSaver || mapType === 'street' ? 'standard' : mapType}
        customMapStyle={isDark ? darkMapStyle : []}
        showsCompass
        showsUserLocation
        showsMyLocationButton={false}
        accessibilityLabel="Map showing the Abetifi shuttle route and stops"
      >
        {route.polyline.length > 1 ? (
          <>
            <Polyline coordinates={route.polyline} strokeColor="#9AA59F" strokeWidth={5} />
            <Polyline
              coordinates={route.polyline.filter((_, index) => {
                const currentIndex = stops.findIndex((stop) => stop.id === bus.currentStopId);
                return index >= currentIndex && index < route.polyline.length;
              })}
              strokeColor={route.color}
              strokeWidth={5}
            />
          </>
        ) : null}
        {stops.map((stop, index) => (
          <Marker
            key={stop.id}
            coordinate={{ latitude: stop.latitude, longitude: stop.longitude }}
            title={stop.name}
            description={`${bus.stops.find((item) => item.stopId === stop.id)?.etaMinutes ?? '—'} min ETA · ${stop.waitingCount ?? 0} waiting · ${stop.coordinateStatus}`}
            draggable={captureMode && stop.id === selectedStopId}
            onDragEnd={(event) => {
              const { latitude, longitude } = event.nativeEvent.coordinate;
              onMapTap({ latitude, longitude, accuracyMeters: null });
            }}
          >
            <View style={[styles.stopMarker, { backgroundColor: colors.surface, borderColor: route.color }]}>
              <Text style={[styles.markerNumber, { color: route.color }]}>{index + 1}</Text>
            </View>
          </Marker>
        ))}
        {selectedActiveBus?.driverShiftActive && (selectedActiveBus.recentPath?.length ?? 0) > 1 ? (
          <Polyline coordinates={selectedActiveBus.recentPath ?? []} strokeColor="#0D6EFD" strokeWidth={6} zIndex={1} />
        ) : null}
        {activeBuses.map((item) => {
          const stale = isSignalStale(item.updatedAt, staleNow);
          const source = stale ? 'Signal lost - last seen recently'
            : item.telemetryMode === 'LIVE_DRIVER_GPS' ? 'Live GPS'
              : item.telemetryMode === 'HARDWARE_TRACKER' ? 'Hardware GPS'
                : item.telemetryMode === 'SIMULATED_DEMO' && FEATURES.DEMO_MODE ? 'Demo simulation' : 'Scheduled';
          return (
            <AnimatedBusMarker
              key={item.busId}
              item={item}
              source={source}
              color={colors.primary}
              opacity={stale ? 0.45 : 1}
            />
          );
        })}
        {userLocation ? (
          <>
            <Circle
              center={{ latitude: userLocation.latitude, longitude: userLocation.longitude }}
              radius={Math.max(5, userLocation.accuracyMeters ?? 20)}
              fillColor="#1677FF22"
              strokeColor="#1677FF99"
              strokeWidth={2}
            />
            <Marker coordinate={{ latitude: userLocation.latitude, longitude: userLocation.longitude }} title="My location" description={userLocation.accuracyMeters === null ? 'Accuracy unavailable' : `±${Math.round(userLocation.accuracyMeters)}m`}>
              <View style={styles.userMarker} />
            </Marker>
          </>
        ) : null}
        {previewCoordinate ? (
          <Marker coordinate={{ latitude: previewCoordinate.latitude, longitude: previewCoordinate.longitude }} title="Capture point" description={`${previewCoordinate.latitude.toFixed(6)}, ${previewCoordinate.longitude.toFixed(6)}`}>
            <View style={[styles.captureMarker, { backgroundColor: colors.primary }]}><Text style={styles.captureMarkerText}>+</Text></View>
          </Marker>
        ) : null}
      </MapView>
      <View style={[styles.mapFloating, { backgroundColor: colors.surface }]}>
        <MapPin size={15} color={colors.primary} />
        <Text style={[styles.mapFloatingText, { color: colors.text }]}>{route.name}</Text>
      </View>
      <View style={[styles.busInfo, { backgroundColor: colors.surface }]}>
        <Text numberOfLines={2} style={[styles.busInfoText, { color: colors.text }]}>
          {selectedActiveBus?.telemetryMode === 'LIVE_DRIVER_GPS' && !isSignalStale(selectedActiveBus.updatedAt, staleNow)
            ? `LIVE GPS · Updated ${Math.max(0, Math.floor((staleNow - Date.parse(selectedActiveBus.updatedAt)) / 1000))}s ago · ${Math.round(selectedActiveBus.speedKph)} km/h · ±${Math.round(selectedActiveBus.accuracyMeters ?? 0)}m`
            : selectedActiveBus?.telemetryMode === 'LIVE_DRIVER_GPS'
              ? `GPS SIGNAL STALE · Updated ${Math.max(0, Math.floor((staleNow - Date.parse(selectedActiveBus.updatedAt)) / 1000))}s ago`
            : selectedActiveBus?.driverShiftActive
              ? 'Real GPS Mode · waiting for driver fix'
              : `Scheduled · next shuttle at ${formatServiceClock(bus.serviceHours.start)}`}
        </Text>
      </View>
      {captureMode ? <Text style={[styles.captureHint, { backgroundColor: colors.surface, color: colors.primary }]}>Tap map or drag selected stop pin</Text> : null}
      <View style={styles.controls}>
        {dataSaver ? <Text style={[styles.dataSaverLabel, { color: colors.text, backgroundColor: colors.surface }]}>Data Saver · Street</Text> : (
          <>
            <MapButton label="Street map" active={mapType === 'street'} onPress={() => setMapType('street')} colors={colors}>Street</MapButton>
            <MapButton label="Satellite imagery" active={mapType === 'satellite'} onPress={() => setMapType('satellite')} colors={colors}>Satellite</MapButton>
            <MapButton label="Hybrid satellite labels" active={mapType === 'hybrid'} onPress={() => setMapType('hybrid')} colors={colors}>Hybrid</MapButton>
          </>
        )}
        <MapButton label="Zoom in" onPress={() => changeZoom(1)} colors={colors}>+</MapButton>
        <MapButton label="Zoom out" onPress={() => changeZoom(-1)} colors={colors}>−</MapButton>
        <MapButton label="Town overview" onPress={fitTown} colors={colors}>Town</MapButton>
        <MapButton label="Center on campus" onPress={goToCampus} colors={colors}>Campus</MapButton>
        <MapButton
          label={followingBus ? 'Stop following bus' : 'Follow bus'}
          active={followingBus}
          onPress={() => {
            setFollowingBus((current) => !current);
            if (!followingBus) map.current?.animateToRegion(region, animate ? 250 : 0);
          }}
          colors={colors}
        >{followingBus ? 'Following' : 'Follow'}</MapButton>
        <MapButton
          label={headingUp ? 'Return to north up' : 'Heading up'}
          active={headingUp}
          onPress={() => setHeadingUp((current) => !current)}
          colors={colors}
        >{headingUp ? 'North Up' : 'Heading Up'}</MapButton>
        <Pressable onPress={onCenterOnMe} style={[styles.mapType, { backgroundColor: colors.surface }]} accessibilityRole="button" accessibilityLabel="Center on my location">
          <LocateFixed size={15} color={colors.primary} />
          <Text style={{ color: colors.text, fontSize: 9, fontWeight: '800' }}>My Location</Text>
        </Pressable>
      </View>
    </View>
  );
}

function AnimatedBusMarker({
  item,
  source,
  color,
  opacity,
}: {
  item: ShuttleMapProps['bus'];
  source: string;
  color: string;
  opacity: number;
}) {
  const [coordinate] = useState(() => new AnimatedRegion({ latitude: item.latitude, longitude: item.longitude }));
  const [rotation] = useState(() => new Animated.Value(item.heading ?? 0));
  const previousHeading = useRef(item.heading ?? 0);

  useEffect(() => {
    coordinate.timing({
      toValue: 0,
      latitude: item.latitude,
      longitude: item.longitude,
      latitudeDelta: 0,
      longitudeDelta: 0,
      duration: 900,
      useNativeDriver: false,
    }).start();
  }, [coordinate, item.latitude, item.longitude]);

  useEffect(() => {
    if (item.heading === null) return;
    const nextHeading = smoothHeading(previousHeading.current, item.heading);
    previousHeading.current = nextHeading;
    Animated.timing(rotation, { toValue: nextHeading, duration: 600, useNativeDriver: false }).start();
  }, [item.heading, rotation]);

  return (
    <AnimatedMarker
      coordinate={coordinate}
      title={item.busId}
      description={`${source} · ${item.seatsOccupied}/${item.totalSeats} occupied · ${item.etaMinutes} min ETA`}
      zIndex={1000}
      anchor={{ x: 0.5, y: 0.5 }}
      rotation={rotation}
      flat
      opacity={opacity}
    >
      <BusMarkerIcon color={color} />
    </AnimatedMarker>
  );
}

function BusMarkerIcon({ color }: { color: string }) {
  return (
    <Svg width={44} height={44} viewBox="0 0 44 44">
      <Rect x={11} y={4} width={22} height={36} rx={8} fill={color} stroke="#FFFFFF" strokeWidth={3} />
      <Rect x={14} y={7} width={16} height={8} rx={3} fill="#D9F4E7" />
      <Rect x={14} y={31} width={4} height={3} rx={1} fill="#E64B55" />
      <Rect x={26} y={31} width={4} height={3} rx={1} fill="#E64B55" />
      <Path d="M22 2 L27 9 L17 9 Z" fill="#FFF5A8" />
    </Svg>
  );
}

function MapButton({
  children,
  label,
  onPress,
  colors,
  active = false,
}: {
  children: string;
  label: string;
  onPress: () => void;
  colors: ShuttleMapProps['colors'];
  active?: boolean;
}) {
  return (
    <Pressable onPress={onPress} style={[styles.mapType, { backgroundColor: active ? colors.primary : colors.surface }]} accessibilityRole="button" accessibilityLabel={label}>
      <Text style={{ color: active ? colors.onPrimary : colors.text, fontSize: 12, fontWeight: '800' }}>{children}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  mapFrame: { height: 420, borderRadius: 25, borderWidth: 1, overflow: 'hidden', position: 'relative' },
  controls: { position: 'absolute', left: 8, right: 8, bottom: 8, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 5 },
  mapType: { minHeight: 44, borderRadius: 10, paddingHorizontal: 9, flexDirection: 'row', gap: 5, justifyContent: 'center', alignItems: 'center', elevation: 3 },
  dataSaverLabel: { minHeight: 44, borderRadius: 10, paddingHorizontal: 9, justifyContent: 'center', fontSize: 12, fontWeight: '800', elevation: 3 },
  mapFloating: { position: 'absolute', top: 14, left: 14, right: 14, borderRadius: 15, paddingHorizontal: 12, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 8 },
  mapFloatingText: { flex: 1, fontWeight: '800', fontSize: 12 },
  busInfo: { position: 'absolute', top: 64, left: 14, maxWidth: '90%', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7, elevation: 3 },
  busInfoText: { fontSize: 10, fontWeight: '800' },
  captureHint: { position: 'absolute', top: 100, left: 12, borderRadius: 9, paddingHorizontal: 9, paddingVertical: 6, overflow: 'hidden', fontSize: 9, fontWeight: '800' },
  stopMarker: { width: 29, height: 29, borderRadius: 15, borderWidth: 3, alignItems: 'center', justifyContent: 'center', elevation: 3 },
  markerNumber: { fontSize: 11, fontWeight: '900' },
  busMarker: { width: 38, height: 38, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#FFFFFF', elevation: 6 },
  userMarker: { width: 16, height: 16, borderRadius: 9, backgroundColor: '#1677FF', borderColor: '#FFFFFF', borderWidth: 3, elevation: 5 },
  captureMarker: { width: 29, height: 29, borderRadius: 15, borderWidth: 3, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', elevation: 5 },
  captureMarkerText: { color: '#FFFFFF', fontSize: 21, lineHeight: 24, fontWeight: '900' },
});

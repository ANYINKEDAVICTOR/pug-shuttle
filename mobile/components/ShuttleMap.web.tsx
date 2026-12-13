import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { ShuttleMapProps } from './ShuttleMap.types';
import { FEATURES, isSignalStale } from '../src/config';
import { bearing, smoothHeading, webMarkerRotation } from '../src/geo';
import { useSettings } from '../src/settings';

type MapType = 'street' | 'satellite' | 'hybrid';

const CAMPUS_CENTER: L.LatLngExpression = [6.6763, -0.7446];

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
  const element = useRef<HTMLDivElement | null>(null);
  const map = useRef<L.Map | null>(null);
  const layers = useRef<L.LayerGroup | null>(null);
  const tileLayers = useRef<L.Layer[]>([]);
  const [mapType, setMapType] = useState<MapType>('street');
  const [followingBus, setFollowingBus] = useState(false);
  const [headingUp, setHeadingUp] = useState(false);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const { dataSaver: dataSaverEnabled, reduceMotion } = useSettings();
  const dataSaver = FEATURES.DATA_SAVER && dataSaverEnabled;
  const effectiveMapType: MapType = dataSaver ? 'street' : mapType;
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
  const selectedBusFresh = selectedActiveBus && !isSignalStale(selectedActiveBus.updatedAt, clockNow);
  const lastPositions = useRef<Record<string, { latitude: number; longitude: number }[]>>({});
  const lastHeadings = useRef<Record<string, number>>({});

  useEffect(() => {
    const timer = setInterval(() => setClockNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!element.current) return;
    const instance = L.map(element.current, { zoomControl: false, minZoom: 12, maxZoom: 21 }).setView(CAMPUS_CENTER, 16);
    map.current = instance;
    layers.current = L.layerGroup().addTo(instance);
    instance.on('dragstart', () => setFollowingBus(false));
    instance.on('moveend', () => {
      const center = instance.getCenter();
      const bounds = instance.getBounds();
      onRegionChange({
        latitude: center.lat,
        longitude: center.lng,
        latitudeDelta: Math.abs(bounds.getNorth() - bounds.getSouth()),
        longitudeDelta: Math.abs(bounds.getEast() - bounds.getWest()),
      });
    });
    return () => {
      instance.remove();
      map.current = null;
      layers.current = null;
      tileLayers.current = [];
    };
  }, [onRegionChange]);

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    tileLayers.current.forEach((layer) => layer.remove());
    tileLayers.current = [];
    const attribution = '&copy; OpenStreetMap contributors · Tiles &copy; Esri';
    const layersToAdd: L.Layer[] = effectiveMapType === 'street'
      ? [L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxNativeZoom: 19,
        maxZoom: 21,
        attribution: '&copy; OpenStreetMap contributors',
      })]
      : [
        L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
          maxNativeZoom: 17,
          maxZoom: 21,
          attribution,
        }),
        ...(effectiveMapType === 'hybrid' ? [
          L.tileLayer('https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', {
            maxNativeZoom: 17,
            maxZoom: 21,
            opacity: 0.9,
            attribution: 'Esri transportation labels',
          }),
          L.tileLayer('https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', {
            maxNativeZoom: 17,
            maxZoom: 21,
            opacity: 0.95,
            attribution: 'Esri place labels',
          }),
        ] : []),
      ];
    tileLayers.current = layersToAdd;
    layersToAdd.forEach((layer) => layer.addTo(instance));
    instance.setMaxZoom(21);
  }, [effectiveMapType, isDark]);

  useEffect(() => {
    const instance = map.current;
    if (!instance || followingBus) return;
    const zoom = Math.max(12, Math.min(21, Math.round(Math.log2(360 / Math.max(region.latitudeDelta, 0.00001)))));
    const center = instance.getCenter();
    if (Math.abs(center.lat - region.latitude) > 0.00001
      || Math.abs(center.lng - region.longitude) > 0.00001
      || Math.abs(instance.getZoom() - zoom) > 1) {
      instance.setView([region.latitude, region.longitude], zoom, { animate: !dataSaver && !reduceMotion });
    }
  }, [dataSaver, followingBus, reduceMotion, region.latitude, region.longitude, region.latitudeDelta]);

  useEffect(() => {
    const instance = map.current;
    if (followingBus && instance) {
      instance.setView([bus.latitude, bus.longitude], Math.max(15, instance.getZoom()), { animate: !dataSaver && !reduceMotion });
    }
  }, [bus.latitude, bus.longitude, dataSaver, followingBus, reduceMotion]);

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    const handleClick = (event: L.LeafletMouseEvent) => {
      if (captureMode) onMapTap({ latitude: event.latlng.lat, longitude: event.latlng.lng, accuracyMeters: null });
    };
    instance.on('click', handleClick);
    return () => { instance.off('click', handleClick); };
  }, [captureMode, onMapTap]);

  useEffect(() => {
    const group = layers.current;
    if (!group) return;
    group.clearLayers();
    if (route.polyline.length > 1) {
      const completedIndex = Math.max(0, stops.findIndex((stop) => stop.id === bus.currentStopId));
      L.polyline(route.polyline.map((point) => [point.latitude, point.longitude]), {
        color: '#9AA59F', weight: 5, opacity: 0.65,
      }).addTo(group);
      L.polyline(route.polyline.slice(completedIndex).map((point) => [point.latitude, point.longitude]), {
        color: route.color, weight: 5, opacity: 0.95,
      }).addTo(group);
    }
    stops.forEach((stop, index) => {
      const eta = bus.stops.find((item) => item.stopId === stop.id)?.etaMinutes;
      const nearbyBus = activeBuses.find((item) => Math.abs(item.latitude - stop.latitude) < 0.00035
        && Math.abs(item.longitude - stop.longitude) < 0.00035);
      let badgePosition = 'top:-8px;right:-10px;';
      if (nearbyBus) {
        const latitudeDelta = stop.latitude - nearbyBus.latitude;
        const longitudeDelta = stop.longitude - nearbyBus.longitude;
        badgePosition = Math.abs(latitudeDelta) > Math.abs(longitudeDelta)
          ? latitudeDelta > 0 ? 'bottom:-8px;right:-10px;' : 'top:-8px;right:-10px;'
          : longitudeDelta > 0 ? 'top:-8px;left:-10px;' : 'top:-8px;right:-10px;';
      }
      const icon = L.divIcon({
        className: 'pug-stop-marker',
        html: `<span class="pug-stop-number">${index + 1}</span><span class="pug-stop-waiting" style="${badgePosition}">${stop.waitingCount ?? 0}</span>`,
        iconSize: [34, 34],
        iconAnchor: [17, 17],
      });
      const marker = L.marker([stop.latitude, stop.longitude], {
        icon,
        draggable: captureMode && stop.id === selectedStopId,
      }).addTo(group);
      if (captureMode && stop.id === selectedStopId) {
        marker.on('dragend', () => {
          const coordinate = marker.getLatLng();
          onMapTap({ latitude: coordinate.lat, longitude: coordinate.lng, accuracyMeters: null });
        });
      }
      const popup = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = stop.name;
      const info = document.createElement('div');
      info.textContent = `${eta === null || eta === undefined ? 'ETA unavailable' : `${eta} min ETA`} · ${stop.waitingCount ?? 0} waiting · ${stop.coordinateStatus}`;
      popup.append(title, info);
      marker.bindPopup(popup);
    });
    activeBuses.forEach((item) => {
      const previousTrail = lastPositions.current[item.busId] ?? [];
      const previous = previousTrail[previousTrail.length - 1];
      if (!previous || Math.abs(previous.latitude - item.latitude) + Math.abs(previous.longitude - item.longitude) > 0.00001) {
        lastPositions.current[item.busId] = [...previousTrail, { latitude: item.latitude, longitude: item.longitude }].slice(-30);
      }
      let heading = item.heading;
      if (item.speedKph >= 3) {
        if (item.heading === null && previous) heading = bearing(previous.latitude, previous.longitude, item.latitude, item.longitude);
        heading = heading === null ? (lastHeadings.current[item.busId] ?? 0) : smoothHeading(lastHeadings.current[item.busId] ?? null, heading);
        lastHeadings.current[item.busId] = heading;
      } else {
        heading = lastHeadings.current[item.busId] ?? item.heading ?? 0;
      }
      const stale = isSignalStale(item.updatedAt);
      const updatedSecondsAgo = Math.max(0, Math.floor((Date.now() - Date.parse(item.updatedAt)) / 1000));
      const status = stale ? 'Signal lost - last seen recently'
        : item.telemetryMode === 'LIVE_DRIVER_GPS' ? `LIVE GPS · Updated ${updatedSecondsAgo}s ago · ${Math.round(item.speedKph)} km/h · ±${Math.round(item.accuracyMeters ?? 0)}m`
          : item.telemetryMode === 'HARDWARE_TRACKER' ? 'HARDWARE GPS'
            : item.telemetryMode === 'NO_FIX' ? 'GPS IDLE' : FEATURES.DEMO_MODE ? 'DEMO SIM' : 'SCHEDULED';
      const svg = `<svg width="44" height="44" viewBox="0 0 44 44"><rect x="11" y="4" width="22" height="36" rx="8" fill="${route.color}" stroke="#fff" stroke-width="3"/><rect x="14" y="7" width="16" height="8" rx="3" fill="#d9f4e7"/><rect x="14" y="31" width="4" height="3" rx="1" fill="#e64b55"/><rect x="26" y="31" width="4" height="3" rx="1" fill="#e64b55"/><path d="M22 2 L27 9 L17 9 Z" fill="#fff5a8"/></svg>`;
      const markerHeading = webMarkerRotation(heading, headingUp && item.busId === bus.busId);
      const busMarker = L.divIcon({
        className: 'pug-bus-marker',
        html: `<span class="pug-bus-heading" style="transform:rotate(${markerHeading}deg)">${svg}</span>`,
        iconSize: [44, 44], iconAnchor: [22, 22],
      });
      const busPopup = document.createElement('div');
      const busTitle = document.createElement('strong');
      busTitle.textContent = item.busId;
      const busDetails = document.createElement('div');
      busDetails.textContent = `${status} · ${item.seatsOccupied}/${item.totalSeats} occupied · ${item.etaMinutes} min ETA`;
      busPopup.append(busTitle, busDetails);
      L.marker([item.latitude, item.longitude], { icon: busMarker, zIndexOffset: 1000, opacity: stale ? 0.45 : 1 })
        .bindPopup(busPopup).addTo(group);
      const trail = item.driverShiftActive
        ? item.recentPath ?? []
        : lastPositions.current[item.busId] ?? [];
      if (trail.length > 1) {
        L.polyline(trail.map((point) => [point.latitude, point.longitude]), {
          color: item.driverShiftActive ? '#0D6EFD' : route.color,
          weight: item.driverShiftActive ? 6 : 4,
          opacity: item.driverShiftActive ? 0.9 : 0.28,
        }).addTo(group);
      }
    });
    if (userLocation) {
      L.circle([userLocation.latitude, userLocation.longitude], {
        radius: Math.max(5, userLocation.accuracyMeters ?? 20),
        color: '#1477E8',
        fillColor: '#2788FF',
        fillOpacity: 0.12,
        weight: 2,
      }).addTo(group);
      L.circleMarker([userLocation.latitude, userLocation.longitude], {
        radius: 7,
        color: '#FFFFFF',
        weight: 3,
        fillColor: '#1677FF',
        fillOpacity: 1,
        className: 'pug-user-location',
      }).bindPopup(`My location · ${userLocation.accuracyMeters === null ? 'accuracy unavailable' : `±${Math.round(userLocation.accuracyMeters)}m`}`).addTo(group);
    }
    if (previewCoordinate) {
      L.marker([previewCoordinate.latitude, previewCoordinate.longitude], {
        icon: L.divIcon({
          className: 'pug-capture-marker',
          html: '<span>+</span>',
          iconSize: [30, 30],
          iconAnchor: [15, 15],
        }),
        zIndexOffset: 1500,
      }).bindPopup(`Capture point · ${previewCoordinate.latitude.toFixed(6)}, ${previewCoordinate.longitude.toFixed(6)}`).addTo(group);
    }
  }, [activeBuses, bus, captureMode, headingUp, onMapTap, previewCoordinate, route, selectedStopId, stops, userLocation]);

  const zoomBy = (amount: number) => {
    const instance = map.current;
    if (instance) instance.setZoom(Math.max(12, Math.min(21, instance.getZoom() + amount)), { animate: !dataSaver && !reduceMotion });
  };
  const fitTown = () => {
    const instance = map.current;
    if (!instance) return;
    const points = [CAMPUS_CENTER, ...stops.map((stop) => [stop.latitude, stop.longitude] as L.LatLngExpression)];
    instance.fitBounds(L.latLngBounds(points).pad(0.18), { maxZoom: 14, animate: !dataSaver && !reduceMotion });
  };
  const goToCampus = () => map.current?.setView(CAMPUS_CENTER, 16, { animate: !dataSaver && !reduceMotion });

  return (
    <View style={styles.mapSection}>
    <View style={[styles.frame, { borderColor: colors.border }]}>
      <div ref={element} className="pug-leaflet-map" role="application" aria-label="Interactive Abetifi shuttle map" />
      <View style={[styles.header, { backgroundColor: colors.surface }]}>
        <Text style={[styles.routeName, { color: colors.text }]}>{route.name}</Text>
        <Text style={[styles.source, { color: selectedBusFresh ? colors.green : colors.orange }]}>
          {!selectedActiveBus ? 'SCHEDULED'
            : selectedActiveBus.telemetryMode === 'LIVE_DRIVER_GPS'
              ? selectedBusFresh
                ? `LIVE GPS · ${Math.max(0, Math.floor((clockNow - Date.parse(selectedActiveBus.updatedAt)) / 1000))}s · ${Math.round(selectedActiveBus.speedKph)} km/h · ±${Math.round(selectedActiveBus.accuracyMeters ?? 0)}m`
                : `GPS SIGNAL STALE · ${Math.max(0, Math.floor((clockNow - Date.parse(selectedActiveBus.updatedAt)) / 1000))}s`
              : selectedActiveBus.telemetryMode === 'HARDWARE_TRACKER' ? 'HARDWARE GPS' : selectedActiveBus.telemetryMode === 'NO_FIX' ? 'GPS IDLE' : FEATURES.DEMO_MODE ? 'DEMO SIM' : 'SCHEDULED'}
        </Text>
      </View>
      <View style={[styles.orientationBadge, { backgroundColor: colors.surface }]}>
        <Text style={[styles.orientationText, { color: colors.text }]}>
          {headingUp ? 'North-up map · bus rotated' : 'North-up map'}
        </Text>
      </View>
      <View style={[styles.mapTypes, { backgroundColor: colors.surface }]}>
        {dataSaver ? <Text style={{ color: colors.text, fontSize: 9, fontWeight: '800', paddingHorizontal: 7, paddingVertical: 6 }}>Data Saver · Street</Text> : (
          <>
            <MapButton label="Street map" onPress={() => setMapType('street')} colors={colors} active={mapType === 'street'}>Street</MapButton>
            <MapButton label="Satellite imagery" onPress={() => setMapType('satellite')} colors={colors} active={mapType === 'satellite'}>Satellite</MapButton>
            <MapButton label="Satellite with road labels" onPress={() => setMapType('hybrid')} colors={colors} active={mapType === 'hybrid'}>Hybrid</MapButton>
          </>
        )}
      </View>
      <View style={styles.rightControls}>
        <MapButton label="Zoom in" onPress={() => zoomBy(1)} colors={colors}>+</MapButton>
        <MapButton label="Zoom out" onPress={() => zoomBy(-1)} colors={colors}>−</MapButton>
        <MapButton label={followingBus ? 'Stop following bus' : 'Follow bus'} onPress={() => {
          setFollowingBus((current) => !current);
          if (!followingBus) map.current?.setView([bus.latitude, bus.longitude], Math.max(15, map.current.getZoom()), { animate: !dataSaver && !reduceMotion });
        }} colors={colors} active={followingBus}>Follow</MapButton>
        <MapButton label={headingUp ? 'Stop rotating bus icon' : 'Rotate bus icon to heading'} onPress={() => {
          setHeadingUp((current) => !current);
        }} colors={colors} active={headingUp}>{headingUp ? 'Stop rotate' : 'Rotate bus'}</MapButton>
        <MapButton label="Center on my location" onPress={onCenterOnMe} colors={colors}>◎</MapButton>
      </View>
      {captureMode ? <Text style={[styles.captureHint, { backgroundColor: colors.surface, color: colors.primary }]}>Tap the map or drag the selected stop pin</Text> : null}
      <style>{`
        .pug-leaflet-map { position: absolute; inset: -1px; z-index: 0; }
        ${isDark ? `.pug-leaflet-map .leaflet-tile-pane { filter: ${effectiveMapType === 'street' ? 'invert(1) hue-rotate(180deg) brightness(.82) saturate(.75)' : 'brightness(.72) contrast(1.08)'}; }` : ''}
        ${isDark ? '.pug-leaflet-map .leaflet-control-attribution { background: #18251fcc; color: #eef4f0; } .pug-leaflet-map .leaflet-control-attribution a { color: #90d9b4; }' : ''}
        .pug-stop-marker { background: #fff; border: 3px solid ${route.color}; border-radius: 50%; color: ${route.color}; font: 800 12px system-ui; text-align: center; line-height: 28px; box-shadow: 0 2px 6px #17231d55; }
        .pug-stop-waiting { position: absolute; min-width: 17px; height: 17px; border-radius: 10px; background: #f59e0b; color: #fff; font: 800 10px system-ui; line-height: 17px; }
        .pug-bus-marker { background: transparent; border: 0; border-radius: 50%; filter: drop-shadow(0 3px 6px #1117); }
        .pug-bus-heading { display: inline-block; ${dataSaver || reduceMotion ? 'transition: none;' : 'transition: transform 250ms ease;'} }
        .pug-capture-marker { background: #ffffff; border: 3px solid ${colors.primary}; border-radius: 50%; color: ${colors.primary}; text-align: center; font: 900 22px system-ui; line-height: 24px; box-shadow: 0 2px 8px #17231d66; }
        .pug-user-location { filter: drop-shadow(0 0 5px #1477e866); }
        .leaflet-popup-content { font: 12px system-ui; line-height: 1.6; }
      `}</style>
    </View>
    <View style={styles.jumpControls}>
      <MapButton label="Town overview" onPress={fitTown} colors={colors}>Town</MapButton>
      <MapButton label="Center on campus" onPress={goToCampus} colors={colors}>Campus</MapButton>
    </View>
    </View>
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
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={[styles.button, { backgroundColor: active ? colors.primary : colors.surface }]}>
      <Text style={[styles.buttonText, { color: active ? colors.onPrimary : colors.text }]}>{children}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  mapSection: { gap: 6 },
  frame: { height: 420, borderRadius: 25, borderWidth: 1, overflow: 'hidden', position: 'relative' },
  header: { position: 'absolute', top: 12, left: 12, right: 12, zIndex: 500, borderRadius: 13, paddingHorizontal: 12, paddingVertical: 9, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  orientationBadge: { position: 'absolute', top: 51, left: 12, right: 100, zIndex: 500, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5 },
  orientationText: { fontSize: 10, fontWeight: '800', flexShrink: 1 },
  routeName: { fontSize: 12, fontWeight: '800' },
  source: { fontSize: 9, fontWeight: '900' },
  mapTypes: { position: 'absolute', top: 91, left: 10, zIndex: 500, borderRadius: 12, padding: 3, flexDirection: 'row', gap: 2 },
  rightControls: { position: 'absolute', top: 66, right: 9, zIndex: 500, alignItems: 'center', gap: 5 },
  jumpControls: { flexDirection: 'row', gap: 5 },
  captureHint: { position: 'absolute', top: 94, left: 12, zIndex: 500, borderRadius: 9, paddingHorizontal: 9, paddingVertical: 6, fontSize: 10, fontWeight: '800' },
  button: { minHeight: 44, minWidth: 44, borderRadius: 10, paddingHorizontal: 8, justifyContent: 'center', alignItems: 'center', shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 4, elevation: 3 },
  buttonText: { fontSize: 12, fontWeight: '800' },
});

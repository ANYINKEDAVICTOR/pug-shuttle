import type { BusTelemetry, Stop, TransitRoute } from '../src/types';

export interface MapRegion {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
}

export interface MapLocation {
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
}

export interface ShuttleMapColors {
  surface: string;
  surfaceAlt: string;
  text: string;
  muted: string;
  primary: string;
  onPrimary: string;
  border: string;
  green: string;
  orange: string;
}

export interface ShuttleMapProps {
  route: TransitRoute;
  bus: BusTelemetry;
  buses?: BusTelemetry[];
  stops: Stop[];
  region: MapRegion;
  onRegionChange: (region: MapRegion) => void;
  onCenterOnMe: () => void;
  colors: ShuttleMapColors;
  captureMode: boolean;
  selectedStopId: string | null;
  previewCoordinate: MapLocation | null;
  userLocation: MapLocation | null;
  onMapTap: (coordinate: MapLocation) => void;
}

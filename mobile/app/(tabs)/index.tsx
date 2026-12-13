import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useKeepAwake } from 'expo-keep-awake';
import {
  ArrowRight,
  Bell,
  BusFront,
  CalendarDays,
  Clock3,
  Download,
  MapPin,
  Send,
  ShieldCheck,
  UsersRound,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, ImageBackground, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import QRCode from 'react-native-qrcode-svg';
import { api, apiBaseUrl } from '../../src/api';
import { getRemotePushStatus } from '../../src/notificationService';
import {
  getCurrentLocation,
  requestLocationPermission,
  startDriverLocationTracking,
  stopDriverLocationTracking,
} from '../../src/locationService';
import { demoRoutes, demoStops, demoTelemetry, demoServiceHours } from '../../src/mockData';
import { useSettings } from '../../src/settings';
import { useTransit } from '../../src/useTransit';
import { Card, IconButton, Label, LastUpdated, Muted, Page, PillButton, ScreenTitle, SectionTitle, StatusPill } from '../../components/ui';
import type { AdminAccount, AdminAnalytics, AdminSupportTicket, DriverLocationInput, DriverShift, LoadStatus, PickupRequest } from '../../src/types';
import { ACTIVE_DRIVER_SHIFT_KEY, selectedBoardingStopKey } from '../../src/storageKeys';
import type { DriverTrackingHandle, DriverTrackingMode } from '../../src/locationService';
import WalkToStopCard from '../../components/WalkToStopCard';
import ShareRideButton from '../../components/ShareRideButton';
import { FEATURES, isSignalStale } from '../../src/config';
import { formatNameTitleCase } from '../../src/transitSelectors';
import { formatAccraDateTime, formatCountdown, formatServiceClock, getLastShuttleState, getNextShuttleCountdown, getGhanaClockMinutes, isWithinServiceHours } from '../../src/serviceTime';
import { getFavoriteShortcuts, setFavoriteShortcuts, type FavoriteShortcuts } from '../../src/favorites';
import { getMockAlerts, type ServiceAlert } from '../../src/alertsService';
import TripPlannerCard from '../../components/TripPlannerCard';
import SafetyButton from '../../components/SafetyButton';
import { crowdingCooldownRemaining, formatReportAge } from '../../src/crowding';
import { canUseAdminAnalytics, canUseDriverControls } from '../../src/roleGuard';
import { loadAdminAnalytics, adminAnalyticsToCsv } from '../../src/adminAnalytics';
import { shareCsv } from '../../src/exportCsv';
import { checkInWithPickupCode } from '../../src/driverCheckin';

function initialShift(driverId: string): DriverShift {
  return {
    driverId,
    active: false,
    startedAt: null,
    endedAt: null,
    latitude: null,
    longitude: null,
    speedKph: 0,
    gpsBatteryPercent: null,
    networkType: 'none',
    seatsOccupied: 0,
    direction: 'hostel_to_campus',
    tripState: 'idle',
    serviceStatus: 'available',
    heading: null,
    accuracyMeters: null,
    lastFixAt: null,
    routeCompletedAt: null,
    telemetryMode: 'NO_FIX',
    recentPath: [],
    tripDistanceKm: 0,
  };
}

function DriverTripKeepAwake() {
  useKeepAwake('pug-shuttle-driver-trip');
  return null;
}

function getTimeGreeting(date: Date): string {
  const hour = Math.floor(getGhanaClockMinutes(date) / 60);
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

export default function HomeScreen() {
  const router = useRouter();
  const { colors, user, setOfflineMode, dataSaver } = useSettings();
  const { buses, stops, routes, graph, refresh, lastUpdatedAt } = useTransit();
  const [greeting, setGreeting] = useState(() => getTimeGreeting(new Date()));
  const [refreshing, setRefreshing] = useState(false);
  const [favoriteShortcuts, setFavoriteShortcutsState] = useState<FavoriteShortcuts>({ homeStopId: null, classStopId: null });
  const [editingShortcut, setEditingShortcut] = useState<'homeStopId' | 'classStopId' | null>(null);
  const [serviceAlerts, setServiceAlerts] = useState<ServiceAlert[]>([]);
  const [shift, setShift] = useState<DriverShift>(() => initialShift(user.id));
  const [pickup, setPickup] = useState<PickupRequest | null>(null);
  const [boardingPass, setBoardingPass] = useState<PickupRequest | null>(null);
  const [boardingBusy, setBoardingBusy] = useState(false);
  const [crowdingBusy, setCrowdingBusy] = useState(false);
  const [crowdingMessage, setCrowdingMessage] = useState('');
  const [lastCrowdingReportAt, setLastCrowdingReportAt] = useState<string | null>(null);
  const [crowdingClock, setCrowdingClock] = useState(() => Date.now());
  const [driverPickups, setDriverPickups] = useState<PickupRequest[]>([]);
  const [pickupCode, setPickupCode] = useState('');
  const [checkinFeedback, setCheckinFeedback] = useState('');
  const [adminAnalytics, setAdminAnalytics] = useState<AdminAnalytics | null>(null);
  const [adminAnalyticsError, setAdminAnalyticsError] = useState('');
  const [registeredAccounts, setRegisteredAccounts] = useState<AdminAccount[]>([]);
  const [supportTickets, setSupportTickets] = useState<AdminSupportTicket[]>([]);
  const [removingAccountId, setRemovingAccountId] = useState('');
  const [confirmingAccountId, setConfirmingAccountId] = useState('');
  const [coordinateEdits, setCoordinateEdits] = useState<Record<string, { latitude: string; longitude: string }>>({});
  const [resetTickets, setResetTickets] = useState<{ id: string; userId: string; status: string; createdAt: string }[]>([]);
  const [resetPin, setResetPin] = useState('');
  const [busy, setBusy] = useState(false);
  const locationSubscription = useRef<DriverTrackingHandle | null>(null);
  const [trackingMode, setTrackingMode] = useState<DriverTrackingMode | 'idle'>('idle');
  const [pushStatus, setPushStatus] = useState('unregistered');
  const [alertTitle, setAlertTitle] = useState('Campus shuttle service alert');
  const [alertMessage, setAlertMessage] = useState('');
  const [sendingAlert, setSendingAlert] = useState(false);
  const route = routes.find((item) => item.id === user.assignedRouteId) ?? demoRoutes[0]!;
  const bus = buses.find((item) => item.busId === (user.assignedShuttleId ?? 'PUG 01')) ?? buses[0] ?? demoTelemetry;
  const nextStop = stops.find((item) => item.id === bus.nextStopId) ?? stops[1] ?? demoStops[1]!;
  const currentStop = stops.find((item) => item.id === bus.currentStopId) ?? stops[0] ?? demoStops[0]!;
  const nextStopEta = bus.stops.find((item) => item.stopId === bus.nextStopId)?.etaMinutes ?? bus.etaMinutes;
  const driverMode = canUseDriverControls(user.role);
  const adminMode = canUseAdminAnalytics(user.role);
  const riderMode = user.role === 'student' || user.role === 'staff';
  const serviceHours = bus.serviceHours ?? demoServiceHours;
  const serviceNow = new Date(crowdingClock);
  const serviceState = getLastShuttleState(serviceNow);
  const busRunning = isWithinServiceHours(serviceNow)
    && bus.status === 'active'
    && (bus.telemetryMode !== 'SIMULATED_DEMO' || FEATURES.DEMO_MODE);
  const demoSimulation = busRunning && FEATURES.DEMO_MODE && bus.telemetryMode === 'SIMULATED_DEMO';
  const liveUpdates = busRunning
    && (bus.telemetryMode === 'LIVE_DRIVER_GPS' || bus.telemetryMode === 'HARDWARE_TRACKER')
    && !isSignalStale(bus.updatedAt, crowdingClock);
  const nextShuttle = getNextShuttleCountdown(serviceNow);
  const totalWaiting = useMemo(() => stops.reduce((total, stop) => total + (stop.waitingCount ?? 0), 0), [stops]);
  const crowdingSecondsRemaining = crowdingCooldownRemaining(lastCrowdingReportAt, crowdingClock);

  useEffect(() => {
    const timer = setInterval(() => setCrowdingClock(Date.now()), dataSaver ? 10_000 : 1_000);
    return () => clearInterval(timer);
  }, [dataSaver]);

  useEffect(() => {
    let active = true;
    const key = `pug-shuttle.crowding-report.v1.${user.id}.${bus.busId}`;
    void AsyncStorage.getItem(key).then((value) => {
      if (active) setLastCrowdingReportAt(value);
    });
    return () => { active = false; };
  }, [bus.busId, user.id]);

  useEffect(() => {
    const timer = setInterval(() => setGreeting(getTimeGreeting(new Date())), 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    void getFavoriteShortcuts().then((shortcuts) => { if (active) setFavoriteShortcutsState(shortcuts); });
    void getMockAlerts().then((items) => { if (active) setServiceAlerts(items); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!driverMode) return;
    let active = true;
    void api.shift(user.id).then((value) => {
      if (active) setShift(value);
    }).catch(() => setOfflineMode(true));
    return () => { active = false; };
  }, [driverMode, setOfflineMode, user.id]);

  useEffect(() => {
    if (!driverMode) return;
    let active = true;
    const refreshStatus = () => {
      void getRemotePushStatus().then((status) => {
        if (active) setPushStatus(status);
      }).catch((error: unknown) => console.error('Unable to read driver push status:', error));
    };
    refreshStatus();
    const timer = setInterval(refreshStatus, dataSaver ? 30_000 : 5000);
    return () => { active = false; clearInterval(timer); };
  }, [dataSaver, driverMode]);

  useEffect(() => {
    if (!driverMode) return;
    let active = true;
    const refreshPickups = () => {
      void api.driverPickups().then((items) => {
        if (active) setDriverPickups(items);
      }).catch(() => {
        if (active) setOfflineMode(true);
      });
    };
    refreshPickups();
    const timer = setInterval(refreshPickups, dataSaver ? 30_000 : 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [dataSaver, driverMode, setOfflineMode]);

  useEffect(() => {
    if (!riderMode) return;
    let active = true;
    void api.myPickups().then((items) => {
      if (active) setPickup(items[0] ?? null);
    }).catch(() => {
      if (active) setOfflineMode(true);
    });
    return () => { active = false; };
  }, [riderMode, setOfflineMode, user.id]);

  useEffect(() => {
    if (!adminMode) return;
    let active = true;
    const refreshAdminData = () => {
      void api.resetTickets().then((items) => {
        if (active) setResetTickets(items.filter((item) => item.status === 'pending'));
      }).catch(() => {
        if (active) setOfflineMode(true);
      });
      void api.adminUsers().then((items) => {
        if (active) setRegisteredAccounts(items);
      }).catch(() => {
        if (active) setOfflineMode(true);
      });
      void api.adminSupportTickets().then((items) => {
        if (active) setSupportTickets(items);
      }).catch(() => {
        if (active) setOfflineMode(true);
      });
      if (FEATURES.ADMIN_ANALYTICS) {
        void loadAdminAnalytics().then((value) => {
          if (active) {
            setAdminAnalytics(value);
            setAdminAnalyticsError('');
          }
        }).catch((error: unknown) => {
          if (active) {
            setOfflineMode(true);
            setAdminAnalyticsError(error instanceof Error ? error.message : 'Analytics are unavailable.');
          }
          console.error('Unable to load admin analytics:', error);
        });
      }
    };
    refreshAdminData();
    const timer = setInterval(refreshAdminData, dataSaver ? 30_000 : 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [adminMode, dataSaver, setOfflineMode]);

  const sendDriverFix = useCallback((fix: DriverLocationInput) => {
    void AsyncStorage.getItem(ACTIVE_DRIVER_SHIFT_KEY).then((activeShift) => {
      if (activeShift === 'true') return api.updateDriverLocation(fix);
      return undefined;
    }).catch(() => setOfflineMode(true));
  }, [setOfflineMode]);

  useEffect(() => {
    if (!driverMode || !shift.active) {
      if (driverMode) {
        void stopDriverLocationTracking().catch((error: unknown) => {
          console.error('Unable to stop driver GPS:', error);
          setOfflineMode(true);
        });
      }
      return;
    }
    let cancelled = false;
    let subscription: DriverTrackingHandle | null = null;
    void AsyncStorage.setItem(ACTIVE_DRIVER_SHIFT_KEY, 'true')
      .then(() => startDriverLocationTracking(sendDriverFix))
      .then((tracker) => {
        if (cancelled) {
          if (tracker.mode === 'foreground') void tracker.remove();
          else {
            void AsyncStorage.getItem(ACTIVE_DRIVER_SHIFT_KEY).then((activeShift) => {
              if (activeShift !== 'true') return tracker.remove();
              return undefined;
            }).catch((error: unknown) => console.error('Unable to verify driver shift state:', error));
          }
        } else {
          subscription = tracker;
          locationSubscription.current = tracker;
          setTrackingMode(tracker.mode);
        }
      }).catch((error: unknown) => {
        if (!cancelled) Alert.alert('Location unavailable', error instanceof Error ? error.message : 'Driver location updates could not start.');
      });
    return () => {
      cancelled = true;
      if (subscription?.mode === 'foreground') void subscription.remove();
      if (locationSubscription.current === subscription) locationSubscription.current = null;
    };
  }, [driverMode, sendDriverFix, setOfflineMode, shift.active, user.id]);

  const toggleShift = async () => {
    if (!canUseDriverControls(user.role)) {
      Alert.alert('Driver access required', 'Only a driver can update a shuttle shift.');
      return;
    }
    const action = shift.active ? 'end' : 'start';
    setBusy(true);
    let trackingCleanupWarning = '';
    try {
      if (action === 'end') {
        const tracker = locationSubscription.current;
        locationSubscription.current = null;
        try {
          if (tracker) await tracker.remove();
          else await stopDriverLocationTracking(false);
        } catch (error) {
          trackingCleanupWarning = error instanceof Error ? error.message : 'Location tracking cleanup failed.';
          console.error('Unable to completely stop driver GPS:', error);
          await stopDriverLocationTracking(false).catch((cleanupError: unknown) => {
            console.error('Unable to stop background driver GPS:', cleanupError);
          });
        }
        setTrackingMode('idle');
      }
      let coordinate: { latitude: number; longitude: number; accuracyMeters: number | null } | undefined;
      if (action === 'start') {
        const permission = await requestLocationPermission();
        if (!permission) throw new Error('Location permission is needed to start a driver shift.');
        coordinate = await getCurrentLocation();
      }
      const result = await api.setShift({
        driverId: user.id,
        action,
        ...(coordinate ?? {}),
        seatsOccupied: shift.seatsOccupied,
      });
      setShift(result.shift);
      setOfflineMode(false);
      if (trackingCleanupWarning) {
        Alert.alert('Trip ended', `The trip was saved, but GPS cleanup reported: ${trackingCleanupWarning}`);
      }
    } catch (error) {
      setOfflineMode(true);
      let message = error instanceof Error ? error.message : 'Please try again.';
      if (action === 'end') {
        try {
          await AsyncStorage.setItem(ACTIVE_DRIVER_SHIFT_KEY, 'true');
          const tracker = await startDriverLocationTracking(sendDriverFix);
          locationSubscription.current = tracker;
          setTrackingMode(tracker.mode);
        } catch (restartError) {
          console.error('Unable to resume driver GPS after trip end failed:', restartError);
          message += ' GPS tracking could not be restarted; keep the app open and retry.';
        }
      }
      Alert.alert('Unable to update shift', message);
    } finally {
      setBusy(false);
    }
  };

  const updateDriverShift = async (update: {
    seatsOccupied?: number;
    tripState?: DriverShift['tripState'];
    direction?: DriverShift['direction'];
    serviceStatus?: DriverShift['serviceStatus'];
  }) => {
    if (!canUseDriverControls(user.role)) {
      Alert.alert('Driver access required', 'Only a driver can update shuttle controls.');
      return;
    }
    try {
      const result = await api.setShift({ driverId: user.id, action: 'update', ...update });
      setShift(result.shift);
      setOfflineMode(false);
    } catch (error) {
      Alert.alert('Unable to update shift', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const captureStopPosition = async (stopId: string) => {
    try {
      if (!(await requestLocationPermission())) throw new Error('Allow location access to capture a stop position.');
      const position = await getCurrentLocation();
      setCoordinateEdits((current) => ({
        ...current,
        [stopId]: { latitude: position.latitude.toFixed(6), longitude: position.longitude.toFixed(6) },
      }));
    } catch (error) {
      Alert.alert('GPS capture unavailable', error instanceof Error ? error.message : 'Current location could not be read.');
    }
  };

  const saveStopPosition = async (stopId: string) => {
    const edit = coordinateEdits[stopId];
    if (!edit) return;
    try {
      await api.updateStopCoordinates(stopId, Number(edit.latitude), Number(edit.longitude));
      setCoordinateEdits((current) => {
        const next = { ...current };
        delete next[stopId];
        return next;
      });
      await refresh();
    } catch (error) {
      Alert.alert('Unable to save stop GPS', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const approvePinReset = async (ticketId: string) => {
    if (resetPin.length < 6) {
      Alert.alert('PIN too short', 'Enter a replacement PIN of at least 6 characters.');
      return;
    }
    try {
      await api.resetPin(ticketId, resetPin);
      setResetPin('');
      setResetTickets((items) => items.filter((item) => item.id !== ticketId));
      Alert.alert('PIN reset', 'The account PIN has been updated.');
    } catch (error) {
      Alert.alert('Unable to reset PIN', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const toggleSimulation = async (shuttleId: string, enabled: boolean) => {
    try {
      await api.setSimulation(shuttleId, enabled);
      await refresh();
    } catch (error) {
      Alert.alert('Unable to change simulation', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const simulateRoadReroute = async () => {
    try {
      const result = await api.optimizeRoute('university-hostel', 'main-campus', false, 'valley-road');
      Alert.alert('A* route alternative', result.recommended
        ? `${result.recommended.path.join(' → ')} · ${result.recommended.distanceKm.toFixed(1)} km`
        : 'No route is available through Presby Univ / Pepease Road.');
    } catch (error) {
      Alert.alert('Route optimizer unavailable', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const togglePickup = async () => {
    setBusy(true);
    try {
      if (pickup && (pickup.status === 'waiting' || pickup.status === 'arrived')) {
        await api.cancelPickup(pickup.id);
        setPickup(null);
      } else if (!pickup) {
        const selectedStopId = await AsyncStorage.getItem(selectedBoardingStopKey(user.id));
        const boardingStop = stops.find((stop) => stop.id === selectedStopId) ?? nextStop;
        setPickup(await api.requestPickup(user.id, boardingStop.id, route.id, bus.busId));
      } else {
        setBoardingPass(pickup);
      }
      setOfflineMode(false);
    } catch (error) {
      setOfflineMode(true);
      Alert.alert('Pickup request failed', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const checkInForShuttle = async () => {
    if (!pickup || (pickup.status !== 'waiting' && pickup.status !== 'arrived') || boardingBusy) return;
    setBoardingBusy(true);
    try {
      const result = await api.boardPickup(pickup.id);
      setPickup(result.pickup);
      setBoardingPass(result.pickup);
      setOfflineMode(false);
      await refresh();
    } catch (error) {
      Alert.alert('Unable to check in', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setBoardingBusy(false);
    }
  };

  const submitCrowdingReport = async (level: LoadStatus) => {
    if (crowdingBusy || crowdingSecondsRemaining > 0) return;
    setCrowdingBusy(true);
    setCrowdingMessage('');
    try {
      await api.reportCrowding(bus.busId, level);
      const reportedAt = new Date().toISOString();
      setLastCrowdingReportAt(reportedAt);
      void AsyncStorage.setItem(`pug-shuttle.crowding-report.v1.${user.id}.${bus.busId}`, reportedAt)
        .catch((storageError: unknown) => {
          console.error('Unable to persist the crowd-report cooldown:', storageError);
          setOfflineMode(true);
        });
      setCrowdingMessage(`Thanks — reported ${level.toLowerCase()} crowding.`);
      await refresh();
    } catch (error) {
      if (error instanceof Error && error.message.includes('once every 2 minutes')) {
        const reportedAt = new Date().toISOString();
        setLastCrowdingReportAt(reportedAt);
      }
      Alert.alert('Unable to report crowding', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setCrowdingBusy(false);
    }
  };

  const sendAdminAlert = async () => {
    if (!alertMessage.trim() || sendingAlert) return;
    setSendingAlert(true);
    try {
      const result = await api.adminAlert(alertTitle, alertMessage.trim());
      setAlertMessage('');
      setOfflineMode(false);
      Alert.alert('Alert sent', `The update was sent to ${result.sent} student and staff accounts.`);
    } catch (error) {
      setOfflineMode(true);
      Alert.alert('Unable to send alert', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSendingAlert(false);
    }
  };

  const removeRegisteredAccount = async (account: AdminAccount) => {
    if (!account.canDelete || removingAccountId) return;
    setRemovingAccountId(account.id);
    try {
      await api.deleteAdminUser(account.id);
      setRegisteredAccounts((accounts) => accounts.filter((item) => item.id !== account.id));
      setConfirmingAccountId('');
      setOfflineMode(false);
    } catch (error) {
      setOfflineMode(true);
      Alert.alert('Unable to remove account', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setRemovingAccountId('');
    }
  };

  const verifyIdentity = async (account: AdminAccount, status: 'verified' | 'rejected') => {
    try {
      await api.verifyIdDocument(account.id, status);
      setRegisteredAccounts((accounts) => accounts.map((item) => item.id === account.id
        ? { ...item, idVerificationStatus: status === 'rejected' ? 'unverified' : 'verified' }
        : item));
      setOfflineMode(false);
    } catch (error) {
      Alert.alert('Unable to update ID status', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const resolveSupportTicket = async (ticket: AdminSupportTicket) => {
    try {
      const updated = await api.updateSupportTicket(ticket.id, 'resolved');
      setSupportTickets((items) => items.map((item) => item.id === updated.id ? updated : item));
      setOfflineMode(false);
    } catch (error) {
      setOfflineMode(true);
      Alert.alert('Unable to update support ticket', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const markBoarded = async (pickupId: string) => {
    if (!driverMode || !FEATURES.DRIVER_CHECKIN || !shift.active || boardingBusy) return;
    setBoardingBusy(true);
    try {
      const result = await checkInWithPickupCode(pickupId);
      setDriverPickups((items) => items.filter((item) => item.id !== pickupId));
      setShift((current) => ({ ...current, seatsOccupied: result.telemetry.buses.find((item) => item.busId === bus.busId)?.seatsOccupied ?? current.seatsOccupied }));
      await refresh();
    } catch (error) {
      Alert.alert('Unable to board rider', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setBoardingBusy(false);
    }
  };

  const submitDriverCheckin = async () => {
    if (!driverMode || !FEATURES.DRIVER_CHECKIN || !shift.active || boardingBusy || !pickupCode.trim()) return;
    setBoardingBusy(true);
    setCheckinFeedback('');
    try {
      const result = await checkInWithPickupCode(pickupCode);
      setDriverPickups((items) => items.filter((item) => item.id !== result.pickup.id));
      setShift((current) => ({
        ...current,
        seatsOccupied: result.telemetry.buses.find((item) => item.busId === bus.busId)?.seatsOccupied ?? current.seatsOccupied,
      }));
      setPickupCode('');
      setCheckinFeedback(`Rider checked in at ${stops.find((stop) => stop.id === result.pickup.stopId)?.name ?? 'the selected stop'}.`);
      await refresh();
    } catch (error) {
      Alert.alert('Unable to check in rider', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setBoardingBusy(false);
    }
  };

  const exportAdminAnalytics = async () => {
    if (!canUseAdminAnalytics(user.role) || !adminAnalytics) return;
    try {
      await shareCsv(adminAnalyticsToCsv(adminAnalytics), `pug-shuttle-analytics-${new Date().toISOString().slice(0, 10)}.csv`);
    } catch (error) {
      Alert.alert('Unable to export analytics', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const updateFleet = async (shuttleId: string, update: { status?: 'active' | 'standby' | 'offline'; totalSeats?: number }) => {
    try {
      await api.updateShuttle(shuttleId, update);
      setOfflineMode(false);
      await refresh();
    } catch (error) {
      Alert.alert('Unable to update fleet', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const updateRoad = async (edgeId: string, condition: 'normal' | 'congested' | 'blocked') => {
    try {
      await api.reroute(edgeId, condition);
      setOfflineMode(false);
      await refresh();
    } catch (error) {
      Alert.alert('Unable to update road', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    try { await refresh(); } finally { setRefreshing(false); }
  };

  return (
    <Page refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={colors.primary} />}>
      <ScreenTitle
        title={adminMode ? 'Transport desk' : driverMode ? 'Driver dashboard' : greeting}
        subtitle={adminMode ? 'Okwahu Campus operations' : `Welcome, ${formatNameTitleCase(user.name).split(' ')[0]}`}
        right={<IconButton accessibilityLabel="Open notifications" onPress={() => router.push('/notifications')} badge><Bell size={20} color={colors.text} /></IconButton>}
      />
      <LastUpdated timestamp={lastUpdatedAt} />

      {busRunning && serviceState.label ? (
        <Card style={[styles.lastShuttleBanner, serviceState.ended ? { borderColor: colors.red } : { borderColor: colors.gold }]}>
          <Clock3 size={18} color={serviceState.ended ? colors.red : colors.gold} />
          <Label>{serviceState.label}</Label>
        </Card>
      ) : null}

      {busRunning ? (
        <LinearGradient colors={['#16734B', '#0E5A38']} start={{ x: 0.02, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
          <View style={styles.heroTop}>
            <View style={styles.heroText}>
              <StatusPill label={liveUpdates ? 'LIVE UPDATES' : demoSimulation ? 'DEMO SIM' : 'SCHEDULED'} tone={liveUpdates ? 'green' : demoSimulation ? 'orange' : 'muted'} />
              <Text style={styles.heroTitle}>{route.name}</Text>
              <Text style={styles.heroSubtitle}>{bus.busId} · {bus.driverName} · {bus.direction === 'hostel_to_campus' ? 'To Main Campus' : 'To Hostel'}</Text>
            </View>
            <View style={styles.busOrb}><BusFront size={27} color="#FFFFFF" strokeWidth={2.2} /></View>
          </View>
          <View style={styles.heroDivider} />
          <View style={styles.heroMetrics}>
            <Metric icon={<Clock3 size={15} color="#D8EBDD" />} value={`${nextStopEta} min`} caption={`${liveUpdates ? 'Live' : demoSimulation ? 'Demo' : 'Scheduled'} to ${nextStop.name}`} />
            <View style={styles.metricLine} />
            <Metric icon={<UsersRound size={15} color="#D8EBDD" />} value={`${bus.seatsOccupied}/${bus.totalSeats}`} caption="seats occupied" />
          </View>
          <Text style={styles.ratingSummary}>{bus.ratingAverage == null ? bus.busId : `★ ${bus.ratingAverage.toFixed(1)}`}{bus.ratingCount ? ` · ${bus.ratingCount} ratings` : ''}</Text>
        </LinearGradient>
      ) : (
        <Card style={styles.nextShuttleCard} accessibilityLabel={`Next shuttle ${nextShuttle.timeLabel}, in ${formatCountdown(nextShuttle.minutesUntil)}`}>
          <View style={[styles.stopIcon, { backgroundColor: colors.primarySoft }]}><Clock3 size={20} color={colors.primary} /></View>
          <View style={styles.nextShuttleCopy}>
            <StatusPill label="Scheduled" tone="muted" />
            <Label>Next shuttle {nextShuttle.timeLabel}, in {formatCountdown(nextShuttle.minutesUntil)}</Label>
          </View>
        </Card>
      )}

      {riderMode ? (
        <View style={styles.shortcutRow}>
          {([
            { key: 'homeStopId', label: 'Home', empty: 'Set Home stop' },
            { key: 'classStopId', label: 'Class', empty: 'Set Class stop' },
          ] as const).map(({ key, label, empty }) => {
            const stop = stops.find((item) => item.id === favoriteShortcuts[key]);
            const eta = stop ? bus.stops.find((item) => item.stopId === stop.id)?.etaMinutes : null;
            return (
              <Card key={key} style={styles.shortcutCard}>
                <Label>{label}</Label>
                {stop ? (
                  <>
                    <Label numberOfLines={2} style={styles.shortcutStopName}>{stop.name}</Label>
                    <Muted>{eta == null || !busRunning ? 'Scheduled · timetable' : `${liveUpdates ? 'Live' : 'Scheduled'} · Next bus in ${eta} min`}</Muted>
                  </>
                ) : <Muted>{empty}</Muted>}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${stop ? 'Edit' : 'Set'} ${label} stop`}
                  onPress={() => setEditingShortcut(key)}
                  style={[styles.shortcutAction, { backgroundColor: colors.primarySoft }]}
                >
                  <Text style={{ color: colors.primary, fontWeight: '800' }}>{stop ? 'Edit' : empty}</Text>
                </Pressable>
              </Card>
            );
          })}
        </View>
      ) : null}

      {serviceAlerts.map((item) => (
        <Card key={item.id} style={{ borderColor: colors.orange, borderWidth: 1 }}>
          <View style={styles.flex}>
            <Label>{item.title}</Label>
            <Muted>{item.message}</Muted>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Dismiss service alert" onPress={() => setServiceAlerts((current) => current.filter((alert) => alert.id !== item.id))} style={styles.alertDismiss}>
            <Text style={{ color: colors.primary, fontWeight: '800' }}>Dismiss</Text>
          </Pressable>
        </Card>
      ))}

      <Modal visible={editingShortcut !== null} transparent animationType="fade" onRequestClose={() => setEditingShortcut(null)}>
        <View style={styles.shortcutModalBackdrop}>
          <View style={[styles.shortcutModal, { backgroundColor: colors.surface }]}>
            <ScreenTitle title={`Set ${editingShortcut === 'homeStopId' ? 'Home' : 'Class'} stop`} subtitle="Choose a campus stop" />
            <ScrollView style={styles.shortcutOptions} contentContainerStyle={styles.shortcutOptionsContent}>
            {stops.map((stop) => (
              <Pressable
                key={stop.id}
                accessibilityRole="button"
                accessibilityLabel={`Set ${editingShortcut === 'homeStopId' ? 'Home' : 'Class'} stop to ${stop.name}`}
                onPress={(event) => {
                  event.stopPropagation();
                  if (!editingShortcut) return;
                  const next = { ...favoriteShortcuts, [editingShortcut]: stop.id };
                  setFavoriteShortcutsState(next);
                  void setFavoriteShortcuts(next);
                  setEditingShortcut(null);
                }}
                style={[styles.shortcutOption, { borderColor: colors.border }]}
              >
                <Label numberOfLines={2}>{stop.name}</Label>
              </Pressable>
            ))}
            </ScrollView>
            <Pressable accessibilityRole="button" accessibilityLabel="Cancel stop selection" onPress={() => setEditingShortcut(null)} style={styles.shortcutCancel}>
              <Text style={{ color: colors.primary, fontWeight: '800' }}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {driverMode && shift.active ? <DriverTripKeepAwake /> : null}
      <SafetyButton />
      {riderMode ? <WalkToStopCard userId={user.id} stops={stops} bus={bus} /> : null}
      {riderMode ? <TripPlannerCard stops={stops} bus={bus} /> : null}
      {riderMode ? (
        <Card style={styles.crowdingCard}>
          <View style={styles.flex}>
            <Label>How crowded is {bus.busId}?</Label>
            <Muted>{crowdingMessage || (bus.crowdingSummary?.latestLevel
              ? `${bus.crowdingSummary.latestLevel} · ${bus.crowdingSummary.latestAt ? formatReportAge(bus.crowdingSummary.latestAt, crowdingClock) : 'recently reported'}`
              : 'No crowd reports in the last 30 minutes.')}</Muted>
          </View>
          <View style={[styles.seatBar, { backgroundColor: colors.surfaceAlt }]}>
            <View style={[styles.seatFill, { width: `${bus.totalSeats ? Math.min(100, (bus.seatsOccupied / bus.totalSeats) * 100) : 0}%`, backgroundColor: bus.loadStatus === 'Full' ? colors.red : colors.green }]} />
          </View>
          <Muted>{bus.loadStatus} · {bus.seatsOccupied}/{bus.totalSeats} seats occupied · {bus.seatsAvailable} available</Muted>
          {bus.crowdingSummary?.totalReports ? (
            <View style={styles.crowdCounts}>
              {(['Light', 'Moderate', 'Full'] as const).map((level) => (
                <Muted key={level}>{level}: {bus.crowdingSummary?.counts[level] ?? 0}</Muted>
              ))}
            </View>
          ) : null}
          <Muted>{crowdingSecondsRemaining > 0 ? `You can report again in ${crowdingSecondsRemaining}s.` : 'Reports are limited to one every 2 minutes per shuttle.'}</Muted>
          <View style={styles.crowdingActions}>
            {(['Light', 'Moderate', 'Full'] as const).map((level) => (
              <Pressable key={level} accessibilityRole="button" accessibilityLabel={`Report ${level.toLowerCase()} crowding`} disabled={crowdingBusy || crowdingSecondsRemaining > 0} onPress={() => void submitCrowdingReport(level)} style={[styles.crowdingButton, { backgroundColor: colors.surfaceAlt, opacity: crowdingBusy || crowdingSecondsRemaining > 0 ? 0.5 : 1 }]}>
                <Text style={[styles.crowdingText, { color: colors.text }]}>{level}</Text>
              </Pressable>
            ))}
          </View>
        </Card>
      ) : null}

      {driverMode ? (
        <LinearGradient colors={shift.active ? ['#153B67', '#244D78'] : ['#58665E', '#3F4C45']} style={styles.roleCard}>
          <View style={styles.roleCopy}>
            <Text style={styles.roleEyebrow}>DEVICE TELEMETRY & PUSH STATUS</Text>
            <Text style={styles.roleTitle}>{shift.active ? 'Trip active' : 'Ready when you are'}</Text>
            <Text style={styles.roleSub}>{shift.active
              ? `Real GPS Mode (Simulator Off) · ${bus.telemetryMode === 'LIVE_DRIVER_GPS'
                ? `${trackingMode === 'background' ? 'Background GPS Active' : trackingMode === 'foreground' ? 'Foreground GPS Only' : 'GPS Active'} · ±${Math.round(bus.accuracyMeters ?? shift.accuracyMeters ?? 0)}m`
                : 'Waiting for a fresh GPS fix'}`
              : 'GPS Idle · start a trip to share location and rider counts'}</Text>
            <Text style={styles.roleSub}>Remote push · {pushStatus.replaceAll('-', ' ')}</Text>
          </View>
          <PillButton label={shift.active ? 'End Trip' : 'Start Trip'} onPress={() => void toggleShift()} tone="light" loading={busy} compact />
        </LinearGradient>
      ) : null}

      {driverMode ? (
        <Card style={styles.driverOps}>
          <View style={styles.driverOpsHead}>
            <View style={styles.flex}><Label>Route operations</Label><Muted>Waiting riders by stop</Muted></View>
            <StatusPill label={shift.active ? shift.serviceStatus.toUpperCase() : 'OFF SHIFT'} tone={shift.active ? 'green' : 'muted'} />
          </View>
          {stops.map((stop) => (
            <View key={stop.id} style={[styles.waitingRow, { borderTopColor: colors.border }]}>
              <Label style={styles.waitingStop}>{stop.name}</Label><Muted>{stop.waitingCount ?? 0} waiting</Muted>
              {FEATURES.DRIVER_CHECKIN && driverPickups.filter((item) => item.stopId === stop.id).map((item) => (
                <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`Check in pickup ${item.id} for ${item.userId}`} disabled={!shift.active} onPress={() => void markBoarded(item.id)} style={[styles.boardButton, { backgroundColor: colors.primarySoft, opacity: shift.active ? 1 : 0.5 }]}>
                  <Text style={[styles.boardText, { color: colors.primary }]}>Mark boarded</Text>
                </Pressable>
              ))}
            </View>
          ))}
          <View style={styles.driverControls}>
            <View style={styles.seatControls}>
              <Muted>Boarded</Muted>
              <Pressable
                accessibilityLabel="Remove one boarded rider"
                disabled={!shift.active || shift.seatsOccupied <= 0}
                onPress={() => void updateDriverShift({ seatsOccupied: Math.max(0, shift.seatsOccupied - 1) })}
                style={[styles.capacityButton, { backgroundColor: colors.surfaceAlt, opacity: !shift.active || shift.seatsOccupied <= 0 ? 0.45 : 1 }]}
              ><Text style={{ color: colors.text, fontWeight: '800' }}>−</Text></Pressable>
              <Text style={[styles.capacityValue, { color: colors.text }]}>{shift.seatsOccupied}/{bus.totalSeats}</Text>
              <Pressable
                accessibilityLabel="Log one rider boarding"
                disabled={!shift.active || shift.seatsOccupied >= bus.totalSeats}
                onPress={() => void updateDriverShift({ seatsOccupied: Math.min(bus.totalSeats, shift.seatsOccupied + 1) })}
                style={[styles.capacityButton, { backgroundColor: colors.surfaceAlt, opacity: !shift.active || shift.seatsOccupied >= bus.totalSeats ? 0.45 : 1 }]}
              ><Text style={{ color: colors.text, fontWeight: '800' }}>+</Text></Pressable>
            </View>
            <PillButton
              label={shift.serviceStatus === 'break' ? 'End break' : 'Take a break'}
              tone="outline"
              compact
              disabled={!shift.active}
              onPress={() => void updateDriverShift(shift.serviceStatus === 'break'
                ? { serviceStatus: 'available', tripState: 'moving' }
                : { serviceStatus: 'break', tripState: 'stopped' })}
            />
          </View>
          <View style={styles.driverActions}>
            <PillButton
              label={shift.serviceStatus === 'full' ? 'Clear full status' : 'Mark bus full'}
              tone={shift.serviceStatus === 'full' ? 'light' : 'outline'}
              compact
              disabled={!shift.active}
              onPress={() => void updateDriverShift(shift.serviceStatus === 'full'
                ? { serviceStatus: 'available' }
                : { serviceStatus: 'full' })}
            />
            <PillButton
              label={shift.serviceStatus === 'delayed' ? 'Clear delay' : 'Delayed'}
              tone={shift.serviceStatus === 'delayed' ? 'light' : 'outline'}
              compact
              disabled={!shift.active}
              onPress={() => void updateDriverShift({ serviceStatus: shift.serviceStatus === 'delayed' ? 'available' : 'delayed' })}
            />
          </View>
          {FEATURES.DRIVER_CHECKIN ? (
            <View style={[styles.checkinPanel, { borderTopColor: colors.border }]}>
              <Label>QR / manual rider check-in</Label>
              <Muted>Enter the pickup code shown in the rider’s boarding pass.</Muted>
              <TextInput
                accessibilityLabel="Rider boarding QR code or pickup ID"
                value={pickupCode}
                onChangeText={setPickupCode}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="pugshuttle://board/… or pickup ID"
                placeholderTextColor={colors.muted}
                style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
              />
              <PillButton
                label="Check in rider"
                onPress={() => void submitDriverCheckin()}
                loading={boardingBusy}
                disabled={!shift.active || !pickupCode.trim()}
              />
              {checkinFeedback ? <Muted>{checkinFeedback}</Muted> : null}
            </View>
          ) : null}
          <View style={styles.driverActions}>
            <PillButton
              label={shift.direction === 'hostel_to_campus' ? 'Change direction · To Hostel' : 'Change direction · To Campus'}
              tone="outline"
              compact
              disabled={!shift.active}
              onPress={() => void updateDriverShift({ direction: shift.direction === 'hostel_to_campus' ? 'campus_to_hostel' : 'hostel_to_campus' })}
            />
            <PillButton label="Simulate road reroute" tone="outline" compact onPress={() => void simulateRoadReroute()} />
          </View>
        </Card>
      ) : null}

      {adminMode ? (
        <Card style={styles.adminCard}>
          <View style={styles.adminHeading}>
            <View style={[styles.roleIcon, { backgroundColor: colors.navySoft }]}><ShieldCheck size={18} color={colors.navy} /></View>
            <View style={styles.flex}><Label>Fleet overview</Label><Muted>{buses.length} campus shuttles · {totalWaiting} riders waiting</Muted></View>
          </View>
          {buses.map((item) => (
            <View key={item.busId} style={[styles.fleetRow, { borderTopColor: colors.border }]}>
              <View style={styles.fleetMain}>
                <View style={styles.fleetTop}>
                  <View style={styles.flex}><Label>{item.busId}</Label><Muted>{item.driverName} · {item.seatsAvailable}/{item.totalSeats} available</Muted></View>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Set ${item.busId} to ${item.status === 'active' ? 'standby' : 'active'}`} onPress={() => void updateFleet(item.busId, { status: item.status === 'active' ? 'standby' : 'active' })} style={styles.fleetStatusButton}>
                    <StatusPill label={item.status.toUpperCase()} tone={item.status === 'active' ? 'green' : 'muted'} />
                  </Pressable>
                </View>
                <View style={styles.capacityControl}>
                  <Muted>Capacity</Muted>
                  <Pressable accessibilityLabel={`Reduce ${item.busId} capacity`} onPress={() => void updateFleet(item.busId, { totalSeats: Math.max(item.seatsOccupied + 1, item.totalSeats - 1) })} style={[styles.capacityButton, { backgroundColor: colors.surfaceAlt }]}><Text style={{ color: colors.text, fontWeight: '800' }}>−</Text></Pressable>
                  <Text style={[styles.capacityValue, { color: colors.text }]}>{item.totalSeats}</Text>
                  <Pressable accessibilityLabel={`Increase ${item.busId} capacity`} onPress={() => void updateFleet(item.busId, { totalSeats: Math.min(100, item.totalSeats + 1) })} style={[styles.capacityButton, { backgroundColor: colors.surfaceAlt }]}><Text style={{ color: colors.text, fontWeight: '800' }}>+</Text></Pressable>
                </View>
                {item.driverShiftActive
                  ? <StatusPill label="Real GPS Mode (Simulator Off)" tone="green" />
                  : <PillButton label={item.simulationEnabled ? 'Disable demo simulation' : 'Enable demo simulation'} tone="outline" compact onPress={() => void toggleSimulation(item.busId, !item.simulationEnabled)} />}
              </View>
            </View>
          ))}
          <View style={[styles.roadHeader, { borderTopColor: colors.border }]}>
            <View style={styles.flex}><Label>Stop GPS calibrator</Label><Muted>Confirm on-site positions before publishing coordinates</Muted></View>
          </View>
          {stops.map((stop) => {
            const edit = coordinateEdits[stop.id] ?? {
              latitude: String(stop.latitude),
              longitude: String(stop.longitude),
            };
            return (
              <View key={stop.id} style={[styles.calibratorRow, { borderTopColor: colors.border }]}>
                <Label>{stop.name}</Label>
                <View style={styles.coordinateFields}>
                  <TextInput accessibilityLabel={`${stop.name} latitude`} value={edit.latitude} onChangeText={(latitude) => setCoordinateEdits((current) => ({ ...current, [stop.id]: { ...edit, latitude } }))} keyboardType="decimal-pad" style={[styles.coordinateInput, { color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]} />
                  <TextInput accessibilityLabel={`${stop.name} longitude`} value={edit.longitude} onChangeText={(longitude) => setCoordinateEdits((current) => ({ ...current, [stop.id]: { ...edit, longitude } }))} keyboardType="decimal-pad" style={[styles.coordinateInput, { color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]} />
                </View>
                <View style={styles.calibratorActions}>
                  <PillButton label="Capture Current GPS Here" tone="outline" compact onPress={() => void captureStopPosition(stop.id)} />
                  <PillButton label="Save coordinates" compact onPress={() => void saveStopPosition(stop.id)} />
                </View>
              </View>
            );
          })}
          <View style={[styles.roadHeader, { borderTopColor: colors.border }]}>
            <View style={styles.flex}><Label>Road conditions</Label><Muted>Update condition to recalculate the route</Muted></View>
          </View>
          {graph.edges.map((edge) => {
            const nextCondition = edge.condition === 'normal' ? 'congested' : edge.condition === 'congested' ? 'blocked' : 'normal';
            const from = graph.nodes.find((node) => node.id === edge.a)?.name ?? edge.a;
            const to = graph.nodes.find((node) => node.id === edge.b)?.name ?? edge.b;
            return (
              <Pressable key={edge.id} onPress={() => void updateRoad(edge.id, nextCondition)} accessibilityRole="button" accessibilityLabel={`${from} to ${to}, currently ${edge.condition}; set ${nextCondition}`} style={[styles.roadRow, { borderTopColor: colors.border }]}>
                <View style={styles.flex}><Label style={styles.roadName}>{from} – {to}</Label><Muted>{edge.distanceKm.toFixed(1)} km · tap for {nextCondition}</Muted></View>
                <StatusPill label={edge.condition.toUpperCase()} tone={edge.condition === 'blocked' ? 'orange' : edge.condition === 'congested' ? 'violet' : 'green'} />
              </Pressable>
            );
          })}
          <Muted>Active path: {route.activePathNodeIds.map((id) => graph.nodes.find((node) => node.id === id)?.name ?? id).join(' → ')}</Muted>
          <TextInput value={alertTitle} onChangeText={setAlertTitle} placeholder="Alert title" placeholderTextColor={colors.muted} style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]} />
          <TextInput value={alertMessage} onChangeText={setAlertMessage} placeholder="Write an update for students and staff" placeholderTextColor={colors.muted} multiline style={[styles.input, styles.multiline, { color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]} />
          <PillButton label="Send campus alert" icon={<Send size={15} color={colors.onPrimary} />} onPress={() => void sendAdminAlert()} loading={sendingAlert} disabled={!alertMessage.trim()} />
          <View style={[styles.roadHeader, { borderTopColor: colors.border }]}>
            <View style={styles.flex}><Label>Forgot PIN requests</Label><Muted>{resetTickets.length} pending Transport Office tickets</Muted></View>
          </View>
          {resetTickets.map((ticket) => (
            <View key={ticket.id} style={styles.resetRow}>
              <Muted>{ticket.userId} · {formatAccraDateTime(ticket.createdAt)}</Muted>
              <TextInput accessibilityLabel={`Replacement PIN for ${ticket.userId}`} value={resetPin} onChangeText={setResetPin} placeholder="New PIN (6+ chars)" secureTextEntry style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]} />
              <PillButton label="Approve reset" compact onPress={() => void approvePinReset(ticket.id)} />
            </View>
          ))}
          <View style={[styles.roadHeader, { borderTopColor: colors.border }]}>
            <View style={styles.flex}>
              <Label>ID Verification Queue</Label>
              <Muted>{registeredAccounts.filter((account) => account.idVerificationStatus === 'pending').length} pending ID documents</Muted>
            </View>
          </View>
          {registeredAccounts.filter((account) => account.idVerificationStatus === 'pending').map((account) => (
            <View key={account.id} style={[styles.accountRow, { borderTopColor: colors.border }]}>
              {account.idDocumentUrl ? (
                <ImageBackground source={{ uri: `${apiBaseUrl}${account.idDocumentUrl}` }} style={styles.idQueueImage} imageStyle={{ borderRadius: 10 }} />
              ) : null}
              <View style={styles.flex}>
                <Label>{account.name} · {account.idNumber}</Label>
                <Muted>{account.role.toUpperCase()} · Pending Review</Muted>
              </View>
              <View style={styles.accountActions}>
                <PillButton label="Reject" compact onPress={() => void verifyIdentity(account, 'rejected')} />
                <PillButton label="Verify" compact onPress={() => void verifyIdentity(account, 'verified')} />
              </View>
            </View>
          ))}
          <View style={[styles.roadHeader, { borderTopColor: colors.border }]}>
            <View style={styles.flex}>
              <Label>Registered Accounts</Label>
              <Muted>{registeredAccounts.length} accounts · seeded system accounts are protected</Muted>
            </View>
          </View>
          {registeredAccounts.map((account) => (
            <View key={account.id} style={[styles.accountRow, { borderTopColor: colors.border }]}>
              <View style={styles.flex}>
                <Label>{account.name} · {account.idNumber}</Label>
                <Muted>{account.role.toUpperCase()} · {account.email}</Muted>
                {confirmingAccountId === account.id ? <Muted>Remove this account and its related data?</Muted> : null}
              </View>
              {account.canDelete ? (
                <View style={styles.accountActions}>
                  {confirmingAccountId === account.id ? (
                    <>
                      <Pressable
                        accessibilityRole="button"
                        disabled={Boolean(removingAccountId)}
                        onPress={() => setConfirmingAccountId('')}
                        style={[styles.removeAccountButton, { borderColor: colors.border }]}
                      >
                        <Text style={{ color: colors.muted, fontSize: 11, fontWeight: '800' }}>Cancel</Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Confirm removal of ${account.idNumber}`}
                        disabled={Boolean(removingAccountId)}
                        onPress={() => void removeRegisteredAccount(account)}
                        style={[styles.removeAccountButton, { borderColor: colors.red, opacity: removingAccountId ? 0.6 : 1 }]}
                      >
                        <Text style={{ color: colors.red, fontSize: 11, fontWeight: '800' }}>
                          {removingAccountId === account.id ? 'Removing…' : 'Confirm'}
                        </Text>
                      </Pressable>
                    </>
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${account.idNumber}`}
                      disabled={Boolean(removingAccountId)}
                      onPress={() => setConfirmingAccountId(account.id)}
                      style={[styles.removeAccountButton, { borderColor: colors.red, opacity: removingAccountId ? 0.6 : 1 }]}
                    >
                      <Text style={{ color: colors.red, fontSize: 11, fontWeight: '800' }}>Remove</Text>
                    </Pressable>
                  )}
                </View>
              ) : <StatusPill label="SYSTEM" tone="muted" />}
            </View>
          ))}
          <View style={[styles.roadHeader, { borderTopColor: colors.border }]}>
            <View style={styles.flex}>
              <Label>Lost & Found / Issue Reports</Label>
              <Muted>{supportTickets.filter((ticket) => ticket.status === 'open').length} open reports · {supportTickets.length} total</Muted>
            </View>
          </View>
          {supportTickets.length === 0 ? <Muted>No Lost & Found or service reports.</Muted> : supportTickets.slice(0, 8).map((ticket) => (
            <View key={ticket.id} style={[styles.supportTicketRow, { borderTopColor: colors.border }]}>
              <View style={styles.flex}>
                <Label>{ticket.userName} · {ticket.category.replaceAll('_', ' ')}</Label>
                <Muted>{ticket.idNumber} · {formatAccraDateTime(ticket.createdAt)}</Muted>
                <Muted>{ticket.description}</Muted>
              </View>
              {ticket.status === 'open'
                ? <Pressable accessibilityRole="button" onPress={() => void resolveSupportTicket(ticket)} style={[styles.removeAccountButton, { borderColor: colors.green }]}><Text style={{ color: colors.green, fontSize: 10, fontWeight: '800' }}>Resolve</Text></Pressable>
                : <StatusPill label="RESOLVED" tone="green" />}
            </View>
          ))}
        </Card>
      ) : null}

      {adminMode && FEATURES.ADMIN_ANALYTICS ? (
        <Card style={styles.analyticsCard}>
          <View style={styles.adminHeading}>
            <View style={styles.flex}>
              <Label>Operations analytics</Label>
              <Muted>Demand by stop and hour · all reports · ride feedback</Muted>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Export operations analytics as CSV"
              disabled={!adminAnalytics}
              onPress={() => void exportAdminAnalytics()}
              style={[styles.capacityButton, { backgroundColor: colors.primarySoft, borderColor: colors.primary, borderWidth: 1, opacity: adminAnalytics ? 1 : 0.5 }]}
            ><Download size={17} color={colors.primary} /></Pressable>
          </View>
          {adminAnalytics ? (
            <>
              <View style={styles.analyticsSummary}>
                <View style={[styles.analyticsMetric, { backgroundColor: colors.surfaceAlt }]}>
                  <Label>{adminAnalytics.averageWaitMinutes === null ? '—' : `${adminAnalytics.averageWaitMinutes} min`}</Label>
                  <Muted>Average wait</Muted>
                </View>
                <View style={[styles.analyticsMetric, { backgroundColor: colors.surfaceAlt }]}>
                  <Label>{adminAnalytics.averageRating === null ? '—' : `${adminAnalytics.averageRating} / 5`}</Label>
                  <Muted>{adminAnalytics.ratingCount} ratings</Muted>
                </View>
                <View style={[styles.analyticsMetric, { backgroundColor: colors.surfaceAlt }]}>
                  <Label>{adminAnalytics.totalReports}</Label>
                  <Muted>Reports</Muted>
                </View>
              </View>
              <Label>Highest demand · stop and hour</Label>
              {adminAnalytics.demandByStopHour.slice(0, 5).map((item) => {
                const maxCount = Math.max(1, ...adminAnalytics.demandByStopHour.map((entry) => entry.count));
                const endHour = (item.hour + 1) % 24;
                return (
                  <View key={`${item.stopId}-${item.hour}`} style={styles.analyticsDemand}>
                    <View style={styles.analyticsDemandLabel}>
                      <Muted>{item.stopName} · {String(item.hour).padStart(2, '0')}:00–{String(endHour).padStart(2, '0')}:00</Muted>
                      <Muted>{item.count}</Muted>
                    </View>
                    <View style={[styles.seatBar, { backgroundColor: colors.surfaceAlt }]}>
                      <View style={[styles.seatFill, { width: `${Math.round(item.count / maxCount * 100)}%`, backgroundColor: colors.primary }]} />
                    </View>
                  </View>
                );
              })}
              <Label>Reports by category</Label>
              <View style={styles.analyticsCategories}>
                {adminAnalytics.reportsByCategory.map((item) => (
                  <Muted key={item.category}>{item.category.replaceAll('_', ' ')}: {item.count}</Muted>
                ))}
              </View>
              <Muted>Updated {formatAccraDateTime(adminAnalytics.generatedAt)}</Muted>
            </>
          ) : <Muted>{adminAnalyticsError || 'Loading operations analytics…'}</Muted>}
        </Card>
      ) : null}

      {riderMode ? (
        <Card style={styles.nextStopCard}>
          <View style={[styles.stopIcon, { backgroundColor: colors.primarySoft }]}><MapPin size={19} color={colors.primary} /></View>
          <View style={styles.flex}>
            <Muted>UP NEXT · {currentStop.name}</Muted>
            <Label style={styles.stopName}>{nextStop.name}</Label>
            <Muted>{nextStop.address}</Muted>
          </View>
          <View style={[styles.etaBadge, { backgroundColor: colors.goldSoft }]}>
            <Text style={[styles.etaText, { color: colors.navy }]}>{nextStopEta} min</Text>
          </View>
        </Card>
      ) : null}

      {riderMode ? (
        <Card style={styles.actionCard}>
          <View style={styles.actionCopy}>
            <Label>{pickup?.status === 'boarded' ? 'Your shuttle ride is active' : pickup ? 'Pickup requested' : 'Need a ride?'}</Label>
            <Muted>{pickup?.status === 'boarded'
              ? `Checked in for ${bus.busId} · your trip is in History.`
              : pickup ? `Waiting at ${stops.find((stop) => stop.id === pickup.stopId)?.name ?? nextStop.name}`
                : `Request a one-tap pickup at ${nextStop.name}`}</Muted>
          </View>
          {pickup?.status === 'boarded' ? (
            <PillButton label="Show boarding pass" onPress={() => setBoardingPass(pickup)} tone="light" compact />
          ) : pickup ? (
            <View style={styles.pickupActions}>
              <PillButton label="Cancel" onPress={() => void togglePickup()} tone="danger" loading={busy} compact />
              <PillButton label="Board Shuttle / Check-In" onPress={() => void checkInForShuttle()} loading={boardingBusy} compact />
            </View>
          ) : <PillButton label="Request pickup" onPress={() => void togglePickup()} loading={busy} compact />}
        </Card>
      ) : null}
      {riderMode && pickup?.status === 'boarded' ? <ShareRideButton /> : null}

      <SectionTitle title="Today’s service" />
      <View style={styles.statsRow}>
        <Card style={styles.statCard}>
          <View style={[styles.statIcon, { backgroundColor: colors.primarySoft }]}><CalendarDays size={17} color={colors.primary} /></View>
          <Text style={[styles.serviceTime, { color: colors.text }]}>{formatServiceClock(serviceHours.start)}</Text>
          <Muted>Service starts</Muted>
          <Muted style={styles.serviceEnd}>Until {formatServiceClock(serviceHours.end)}</Muted>
        </Card>
        <Card style={styles.statCard}>
          <View style={[styles.statIcon, { backgroundColor: colors.goldSoft }]}><UsersRound size={17} color={colors.navy} /></View>
          <Text style={[styles.statNumber, { color: colors.text }]}>{driverMode ? stops.reduce((sum, item) => sum + (item.waitingCount ?? 0), 0) : bus.waitingCount}</Text>
          <Muted>riders waiting</Muted>
          <Muted style={styles.serviceEnd}>{driverMode ? 'Across campus stops' : `Next at ${nextStop.name}`}</Muted>
        </Card>
      </View>

      {user.role !== 'driver' && !adminMode ? (
        <Pressable accessibilityRole="button" onPress={() => router.push('/(tabs)/map')} style={styles.mapLink}>
          <Muted>View shuttle and route</Muted><ArrowRight size={16} color={colors.primary} />
        </Pressable>
      ) : null}
      <ImageBackground source={require('../../assets/images/okwahu-campus-1.jpg')} imageStyle={styles.campusImage} style={styles.campusCard}>
        <LinearGradient colors={['rgba(10,30,20,0.02)', 'rgba(10,30,20,0.82)']} style={styles.campusOverlay}>
          <Text style={styles.campusEyebrow}>PRESBYTERIAN UNIVERSITY, GHANA</Text>
          <Text style={styles.campusTitle}>Okwahu Campus</Text>
          <Text style={styles.campusCaption}>A better way to move around Abetifi.</Text>
        </LinearGradient>
      </ImageBackground>
      <StatusPill
        label={liveUpdates && bus.telemetryMode === 'LIVE_DRIVER_GPS'
          ? `LIVE GPS · ±${Math.round(bus.accuracyMeters ?? 0)}m`
          : liveUpdates && bus.telemetryMode === 'HARDWARE_TRACKER' ? 'HARDWARE GPS'
            : demoSimulation ? 'DEMO SIM' : 'SCHEDULED'}
        tone={liveUpdates ? 'green' : 'orange'}
      />
      <Modal visible={Boolean(boardingPass)} transparent animationType="slide" onRequestClose={() => setBoardingPass(null)}>
        <View style={styles.passBackdrop}>
          <Card style={styles.passModal}>
            <View style={styles.passHeading}>
              <View style={styles.flex}><Label>Digital Boarding Pass</Label><Muted>Check-in complete · your ride is in History.</Muted></View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close boarding pass" onPress={() => setBoardingPass(null)} style={styles.closePass}><Text style={{ color: colors.muted, fontSize: 22 }}>×</Text></Pressable>
            </View>
            {boardingPass ? (
              <>
                <View style={styles.passQrBox}>
                  <QRCode value={`pugshuttle://board/${boardingPass.id}`} size={190} color="#10251A" backgroundColor="#FFFFFF" />
                </View>
                <Label style={styles.passIdentity}>{user.idNumber} · {boardingPass.shuttleId}</Label>
                <Muted style={styles.passStop}>Boarding Point · {stops.find((stop) => stop.id === boardingPass.stopId)?.name ?? 'Campus stop'}</Muted>
                <Muted style={styles.passNote}>Show this pass to the driver if asked. QR contains only a pickup reference.</Muted>
              </>
            ) : null}
            <PillButton label="Close pass" tone="outline" onPress={() => setBoardingPass(null)} />
          </Card>
        </View>
      </Modal>
    </Page>
  );
}

function Metric({ icon, value, caption }: { icon: React.ReactNode; value: string; caption: string }) {
  return <View style={styles.metric}>{icon}<Text style={styles.metricValue}>{value}</Text><Text style={styles.metricLabel}>{caption}</Text></View>;
}

const styles = StyleSheet.create({
  lastShuttleBanner: { flexDirection: 'row', alignItems: 'center', minHeight: 52, borderWidth: 1, paddingVertical: 12 },
  shortcutRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  shortcutCard: { width: '48%', minHeight: 150, justifyContent: 'space-between', gap: 8 },
  shortcutStopName: { flexShrink: 1 },
  shortcutAction: { minHeight: 44, paddingHorizontal: 10, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  shortcutModalBackdrop: { flex: 1, justifyContent: 'center', padding: 18, backgroundColor: '#0008' },
  shortcutModal: { maxHeight: '90%', borderRadius: 20, padding: 16, gap: 8 },
  shortcutOptions: { flexGrow: 0 },
  shortcutOptionsContent: { gap: 8 },
  shortcutOption: { minHeight: 48, borderWidth: 1, borderRadius: 12, padding: 10, justifyContent: 'center' },
  shortcutCancel: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  hero: { borderRadius: 26, padding: 21, gap: 18, overflow: 'hidden' },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  heroText: { gap: 8, flex: 1 },
  heroTitle: { fontSize: 22, fontWeight: '800', color: '#FFFFFF', letterSpacing: -0.5 },
  heroSubtitle: { fontSize: 12, color: '#DDEBE2' },
  busOrb: { width: 58, height: 58, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.16)' },
  heroDivider: { height: 1, backgroundColor: 'rgba(255,255,255,0.2)' },
  heroMetrics: { flexDirection: 'row', alignItems: 'center', gap: 20 },
  ratingSummary: { color: '#E8F4EA', fontSize: 10, fontWeight: '800', alignSelf: 'flex-end' },
  metric: { flex: 1, gap: 4 },
  metricValue: { fontSize: 17, fontWeight: '800', color: '#FFFFFF', marginTop: 1 },
  metricLabel: { fontSize: 10, color: '#DDEBE2' },
  metricLine: { height: 36, width: 1, backgroundColor: 'rgba(255,255,255,0.23)' },
  roleCard: { borderRadius: 21, padding: 17, flexDirection: 'row', alignItems: 'center', gap: 12 },
  roleCopy: { flex: 1, gap: 4 },
  roleEyebrow: { fontSize: 9, color: '#DFEAF4', fontWeight: '800', letterSpacing: 0.8 },
  roleTitle: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  roleSub: { color: '#E4EBF2', fontSize: 10, lineHeight: 15 },
  flex: { flex: 1, gap: 3 },
  adminCard: { gap: 11 },
  adminHeading: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  roleIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  fleetRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10 },
  fleetMain: { flex: 1, gap: 8 },
  fleetTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  fleetStatusButton: { minHeight: 44, justifyContent: 'center' },
  calibratorRow: { gap: 7, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10 },
  coordinateFields: { flexDirection: 'row', gap: 8 },
  coordinateInput: { flex: 1, height: 40, borderWidth: 1, borderRadius: 10, paddingHorizontal: 9, fontSize: 11 },
  calibratorActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  resetRow: { gap: 7, paddingVertical: 5 },
  accountRow: { minHeight: 47, flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 7 },
  idQueueImage: { width: 58, height: 58, borderRadius: 10 },
  accountActions: { flexDirection: 'row', gap: 5 },
  removeAccountButton: { minHeight: 44, borderWidth: 1, borderRadius: 9, paddingHorizontal: 10, justifyContent: 'center', alignItems: 'center' },
  supportTicketRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 9 },
  roadHeader: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10 },
  roadRow: { minHeight: 47, flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 7 },
  roadName: { fontSize: 12 },
  capacityControl: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  capacityButton: { width: 44, height: 44, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  capacityValue: { minWidth: 24, textAlign: 'center', fontSize: 12, fontWeight: '800' },
  driverOps: { gap: 8 },
  checkinPanel: { gap: 8, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10 },
  analyticsCard: { gap: 12 },
  analyticsSummary: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  analyticsMetric: { flexGrow: 1, minWidth: 90, gap: 3, borderRadius: 12, padding: 10 },
  analyticsDemand: { gap: 5 },
  analyticsDemandLabel: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  analyticsCategories: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  driverOpsHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 4 },
  waitingRow: { minHeight: 34, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 7, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  waitingStop: { fontSize: 12 },
  boardButton: { minHeight: 44, borderRadius: 9, paddingHorizontal: 9, paddingVertical: 6, justifyContent: 'center' },
  alertDismiss: { minHeight: 44, justifyContent: 'center' },
  closePass: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  boardText: { fontSize: 10, fontWeight: '800' },
  driverControls: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, paddingTop: 5 },
  driverActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  seatControls: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  input: { minHeight: 44, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, fontSize: 12 },
  multiline: { minHeight: 76, textAlignVertical: 'top', paddingTop: 11 },
  nextStopCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 15 },
  nextShuttleCard: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  nextShuttleCopy: { flex: 1, gap: 6 },
  stopIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  stopName: { marginVertical: 1 },
  etaBadge: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 12 },
  etaText: { fontWeight: '800', fontSize: 12 },
  actionCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: 15 },
  actionCopy: { gap: 4, flex: 1 },
  pickupActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  crowdingCard: { gap: 10 },
  seatBar: { height: 10, borderRadius: 6, overflow: 'hidden' },
  seatFill: { height: '100%', borderRadius: 6 },
  crowdCounts: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  crowdingActions: { flexDirection: 'row', gap: 7 },
  crowdingButton: { flex: 1, minHeight: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  crowdingText: { fontSize: 10, fontWeight: '800' },
  passBackdrop: { flex: 1, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.48)', padding: 18 },
  passModal: { alignItems: 'center', gap: 10, padding: 20 },
  passHeading: { width: '100%', flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  passQrBox: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 14 },
  passIdentity: { textAlign: 'center', fontSize: 15 },
  passStop: { textAlign: 'center' },
  passNote: { textAlign: 'center', maxWidth: 260 },
  statsRow: { flexDirection: 'row', gap: 12 },
  statCard: { flex: 1, padding: 15, gap: 5 },
  statIcon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginBottom: 3 },
  statNumber: { fontSize: 22, fontWeight: '800' },
  serviceTime: { fontSize: 18, fontWeight: '900' },
  serviceEnd: { fontSize: 10 },
  mapLink: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  campusCard: { height: 150, borderRadius: 22, overflow: 'hidden' },
  campusImage: { borderRadius: 22 },
  campusOverlay: { flex: 1, justifyContent: 'flex-end', padding: 16, gap: 4 },
  campusEyebrow: { color: '#E8F4EA', fontSize: 8, fontWeight: '800', letterSpacing: 0.9 },
  campusTitle: { color: '#FFFFFF', fontSize: 19, fontWeight: '900' },
  campusCaption: { color: '#F3F7F4', fontSize: 11 },
});

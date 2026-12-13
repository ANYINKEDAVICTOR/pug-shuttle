import { useCallback, useEffect, useState } from 'react';
import { api, isAuthRequiredError, isNetworkError, openTelemetrySocket } from './api';
import { demoFleet, demoGraphNodes, demoRoadGraph, demoRoutes, demoStops } from './mockData';
import { useSettings } from './settings';
import type { BusTelemetry, RoadGraph, Stop, TelemetryMessage, TransitRoute } from './types';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { retryDelayMs } from './network';
import { FEATURES } from './config';

const CACHE_KEY = 'pug-shuttle.transit-cache.v1';

export function useTransit() {
  const { setOfflineMode, showToast, signedIn, dataSaver: dataSaverEnabled } = useSettings();
  const dataSaver = FEATURES.DATA_SAVER && dataSaverEnabled;
  const [buses, setBuses] = useState<BusTelemetry[]>(demoFleet);
  const [stops, setStops] = useState<Stop[]>(demoStops);
  const [routes, setRoutes] = useState<TransitRoute[]>(demoRoutes);
  const [graph, setGraph] = useState<RoadGraph>({ ...demoRoadGraph, nodes: demoGraphNodes });
  const [connected, setConnected] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);

  const applyTelemetry = useCallback((message: TelemetryMessage) => {
    if (message.buses.length) {
      setBuses(message.buses);
      setLastUpdatedAt(message.timestamp || new Date().toISOString());
    }
    if (message.graph.nodes.length) setGraph(message.graph);
    if (message.routeUpdates.length) {
      setRoutes((current) => current.map((route) => {
        const update = message.routeUpdates.find((item) => item.routeId === route.id);
        return update
          ? { ...route, polyline: update.polyline, activePathNodeIds: update.pathNodeIds }
          : route;
      }));
    }
    setStops((current) => current.map((stop) => {
      const liveBus = message.buses.find((bus) => bus.stops.some((item) => item.stopId === stop.id));
      const metrics = liveBus?.stops.find((item) => item.stopId === stop.id);
      return metrics ? { ...stop, waitingCount: metrics.waitingCount } : stop;
    }));
  }, []);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(CACHE_KEY).then((value) => {
      if (!active || !value) return;
      const cached = JSON.parse(value) as { buses?: BusTelemetry[]; stops?: Stop[]; routes?: TransitRoute[]; graph?: RoadGraph; cachedAt?: string };
      if (cached.buses?.length) setBuses(cached.buses);
      if (cached.stops?.length) setStops(cached.stops);
      if (cached.routes?.length) setRoutes(cached.routes);
      if (cached.graph) setGraph(cached.graph);
      if (cached.cachedAt) setLastUpdatedAt(cached.cachedAt);
    }).catch((error: unknown) => {
      console.error('Unable to restore the transit cache:', error);
    });
    return () => { active = false; };
  }, [setOfflineMode]);

  const refresh = useCallback(async (): Promise<'success' | 'retry' | 'auth-expired'> => {
    if (!api.hasSession) return 'auth-expired';
    try {
      const [routeRows, stopRows, graphSnapshot, shuttleSnapshot] = await Promise.all([
        api.routes(),
        api.stops(),
        api.routeGraph(),
        api.shuttles(),
      ]);
      setRoutes(routeRows);
      setStops(stopRows);
      setGraph(graphSnapshot);
      applyTelemetry(shuttleSnapshot);
      const updatedAt = new Date().toISOString();
      setLastUpdatedAt(updatedAt);
      await AsyncStorage.setItem(CACHE_KEY, JSON.stringify({
        buses: shuttleSnapshot.buses,
        stops: stopRows,
        routes: routeRows,
        graph: graphSnapshot,
        cachedAt: updatedAt,
      })).catch((error: unknown) => {
        console.error('Unable to update the transit cache:', error);
      });
      setOfflineMode(false);
      return 'success';
    } catch (error) {
      if (isAuthRequiredError(error)) return 'auth-expired';
      if (isNetworkError(error)) {
        console.warn('Unable to refresh transit data:', error instanceof Error ? error.message : 'Network request failed.');
        setOfflineMode(true);
        showToast('Unable to refresh transit data. Check your connection.');
      } else {
        console.warn('Transit data refresh failed:', error instanceof Error ? error.message : 'Unknown error');
      }
      return 'retry';
    }
  }, [applyTelemetry, setOfflineMode, showToast]);

  useEffect(() => {
    let active = true;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let attempt = 0;
    let inFlight = false;
    if (!signedIn) {
      return () => { active = false; };
    }
    const refreshWithBackoff = async () => {
      if (inFlight || retryTimer) return;
      inFlight = true;
      const result = await refresh();
      inFlight = false;
      if (!active || result === 'success' || result === 'auth-expired') {
        attempt = 0;
        return;
      }
      const delay = retryDelayMs(attempt);
      attempt += 1;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        void refreshWithBackoff();
      }, delay);
    };
    const refreshTimer = setTimeout(() => { void refreshWithBackoff(); }, 0);
    const disconnect = dataSaver || !api.hasSession ? () => undefined : openTelemetrySocket((message) => {
      if (!active) return;
      applyTelemetry(message);
      setConnected(true);
      setOfflineMode(false);
    }, (isConnected) => {
      if (!active) return;
      setConnected(isConnected);
      if (isConnected) {
        setOfflineMode(false);
        attempt = 0;
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = null;
        void refreshWithBackoff();
      } else {
        void refreshWithBackoff();
      }
    });
    if (dataSaver) pollTimer = setInterval(() => { void refreshWithBackoff(); }, 60_000);
    return () => {
      active = false;
      clearTimeout(refreshTimer);
      if (retryTimer) clearTimeout(retryTimer);
      if (pollTimer) clearInterval(pollTimer);
      disconnect();
    };
  }, [applyTelemetry, dataSaver, refresh, setOfflineMode, signedIn]);

  return { buses, stops, routes, graph, connected: connected && !dataSaver, refresh, lastUpdatedAt };
}

export function arrivalNotificationTiming(etaMinutes: number, requestedLeadMinutes: 3 | 5 | 10): {
  leadMinutes: number;
  delaySeconds: number;
} {
  if (!Number.isFinite(etaMinutes) || etaMinutes < 0) {
    throw new RangeError('ETA must be a non-negative number of minutes.');
  }
  const leadMinutes = Math.min(etaMinutes, requestedLeadMinutes);
  return {
    leadMinutes,
    delaySeconds: Math.max(0, (etaMinutes - requestedLeadMinutes) * 60),
  };
}

export function shouldScheduleLocalNotice(
  category: 'arrival' | 'route' | 'departure' | 'schedule' | 'stale' | 'trip',
  preferences: { busArrivalAlerts: boolean; delayNotifications: boolean },
): boolean {
  if (category === 'arrival') return preferences.busArrivalAlerts;
  if (category === 'route') return preferences.delayNotifications;
  return false;
}

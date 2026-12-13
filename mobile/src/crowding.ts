export interface TimedCrowdingReport {
  userId: string;
  shuttleId: string;
  createdAt: string;
}

export function crowdingCooldownRemaining(
  lastReportAt: string | null,
  now: number,
  cooldownMs = 120_000,
): number {
  if (!lastReportAt) return 0;
  const parsed = Date.parse(lastReportAt);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.ceil((parsed + cooldownMs - now) / 1000));
}

export function canSubmitCrowdingReport(
  reports: TimedCrowdingReport[],
  userId: string,
  shuttleId: string,
  now: number,
  cooldownMs = 120_000,
): boolean {
  return !reports.some((report) =>
    report.userId === userId
    && report.shuttleId === shuttleId
    && now - Date.parse(report.createdAt) < cooldownMs);
}

export function formatReportAge(createdAt: string, now = Date.now()): string {
  const elapsedMinutes = Math.max(0, Math.floor((now - Date.parse(createdAt)) / 60_000));
  return elapsedMinutes === 0 ? 'reported just now' : `reported ${elapsedMinutes} min ago`;
}

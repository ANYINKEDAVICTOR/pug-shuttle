export function isSlowConnection(effectiveType?: string, downlinkMbps?: number): boolean {
  const slowTypes = new Set(['slow-2g', '2g', '3g']);
  return Boolean(effectiveType && slowTypes.has(effectiveType.toLowerCase()))
    || (downlinkMbps !== undefined && Number.isFinite(downlinkMbps) && downlinkMbps < 1);
}

export function getSlowConnectionHint(): boolean {
  if (typeof navigator === 'undefined') return false;
  const connection = (navigator as Navigator & {
    connection?: { effectiveType?: string; downlink?: number };
  }).connection;
  return connection ? isSlowConnection(connection.effectiveType, connection.downlink) : false;
}

export function retryDelayMs(attempt: number, baseMs = 2_000, maxMs = 60_000): number {
  const exponent = Math.max(0, Math.min(20, Math.floor(Number.isFinite(attempt) ? attempt : 0)));
  return Math.min(maxMs, baseMs * 2 ** exponent);
}

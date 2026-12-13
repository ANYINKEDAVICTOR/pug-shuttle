export interface SmsArrivalRequest {
  keyword: 'PUG1';
  stopName: string | null;
}

export function parseSmsKeyword(message: string): SmsArrivalRequest | null {
  const parts = message.trim().replace(/\s+/g, ' ').toUpperCase().split(' ');
  if (parts[0] !== 'PUG1') return null;
  return { keyword: 'PUG1', stopName: parts.slice(1).join(' ') || null };
}

export function formatSmsArrival(stopName: string, shuttleId: string, minutes: number): string {
  return `PUG: ${shuttleId} to ${stopName} in ${Math.max(0, minutes)} min.`;
}

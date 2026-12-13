export function parsePickupCode(value: string): string | null {
  const code = value.trim();
  const prefix = 'pugshuttle://board/';
  const pickupId = code.toLowerCase().startsWith(prefix) ? code.slice(prefix.length) : code;
  return /^[A-Za-z0-9][A-Za-z0-9_-]{2,127}$/.test(pickupId) ? pickupId : null;
}

export async function checkInWithPickupCode(value: string) {
  const pickupId = parsePickupCode(value);
  if (!pickupId) throw new Error('Enter a valid shuttle boarding QR payload or pickup code.');
  const { api } = await import('./api');
  return api.markPickupBoarded(pickupId);
}

import type { UserRole } from './types';

export function canAccessRole(role: UserRole, allowed: UserRole[]): boolean {
  return allowed.includes(role);
}

export function canUseDriverControls(role: UserRole): boolean {
  return role === 'driver';
}

export function canUseAdminAnalytics(role: UserRole): boolean {
  return role === 'admin';
}

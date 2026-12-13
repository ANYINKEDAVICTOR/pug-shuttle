export type FavoriteShortcutLabel = 'Home' | 'Class' | 'Favorite' | null;

export function favoriteShortcutLabel(favoriteStopIds: string[], stopId: string): FavoriteShortcutLabel {
  const index = favoriteStopIds.indexOf(stopId);
  if (index < 0) return null;
  if (index === 0) return 'Home';
  if (index === 1) return 'Class';
  return 'Favorite';
}

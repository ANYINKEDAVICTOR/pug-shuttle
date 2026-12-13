import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'pug-shuttle.favorite-stops.v1';
const SHORTCUTS_KEY = 'pug-shuttle.favorite-shortcuts.v1';

export interface FavoriteShortcuts {
  homeStopId: string | null;
  classStopId: string | null;
}

export async function getFavoriteStops(): Promise<string[]> {
  const value = await AsyncStorage.getItem(KEY);
  if (!value) return [];
  const parsed = JSON.parse(value) as unknown;
  return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
}

export async function setFavoriteStops(stopIds: string[]): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify([...new Set(stopIds)]));
}

export async function getFavoriteShortcuts(): Promise<FavoriteShortcuts> {
  const saved = await AsyncStorage.getItem(SHORTCUTS_KEY);
  if (saved) {
    const parsed = JSON.parse(saved) as Partial<FavoriteShortcuts>;
    return {
      homeStopId: typeof parsed.homeStopId === 'string' ? parsed.homeStopId : null,
      classStopId: typeof parsed.classStopId === 'string' ? parsed.classStopId : null,
    };
  }
  const legacy = await getFavoriteStops();
  return { homeStopId: legacy[0] ?? null, classStopId: legacy[1] ?? null };
}

export async function setFavoriteShortcuts(shortcuts: FavoriteShortcuts): Promise<void> {
  await AsyncStorage.setItem(SHORTCUTS_KEY, JSON.stringify(shortcuts));
}

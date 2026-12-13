export type Locale = 'en' | 'tw';

const strings = {
  en: {
    nextShuttle: 'Next shuttle',
    lastShuttle: 'Last shuttle',
    favorites: 'Favorite stops',
    offline: 'Offline - showing last known data',
    report: 'Report a problem',
  },
  tw: {
    nextShuttle: 'Boda a edi so',
    lastShuttle: 'Boda a etwa to',
    favorites: 'Gyinabea a wopɛ',
    offline: 'Nkitahodi nni hɔ - kyerɛ data a etwa to',
    report: 'Bɔ amanneɛ',
  },
} as const;

export function translate(locale: Locale, key: keyof typeof strings.en): string {
  return strings[locale][key];
}

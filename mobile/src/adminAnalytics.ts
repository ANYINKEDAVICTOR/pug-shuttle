import { FEATURES } from './config';
import type { AdminAnalytics } from './types';

const categories: AdminAnalytics['reportsByCategory'][number]['category'][] = [
  'bus_late', 'overcrowded', 'driver_issue', 'lost_item', 'other',
];

export const mockAdminAnalytics: AdminAnalytics = {
  demandByStopHour: [
    { stopId: 'stop-university-hostel', stopName: 'University Hostel', hour: 7, count: 18 },
    { stopId: 'stop-main-campus', stopName: 'Main Campus', hour: 16, count: 14 },
    { stopId: 'stop-junction-b', stopName: 'Junction B', hour: 8, count: 9 },
  ],
  averageWaitMinutes: 8,
  averageRating: 4.6,
  ratingCount: 24,
  reportsByCategory: categories.map((category, index) => ({ category, count: [4, 3, 2, 1, 1][index] ?? 0 })),
  totalReports: 11,
  generatedAt: new Date().toISOString(),
};

export function loadAdminAnalytics(): Promise<AdminAnalytics> {
  return FEATURES.ADMIN_ANALYTICS_MOCK
    ? Promise.resolve(mockAdminAnalytics)
    : import('./api').then(({ api }) => api.adminAnalytics());
}

function csvCell(value: string | number): string {
  return `"${String(value).replace(/"/g, '""')}"`;
}

export function adminAnalyticsToCsv(analytics: AdminAnalytics): string {
  const rows: (string | number)[][] = [
    ['Metric', 'Value'],
    ['Average wait minutes', analytics.averageWaitMinutes ?? 'Unavailable'],
    ['Average ride rating', analytics.averageRating ?? 'No ratings'],
    ['Rating count', analytics.ratingCount],
    ['Total reports', analytics.totalReports],
    [],
    ['Demand by stop and hour'],
    ['Stop', 'Hour (Africa/Accra)', 'Requests'],
    ...analytics.demandByStopHour.map((item) => [
      item.stopName,
      `${String(item.hour).padStart(2, '0')}:00`,
      item.count,
    ]),
    [],
    ['Reports by category', 'Count'],
    ...analytics.reportsByCategory.map((item) => [item.category, item.count]),
  ];
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
}

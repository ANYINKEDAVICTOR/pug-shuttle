import { FEATURES } from './config';

export interface ServiceAlert {
  id: string;
  title: string;
  message: string;
  tone: 'delay' | 'weather' | 'holiday' | 'breakdown';
  dismissible: true;
}

export async function getMockAlerts(): Promise<ServiceAlert[]> {
  if (!FEATURES.ALERTS_MOCK) return [];
  return [
    {
      id: 'exam-service',
      title: 'Exams week service',
      message: 'Allow extra waiting time around Main Campus during examination periods.',
      tone: 'delay',
      dismissible: true,
    },
  ];
}

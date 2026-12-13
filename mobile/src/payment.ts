export type PaymentProvider = 'MTN_MOMO' | 'TELECEL_CASH';

export interface MockPaymentResult {
  status: 'mock_approved';
  provider: PaymentProvider;
  reference: string;
}

export async function mockPayment(provider: PaymentProvider): Promise<MockPaymentResult> {
  return {
    status: 'mock_approved',
    provider,
    reference: `PUG-MOCK-${provider}-${Date.now()}`,
  };
}

import { jest } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import crypto from 'crypto';
import { PaymentsService } from '../src/modules/payments/payments.service.js';

describe('PaymentsService (Razorpay Signature & Webhook Idempotency)', () => {
  const secret = 'rzp_test_secret_123456';
  const webhookSecret = 'whsec_test_123456';

  const mockPrisma: any = {
    payment: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    order: { update: jest.fn() },
    $transaction: jest.fn((cb: any) => cb(mockPrisma)),
  };
  const mockInventory: any = {
    commitReservedStock: jest.fn(),
    releaseStock: jest.fn(),
  };
  const mockNotif: any = { enqueue: jest.fn() };
  const config = {
    get: (k: string) => {
      if (k === 'razorpay.keySecret') return secret;
      if (k === 'razorpay.webhookSecret') return webhookSecret;
      return '';
    },
  } as unknown as ConfigService;

  const service = new PaymentsService(
    mockPrisma,
    config,
    mockInventory,
    mockNotif,
  );

  beforeEach(() => jest.clearAllMocks());

  it('verifies valid Razorpay HMAC-SHA256 signature', async () => {
    const orderId = 'order-uuid-1';
    const rpOrderId = 'order_rp_1';
    const rpPayId = 'pay_rp_1';
    const sig = crypto
      .createHmac('sha256', secret)
      .update(`${rpOrderId}|${rpPayId}`)
      .digest('hex');

    mockPrisma.payment.findFirst.mockResolvedValue({
      id: 'pay-1',
      orderId,
      status: 'PENDING',
      order: {
        orderNumber: 'YSS-001',
        customerEmail: 'a@b.com',
        totalAmount: 999,
        items: [{ productId: 'p1', quantity: 1 }],
      },
    });

    const res = await service.verifyPayment({
      orderId,
      razorpay_order_id: rpOrderId,
      razorpay_payment_id: rpPayId,
      razorpay_signature: sig,
    });

    expect(res.verified).toBe(true);
    expect(mockPrisma.payment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'CAPTURED' }),
      }),
    );
  });

  it('rejects tampered payment signature', async () => {
    mockPrisma.payment.findFirst.mockResolvedValue({
      id: 'pay-1',
      orderId: 'o-1',
      status: 'PENDING',
      order: { orderNumber: 'YSS-001', items: [] },
    });

    await expect(
      service.verifyPayment({
        orderId: 'o-1',
        razorpay_order_id: 'order_rp_1',
        razorpay_payment_id: 'pay_rp_1',
        razorpay_signature: 'tampered_signature_000000',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('handles duplicate Razorpay webhook events idempotently', async () => {
    const body = Buffer.from(
      JSON.stringify({
        event: 'payment.captured',
        payload: { payment: { entity: { id: 'pay_1', order_id: 'order_rp_1' } } },
      }),
    );
    const sig = crypto
      .createHmac('sha256', webhookSecret)
      .update(body)
      .digest('hex');

    mockPrisma.payment.findUnique.mockResolvedValue({
      id: 'pay-1',
      orderId: 'o-1',
      status: 'CAPTURED',
      webhookEventIds: ['evt_123'],
      order: { items: [] },
    });

    const res = await service.handleWebhook(body, sig, 'evt_123');
    expect(res).toEqual({ received: true, duplicate: true });
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });
});

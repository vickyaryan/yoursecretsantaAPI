import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import crypto from 'crypto';
import Razorpay from 'razorpay';
import { PrismaService } from '../../database/prisma.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly inventoryService: InventoryService,
    private readonly notifications: NotificationsService,
  ) {}

  private getRazorpayClient() {
    const keyId = this.config.get<string>('razorpay.keyId');
    const keySecret = this.config.get<string>('razorpay.keySecret');
    if (!keyId || !keySecret) {
      throw new ServiceUnavailableException('Razorpay credentials are not configured');
    }
    return {
      client: new Razorpay({ key_id: keyId, key_secret: keySecret }),
      keyId,
      keySecret,
    };
  }

  async createOrder(orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { payments: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.paymentMethod !== 'RAZORPAY') {
      throw new BadRequestException('Order is not configured for Razorpay payment');
    }

    const { client, keyId } = this.getRazorpayClient();
    const amountPaise = Math.round(Number(order.totalAmount) * 100);
    const rpOrder = await client.orders.create({
      amount: amountPaise,
      currency: 'INR',
      receipt: order.orderNumber,
    });

    await this.prisma.payment.updateMany({
      where: { orderId: order.id },
      data: { razorpayOrderId: rpOrder.id },
    });

    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      razorpayOrderId: rpOrder.id,
      amount: amountPaise,
      currency: 'INR',
      keyId,
    };
  }

  async verifyPayment(dto: {
    orderId: string;
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
  }) {
    const keySecret = this.config.get<string>('razorpay.keySecret');
    if (!keySecret) {
      throw new ServiceUnavailableException('Razorpay secret not configured');
    }

    const payment = await this.prisma.payment.findFirst({
      where: { orderId: dto.orderId, razorpayOrderId: dto.razorpay_order_id },
      include: { order: { include: { items: true } } },
    });
    if (!payment) throw new NotFoundException('Payment record not found');

    if (payment.status === 'CAPTURED') {
      return { verified: true, orderNumber: payment.order.orderNumber };
    }

    const expected = crypto
      .createHmac('sha256', keySecret)
      .update(`${dto.razorpay_order_id}|${dto.razorpay_payment_id}`)
      .digest('hex');

    const expectedBuf = Buffer.from(expected, 'utf8');
    const receivedBuf = Buffer.from(dto.razorpay_signature, 'utf8');
    const valid =
      expectedBuf.length === receivedBuf.length &&
      crypto.timingSafeEqual(expectedBuf, receivedBuf);

    if (!valid) {
      await this.prisma.payment.update({
        where: { id: payment.id },
        data: { status: 'FAILED', failureReason: 'Signature mismatch' },
      });
      throw new BadRequestException('Invalid Razorpay payment signature');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: 'CAPTURED',
          razorpayPaymentId: dto.razorpay_payment_id,
          razorpaySignature: dto.razorpay_signature,
        },
      });
      await tx.order.update({
        where: { id: payment.orderId },
        data: { status: 'CONFIRMED' },
      });
      for (const item of payment.order.items) {
        await this.inventoryService.commitReservedStock(
          tx,
          item.productId,
          item.quantity,
          payment.orderId,
        );
      }
    });

    void this.notifications.enqueue({
      userId: payment.order.userId || undefined,
      channel: 'EMAIL',
      recipient: payment.order.customerEmail,
      subject: `Payment Confirmed for ${payment.order.orderNumber}`,
      body: `We received your payment of ₹${payment.order.totalAmount}.`,
    });

    return { verified: true, orderNumber: payment.order.orderNumber };
  }

  async handleWebhook(
    rawBody: Buffer,
    signature: string,
    eventId?: string,
  ) {
    const webhookSecret = this.config.get<string>('razorpay.webhookSecret');
    if (!webhookSecret) {
      throw new ServiceUnavailableException('Razorpay webhook secret not configured');
    }

    const expected = crypto
      .createHmac('sha256', webhookSecret)
      .update(rawBody)
      .digest('hex');

    const expectedBuf = Buffer.from(expected, 'utf8');
    const receivedBuf = Buffer.from(signature || '', 'utf8');
    if (
      expectedBuf.length !== receivedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, receivedBuf)
    ) {
      throw new BadRequestException('Invalid webhook signature');
    }

    const payload = JSON.parse(rawBody.toString('utf8')) as {
      event: string;
      payload?: {
        payment?: {
          entity?: {
            id: string;
            order_id: string;
            error_description?: string;
          };
        };
      };
    };

    const rpOrderId = payload.payload?.payment?.entity?.order_id;
    const rpPaymentId = payload.payload?.payment?.entity?.id;
    if (!rpOrderId) return { received: true };

    const payment = await this.prisma.payment.findFirst({
      where: { razorpayOrderId: rpOrderId },
      include: { order: { include: { items: true } } },
    });
    if (!payment) return { received: true };

    // Idempotent duplicate webhook protection
    if (eventId && payment.webhookEventIds.includes(eventId)) {
      return { received: true, duplicate: true };
    }

    if (payload.event === 'payment.captured' && payment.status !== 'CAPTURED') {
      await this.prisma.$transaction(async (tx) => {
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            status: 'CAPTURED',
            razorpayPaymentId: rpPaymentId,
            webhookEventIds: eventId
              ? { push: eventId }
              : payment.webhookEventIds,
          },
        });
        await tx.order.update({
          where: { id: payment.orderId },
          data: { status: 'CONFIRMED' },
        });
        for (const item of payment.order.items) {
          await this.inventoryService.commitReservedStock(
            tx,
            item.productId,
            item.quantity,
            payment.orderId,
          );
        }
      });
    } else if (payload.event === 'payment.failed' && payment.status === 'PENDING') {
      await this.prisma.$transaction(async (tx) => {
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            status: 'FAILED',
            failureReason:
              payload.payload?.payment?.entity?.error_description || 'Payment failed',
            webhookEventIds: eventId
              ? { push: eventId }
              : payment.webhookEventIds,
          },
        });
        await tx.order.update({
          where: { id: payment.orderId },
          data: { status: 'CANCELLED' },
        });
        for (const item of payment.order.items) {
          await this.inventoryService.releaseStock(
            tx,
            item.productId,
            item.quantity,
            payment.orderId,
          );
        }
      });
    }

    return { received: true };
  }

  private getCashfreeConfig() {
    const appId =
      this.config.get<string>('cashfree.appId') || process.env.CASHFREE_APP_ID || '';
    const secretKey =
      this.config.get<string>('cashfree.secretKey') ||
      process.env.CASHFREE_SECRET_KEY ||
      '';
    const env = (
      this.config.get<string>('cashfree.env') ||
      process.env.CASHFREE_ENV ||
      'PRODUCTION'
    ).toUpperCase();
    if (!appId || !secretKey) {
      throw new ServiceUnavailableException('Cashfree credentials are not configured');
    }
    const baseUrl =
      env === 'SANDBOX' || env === 'TEST'
        ? 'https://sandbox.cashfree.com/pg'
        : 'https://api.cashfree.com/pg';
    return {
      appId,
      secretKey,
      environment: env === 'SANDBOX' || env === 'TEST' ? 'sandbox' : 'production',
      baseUrl,
    };
  }

  private async markPaymentCaptured(
    paymentId: string,
    gatewayPaymentId: string,
    gatewaySignature?: string,
  ) {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: { order: { include: { items: true } } },
    });
    if (!payment) throw new NotFoundException('Payment record not found');
    if (payment.status === 'CAPTURED') {
      return { verified: true, orderNumber: payment.order.orderNumber };
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: 'CAPTURED',
          razorpayPaymentId: gatewayPaymentId,
          ...(gatewaySignature ? { razorpaySignature: gatewaySignature } : {}),
        },
      });
      await tx.order.update({
        where: { id: payment.orderId },
        data: { status: 'CONFIRMED' },
      });
      for (const item of payment.order.items) {
        await this.inventoryService.commitReservedStock(
          tx,
          item.productId,
          item.quantity,
          payment.orderId,
        );
      }
    });

    const isCodAdvance = payment.order.paymentMethod === 'COD';
    const remainingCod = Math.max(
      0,
      Number(payment.order.totalAmount) - Number(payment.amount),
    );
    await this.notifications
      .sendEmailNow({
        userId: payment.order.userId || undefined,
        to: payment.order.customerEmail,
        subject: `Order Confirmed — ${payment.order.orderNumber}`,
        text: isCodAdvance
          ? `Hi ${payment.order.customerName},\n\nWe received your ₹${payment.amount} COD advance payment for order ${payment.order.orderNumber}. Your order is confirmed!\n\nRemaining payable on delivery: ₹${remainingCod}\nTotal Order Value: ₹${payment.order.totalAmount}\n\nWarm regards,\nYourSecretSanta`
          : `Hi ${payment.order.customerName},\n\nWe received your online payment of ₹${payment.order.totalAmount} for order ${payment.order.orderNumber}. Your order is confirmed!\n\nWarm regards,\nYourSecretSanta`,
      })
      .catch(() => {});

    return { verified: true, orderNumber: payment.order.orderNumber };
  }

  async createCashfreeOrder(orderId: string, returnUrl?: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { payments: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (
      order.paymentMethod !== 'CASHFREE' &&
      order.paymentMethod !== 'RAZORPAY' &&
      order.paymentMethod !== 'COD'
    ) {
      throw new BadRequestException('Order is not configured for Cashfree payment');
    }

    const payableNow =
      order.paymentMethod === 'COD'
        ? Math.min(99, Number(order.totalAmount))
        : Number(order.totalAmount);

    const { appId, secretKey, environment, baseUrl } = this.getCashfreeConfig();
    const siteUrl = (
      process.env.NEXT_PUBLIC_SITE_URL || 'https://yoursecretsanta1.vercel.app'
    ).replace(/\/+$/, '');
    const digits = (order.customerPhone || '').replace(/\D/g, '');
    const phone = digits.length >= 10 ? digits.slice(-10) : '9999999999';

    const res = await fetch(`${baseUrl}/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-version': '2023-08-01',
        'x-client-id': appId,
        'x-client-secret': secretKey,
      },
      body: JSON.stringify({
        order_id: order.orderNumber,
        order_amount: Number(payableNow.toFixed(2)),
        order_currency: 'INR',
        customer_details: {
          customer_id: (order.userId || order.id).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 45),
          customer_name: order.customerName || 'Customer',
          customer_email: order.customerEmail,
          customer_phone: phone,
        },
        order_meta: {
          return_url:
            returnUrl ||
            `${siteUrl}/checkout?cf_order_id=${encodeURIComponent(order.id)}&order_no=${encodeURIComponent(order.orderNumber)}`,
        },
      }),
    });

    const data = (await res.json()) as {
      cf_order_id?: string | number;
      order_id?: string;
      payment_session_id?: string;
      message?: string;
    };
    if (!res.ok || !data.payment_session_id) {
      throw new BadRequestException(data.message || 'Failed to initialize Cashfree order');
    }

    await this.prisma.payment.updateMany({
      where: { orderId: order.id },
      data: { razorpayOrderId: String(data.order_id || order.orderNumber) },
    });

    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      cashfreeOrderId: data.order_id || order.orderNumber,
      cfOrderId: data.cf_order_id ? String(data.cf_order_id) : undefined,
      paymentSessionId: data.payment_session_id,
      amount: payableNow,
      currency: 'INR',
      environment,
    };
  }

  async verifyCashfreePayment(orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { payments: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    const payment = order.payments[0];
    if (!payment) throw new NotFoundException('Payment record not found');
    if (payment.status === 'CAPTURED') {
      return { verified: true, orderNumber: order.orderNumber };
    }

    const { appId, secretKey, baseUrl } = this.getCashfreeConfig();
    const res = await fetch(
      `${baseUrl}/orders/${encodeURIComponent(order.orderNumber)}/payments`,
      {
        headers: {
          'x-api-version': '2023-08-01',
          'x-client-id': appId,
          'x-client-secret': secretKey,
        },
      },
    );
    const payments = (await res.json()) as Array<{
      cf_payment_id?: string | number;
      payment_status?: string;
      payment_message?: string;
    }>;
    if (!res.ok || !Array.isArray(payments)) {
      throw new BadRequestException('Unable to verify Cashfree payment status');
    }

    const successTx = payments.find((p) => p.payment_status === 'SUCCESS');
    if (!successTx) {
      const latest = payments[0];
      throw new BadRequestException(
        latest?.payment_message || 'Payment not completed yet',
      );
    }

    return this.markPaymentCaptured(
      payment.id,
      String(successTx.cf_payment_id || order.orderNumber),
    );
  }

  async handleCashfreeWebhook(
    rawBody: Buffer,
    signature: string,
    timestamp: string,
  ) {
    const { secretKey } = this.getCashfreeConfig();
    const expected = crypto
      .createHmac('sha256', secretKey)
      .update(`${timestamp || ''}${rawBody.toString('utf8')}`)
      .digest('base64');

    const expectedBuf = Buffer.from(expected, 'utf8');
    const receivedBuf = Buffer.from(signature || '', 'utf8');
    if (
      expectedBuf.length !== receivedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, receivedBuf)
    ) {
      throw new BadRequestException('Invalid Cashfree webhook signature');
    }

    const payload = JSON.parse(rawBody.toString('utf8')) as {
      type?: string;
      data?: {
        order?: { order_id?: string };
        payment?: { cf_payment_id?: string | number; payment_status?: string };
      };
    };

    const orderNo = payload.data?.order?.order_id;
    const status = payload.data?.payment?.payment_status;
    if (orderNo && status === 'SUCCESS') {
      const order = await this.prisma.order.findUnique({
        where: { orderNumber: orderNo },
        include: { payments: true },
      });
      if (order?.payments[0]) {
        await this.markPaymentCaptured(
          order.payments[0].id,
          String(payload.data?.payment?.cf_payment_id || orderNo),
        );
      }
    }

    return { received: true };
  }

  async findById(id: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { id },
      include: { order: { select: { orderNumber: true, status: true, userId: true } } },
    });
    if (!payment) throw new NotFoundException('Payment not found');
    return payment;
  }

  async refundPayment(paymentId: string, amountInr?: number) {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment || !payment.razorpayPaymentId) {
      throw new NotFoundException('Captured Razorpay payment not found');
    }
    const { client } = this.getRazorpayClient();
    const refundAmount = amountInr ?? Number(payment.amount);
    await client.payments.refund(payment.razorpayPaymentId, {
      amount: Math.round(refundAmount * 100),
    });

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.payment.update({
        where: { id: paymentId },
        data: {
          status: refundAmount >= Number(payment.amount) ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
          refundedAmount: { increment: refundAmount },
        },
      });
      await tx.order.update({
        where: { id: payment.orderId },
        data: { status: 'REFUNDED' },
      });
      return updated;
    });
  }
}

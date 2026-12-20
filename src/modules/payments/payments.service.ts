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

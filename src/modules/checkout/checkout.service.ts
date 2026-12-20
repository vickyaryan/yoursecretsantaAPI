import { NOT_DELETED } from '../../common/utils/prisma-filters.js';
import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { CouponsService } from '../coupons/coupons.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { ShippingService } from '../shipping/shipping.service.js';
import type { CheckoutDto } from './dto/checkout.dto.js';

@Injectable()
export class CheckoutService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventoryService: InventoryService,
    private readonly couponsService: CouponsService,
    private readonly shippingService: ShippingService,
    private readonly notifications: NotificationsService,
  ) {}

  private generateOrderNumber(): string {
    const d = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const rand = Math.random().toString(36).substring(2, 7).toUpperCase();
    return `YSS-${d}-${rand}`;
  }

  async validate(dto: CheckoutDto, userId?: string) {
    if (!dto.items.length) {
      throw new BadRequestException('Cart items are required');
    }
    const productIds = [...new Set(dto.items.map((i) => i.productId))];
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds }, AND: [NOT_DELETED], status: 'ACTIVE' },
      include: { inventory: true, categories: true },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));
    let subtotal = 0;
    const categoryIds: string[] = [];

    for (const item of dto.items) {
      const prod = productMap.get(item.productId);
      if (!prod) throw new BadRequestException('One or more products are unavailable');
      if ((prod.inventory?.quantityAvailable ?? 0) < item.quantity) {
        throw new BadRequestException(`Insufficient stock for ${prod.name}`);
      }
      categoryIds.push(...prod.categories.map((c) => c.categoryId));
      subtotal += Number(prod.price) * item.quantity;
    }

    let discountAmount = 0;
    if (dto.couponCode) {
      const res = await this.couponsService.validateCoupon(
        dto.couponCode,
        subtotal,
        userId,
        productIds,
        categoryIds,
      );
      discountAmount = res.discountAmount;
    }

    const discountedSubtotal = Math.max(0, subtotal - discountAmount);
    const shippingCost = this.shippingService.calculateShippingCost(discountedSubtotal);
    return {
      valid: true,
      subtotal,
      discountAmount,
      shippingCost,
      totalAmount: discountedSubtotal + shippingCost,
    };
  }

  async checkout(dto: CheckoutDto, userId?: string) {
    if (!dto.items.length) {
      throw new BadRequestException('Cart items are required');
    }

    if (dto.idempotencyKey) {
      const existing = await this.prisma.order.findFirst({
        where: { idempotencyKey: dto.idempotencyKey },
        include: { items: true, payments: true },
      });
      if (existing) return existing;
    }

    if (dto.paymentMethod === 'COD') {
      const codSetting = await this.prisma.siteSetting.findUnique({
        where: { key: 'cod_enabled' },
      });
      if (codSetting?.value === 'false') {
        throw new BadRequestException('Cash on Delivery is currently disabled');
      }
    }

    const productIds = [...new Set(dto.items.map((i) => i.productId))];
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds }, AND: [NOT_DELETED], status: 'ACTIVE' },
      include: { variants: true, categories: true },
    });

    const productMap = new Map(products.map((p) => [p.id, p]));
    let subtotal = 0;
    const categoryIds: string[] = [];
    const orderItems: {
      productId: string;
      productName: string;
      productSlug: string;
      sku: string;
      variantLabel: string | null;
      quantity: number;
      unitPrice: number;
      totalPrice: number;
    }[] = [];

    for (const item of dto.items) {
      const prod = productMap.get(item.productId);
      if (!prod) {
        throw new BadRequestException('One or more products are unavailable');
      }
      categoryIds.push(...prod.categories.map((c) => c.categoryId));

      let unitPrice = Number(prod.price);
      let sku = prod.sku;
      let variantLabel: string | null = null;

      if (item.variantId) {
        const variant = prod.variants.find((v) => v.id === item.variantId);
        if (!variant) {
          throw new BadRequestException(`Invalid variant for ${prod.name}`);
        }
        unitPrice += Number(variant.priceDelta);
        sku = variant.sku;
        variantLabel = `${variant.name}: ${variant.value}`;
      }

      const totalPrice = unitPrice * item.quantity;
      subtotal += totalPrice;
      orderItems.push({
        productId: prod.id,
        productName: prod.name,
        productSlug: prod.slug,
        sku,
        variantLabel,
        quantity: item.quantity,
        unitPrice,
        totalPrice,
      });
    }

    let discountAmount = 0;
    let couponId: string | null = null;
    let couponCode: string | null = null;
    if (dto.couponCode) {
      const res = await this.couponsService.validateCoupon(
        dto.couponCode,
        subtotal,
        userId,
        productIds,
        categoryIds,
      );
      discountAmount = res.discountAmount;
      couponId = res.couponId;
      couponCode = res.code;
    }

    const discountedSubtotal = Math.max(0, subtotal - discountAmount);
    const shippingCost = this.shippingService.calculateShippingCost(discountedSubtotal);
    const totalAmount = discountedSubtotal + shippingCost;
    const orderNumber = this.generateOrderNumber();

    const normalizedEmail = dto.customerEmail.toLowerCase().trim();
    let resolvedUserId = userId || null;

    if (!resolvedUserId) {
      const existingUser = await this.prisma.user.findUnique({
        where: { email: normalizedEmail },
        select: { id: true },
      });
      if (existingUser) {
        resolvedUserId = existingUser.id;
      } else {
        const customerRole = await this.prisma.role.findUnique({
          where: { name: 'CUSTOMER' },
          select: { id: true },
        });
        if (customerRole) {
          const autoUser = await this.prisma.user.create({
            data: {
              name: dto.customerName.trim(),
              email: normalizedEmail,
              phone: dto.customerPhone,
              roleId: customerRole.id,
            },
            select: { id: true },
          });
          resolvedUserId = autoUser.id;
        }
      }
    }

    const order = await this.prisma.$transaction(async (tx) => {
      const created = await tx.order.create({
        data: {
          orderNumber,
          idempotencyKey: dto.idempotencyKey || null,
          userId: resolvedUserId,
          customerName: dto.customerName,
          customerEmail: normalizedEmail,
          customerPhone: dto.customerPhone,
          shippingAddress: dto.shippingAddress as unknown as object,
          subtotal,
          discountAmount,
          shippingCost,
          taxAmount: 0,
          totalAmount,
          couponCode,
          status: dto.paymentMethod === 'COD' ? 'CONFIRMED' : 'PENDING',
          paymentMethod: dto.paymentMethod,
          notes: dto.notes || null,
          items: { create: orderItems },
          payments: {
            create: {
              method: dto.paymentMethod,
              status: 'PENDING',
              amount: totalAmount,
              currency: 'INR',
            },
          },
        },
        include: { items: true, payments: true },
      });

      for (const item of orderItems) {
        await this.inventoryService.reserveStock(
          tx,
          item.productId,
          item.quantity,
          created.id,
        );
        if (dto.paymentMethod === 'COD') {
          await this.inventoryService.commitReservedStock(
            tx,
            item.productId,
            item.quantity,
            created.id,
          );
        }
      }

      if (couponId && userId) {
        await tx.coupon.update({
          where: { id: couponId },
          data: { usedCount: { increment: 1 } },
        });
        await tx.couponUsage.create({
          data: { couponId, userId, orderId: created.id },
        });
      }

      return created;
    });

    // Send real order confirmation email with ordered items
    const itemsText = orderItems
      .map(
        (i) =>
          `- ${i.productName}${i.variantLabel ? ` (${i.variantLabel})` : ''} x ${i.quantity} = ₹${i.totalPrice}`,
      )
      .join('\n');
    const itemsHtml = orderItems
      .map(
        (i) =>
          `<tr><td style="padding:8px 0;border-bottom:1px solid #eee;">${i.productName}${i.variantLabel ? ` (${i.variantLabel})` : ''} × ${i.quantity}</td><td style="padding:8px 0;border-bottom:1px solid #eee;text-align:right;font-weight:bold;">₹${i.totalPrice}</td></tr>`,
      )
      .join('');

    const addrLine = `${dto.shippingAddress.line1}, ${dto.shippingAddress.city}, ${dto.shippingAddress.state} - ${dto.shippingAddress.pincode}`;
    const emailText = `Hi ${dto.customerName},\n\nYour order ${order.orderNumber} has been placed successfully!\n\nItems Ordered:\n${itemsText}\n\nSubtotal: ₹${subtotal}\nDiscount: -₹${discountAmount}\nShipping: ₹${shippingCost}\nTotal Payable: ₹${totalAmount}\nPayment Method: ${dto.paymentMethod}\nShipping Address: ${addrLine}\n\nThank you for shopping with YourSecretSanta!`;
    const emailHtml = `<div style="font-family:sans-serif;max-width:560px;margin:auto;padding:24px;border:1px solid #e6dfd5;border-radius:16px;"><h2 style="color:#6B1D2F;margin-top:0;">Order Confirmed — ${order.orderNumber}</h2><p>Hi ${dto.customerName},</p><p>Thank you for your order! Here are your order details:</p><table style="width:100%;border-collapse:collapse;margin:16px 0;">${itemsHtml}</table><p style="margin:4px 0;">Subtotal: <strong>₹${subtotal}</strong></p>${discountAmount > 0 ? `<p style="margin:4px 0;color:#15803d;">Discount: <strong>-₹${discountAmount}</strong></p>` : ''}<p style="margin:4px 0;">Shipping: <strong>${shippingCost === 0 ? 'FREE' : `₹${shippingCost}`}</strong></p><p style="font-size:18px;color:#6B1D2F;margin:12px 0;">Total Payable: <strong>₹${totalAmount}</strong> (${dto.paymentMethod})</p><p style="font-size:13px;color:#555;">Delivery Address: ${addrLine}</p></div>`;

    void this.notifications.sendEmailNow({
      userId: resolvedUserId || undefined,
      to: normalizedEmail,
      subject: `Order ${order.orderNumber} Confirmed — YourSecretSanta`,
      text: emailText,
      html: emailHtml,
    });

    return order;
  }
}

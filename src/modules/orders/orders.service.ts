import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { OrderStatus } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service.js';
import { InventoryService } from '../inventory/inventory.service.js';

const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PROCESSING', 'PACKED', 'CANCELLED'],
  PROCESSING: ['PACKED', 'CANCELLED'],
  PACKED: ['SHIPPED', 'CANCELLED'],
  SHIPPED: ['OUT_FOR_DELIVERY', 'DELIVERED', 'RETURN_REQUESTED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'RETURN_REQUESTED'],
  DELIVERED: ['RETURN_REQUESTED', 'REFUNDED'],
  CANCELLED: ['REFUNDED'],
  RETURN_REQUESTED: ['RETURNED', 'REFUNDED'],
  RETURNED: ['REFUNDED'],
  REFUNDED: [],
};

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventoryService: InventoryService,
  ) {}

  findUserOrders(userId: string) {
    return this.prisma.order.findMany({
      where: { userId },
      include: { items: true, payments: true, shipment: true, refunds: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findById(id: string, userId: string, role: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: { items: true, payments: true, shipment: true, refunds: true },
    });
    if (!order) throw new NotFoundException('Order not found');

    const isAdmin = ['SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER'].includes(role);
    if (!isAdmin && order.userId !== userId) {
      throw new ForbiddenException('You cannot access another customer order');
    }
    return order;
  }

  async cancelOrder(id: string, userId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: { items: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.userId !== userId) {
      throw new ForbiddenException('You cannot cancel another customer order');
    }
    if (!['PENDING', 'CONFIRMED'].includes(order.status)) {
      throw new BadRequestException('Order can no longer be cancelled');
    }

    return this.prisma.$transaction(async (tx) => {
      for (const item of order.items) {
        await this.inventoryService.releaseStock(
          tx,
          item.productId,
          item.quantity,
          order.id,
        );
      }
      return tx.order.update({
        where: { id },
        data: { status: 'CANCELLED' },
      });
    });
  }

  async updateStatus(id: string, status: OrderStatus) {
    const order = await this.prisma.order.findUnique({ where: { id } });
    if (!order) throw new NotFoundException('Order not found');

    const allowed = ALLOWED_TRANSITIONS[order.status] || [];
    if (order.status !== status && !allowed.includes(status)) {
      throw new BadRequestException(
        `Invalid state transition from ${order.status} to ${status}`,
      );
    }

    return this.prisma.order.update({
      where: { id },
      data: { status },
    });
  }
}

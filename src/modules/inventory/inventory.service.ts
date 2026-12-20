import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service.js';

@Injectable()
export class InventoryService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Atomically reserves stock inside an active Prisma transaction to prevent overselling.
   */
  async reserveStock(
    tx: Prisma.TransactionClient,
    productId: string,
    quantity: number,
    referenceId: string,
  ) {
    const updated = await tx.inventory.updateMany({
      where: {
        productId,
        quantityAvailable: { gte: quantity },
      },
      data: {
        quantityAvailable: { decrement: quantity },
        quantityReserved: { increment: quantity },
      },
    });

    if (updated.count === 0) {
      throw new ConflictException(
        `Insufficient stock available for product ${productId}`,
      );
    }

    const inv = await tx.inventory.findUnique({ where: { productId } });
    if (inv) {
      await tx.inventoryTransaction.create({
        data: {
          inventoryId: inv.id,
          type: 'RESERVE',
          quantity,
          referenceId,
          note: 'Reserved during checkout',
        },
      });
    }
  }

  async releaseStock(
    tx: Prisma.TransactionClient,
    productId: string,
    quantity: number,
    referenceId: string,
  ) {
    const inv = await tx.inventory.findUnique({ where: { productId } });
    if (!inv || inv.quantityReserved < quantity) return;

    await tx.inventory.update({
      where: { id: inv.id },
      data: {
        quantityAvailable: { increment: quantity },
        quantityReserved: { decrement: quantity },
      },
    });

    await tx.inventoryTransaction.create({
      data: {
        inventoryId: inv.id,
        type: 'RELEASE',
        quantity,
        referenceId,
        note: 'Released due to failed/cancelled order',
      },
    });
  }

  async commitReservedStock(
    tx: Prisma.TransactionClient,
    productId: string,
    quantity: number,
    referenceId: string,
  ) {
    const inv = await tx.inventory.findUnique({ where: { productId } });
    if (!inv) return;

    const decrementReserved = Math.min(inv.quantityReserved, quantity);
    await tx.inventory.update({
      where: { id: inv.id },
      data: { quantityReserved: { decrement: decrementReserved } },
    });

    await tx.inventoryTransaction.create({
      data: {
        inventoryId: inv.id,
        type: 'DEDUCT',
        quantity,
        referenceId,
        note: 'Committed on payment/order confirmation',
      },
    });
  }

  async adjustStock(productId: string, delta: number, note?: string) {
    return this.prisma.$transaction(async (tx) => {
      const inv = await tx.inventory.findUnique({ where: { productId } });
      if (!inv) throw new NotFoundException('Inventory record not found');
      if (inv.quantityAvailable + delta < 0) {
        throw new BadRequestException('Resulting stock cannot be negative');
      }
      const updated = await tx.inventory.update({
        where: { id: inv.id },
        data: { quantityAvailable: { increment: delta } },
      });
      await tx.inventoryTransaction.create({
        data: {
          inventoryId: inv.id,
          type: delta >= 0 ? 'RESTOCK' : 'ADJUSTMENT',
          quantity: Math.abs(delta),
          note: note || 'Manual inventory adjustment',
        },
      });
      return updated;
    });
  }

  async getLowStock() {
    const all = await this.prisma.inventory.findMany({
      include: { product: { select: { id: true, name: true, slug: true, sku: true } } },
    });
    return all.filter((i) => i.quantityAvailable <= i.lowStockThreshold);
  }

  async getMovements(productId: string) {
    const inv = await this.prisma.inventory.findUnique({ where: { productId } });
    if (!inv) throw new NotFoundException('Inventory record not found');
    return this.prisma.inventoryTransaction.findMany({
      where: { inventoryId: inv.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }
}

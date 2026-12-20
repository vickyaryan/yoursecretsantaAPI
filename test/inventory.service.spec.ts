import { jest } from '@jest/globals';
import { ConflictException } from '@nestjs/common';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';

describe('InventoryService (Concurrency & Atomic Reservation)', () => {
  const service = new InventoryService({} as any);

  it('reserves stock atomically when sufficient inventory exists', async () => {
    const tx: any = {
      inventory: {
        updateMany: jest.fn<any>().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn<any>().mockResolvedValue({ id: 'inv-1' }),
      },
      inventoryTransaction: { create: jest.fn<any>().mockResolvedValue({}) },
    };

    await service.reserveStock(tx, 'prod-1', 2, 'order-1');

    expect(tx.inventory.updateMany).toHaveBeenCalledWith({
      where: { productId: 'prod-1', quantityAvailable: { gte: 2 } },
      data: {
        quantityAvailable: { decrement: 2 },
        quantityReserved: { increment: 2 },
      },
    });
    expect(tx.inventoryTransaction.create).toHaveBeenCalled();
  });

  it('throws ConflictException when concurrent order exhausts stock', async () => {
    const tx: any = {
      inventory: {
        updateMany: jest.fn<any>().mockResolvedValue({ count: 0 }),
      },
    };

    await expect(
      service.reserveStock(tx, 'prod-1', 5, 'order-2'),
    ).rejects.toThrow(ConflictException);
  });
});

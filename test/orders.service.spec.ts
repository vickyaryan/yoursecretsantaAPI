import { jest } from '@jest/globals';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { OrdersService } from '../src/modules/orders/orders.service.js';

describe('OrdersService (State Machine & Customer Isolation)', () => {
  const mockPrisma: any = {
    order: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
  };
  const mockInventory: any = { releaseStock: jest.fn() };
  const service = new OrdersService(mockPrisma, mockInventory);

  beforeEach(() => jest.clearAllMocks());

  it('prevents a customer from accessing another customer order', async () => {
    mockPrisma.order.findUnique.mockResolvedValue({
      id: 'ord-1',
      userId: 'owner-user',
    });

    await expect(
      service.findById('ord-1', 'other-user', 'CUSTOMER'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('rejects invalid state transition PENDING -> DELIVERED', async () => {
    mockPrisma.order.findUnique.mockResolvedValue({
      id: 'ord-1',
      status: 'PENDING',
    });

    await expect(service.updateStatus('ord-1', 'DELIVERED')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('allows valid state transition CONFIRMED -> PROCESSING', async () => {
    mockPrisma.order.findUnique.mockResolvedValue({
      id: 'ord-1',
      status: 'CONFIRMED',
    });
    mockPrisma.order.update.mockResolvedValue({
      id: 'ord-1',
      status: 'PROCESSING',
    });

    const res = await service.updateStatus('ord-1', 'PROCESSING');
    expect(res.status).toBe('PROCESSING');
  });
});

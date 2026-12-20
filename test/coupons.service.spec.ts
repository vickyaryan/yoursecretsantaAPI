import { jest } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import { CouponsService } from '../src/modules/coupons/coupons.service.js';

describe('CouponsService', () => {
  const mockPrisma: any = {
    coupon: { findUnique: jest.fn() },
    couponUsage: { count: jest.fn() },
  };
  const service = new CouponsService(mockPrisma);

  beforeEach(() => jest.clearAllMocks());

  it('calculates percentage discount capped by maxDiscount', async () => {
    mockPrisma.coupon.findUnique.mockResolvedValue({
      id: 'c-1',
      code: 'SANTA10',
      discountType: 'PERCENTAGE',
      discountValue: 10,
      minOrderValue: 499,
      maxDiscount: 150,
      startsAt: null,
      expiresAt: null,
      usageLimit: 100,
      usedCount: 5,
      perUserLimit: 1,
      allowedCategoryIds: [],
      allowedProductIds: [],
      isActive: true,
    });
    mockPrisma.couponUsage.count.mockResolvedValue(0);

    const res = await service.validateCoupon('santa10', 2000, 'user-1');
    expect(res.discountAmount).toBe(150);
  });

  it('rejects coupon when per-user usage limit is reached', async () => {
    mockPrisma.coupon.findUnique.mockResolvedValue({
      id: 'c-1',
      code: 'SANTA10',
      discountType: 'PERCENTAGE',
      discountValue: 10,
      minOrderValue: 100,
      maxDiscount: null,
      startsAt: null,
      expiresAt: null,
      usageLimit: null,
      usedCount: 1,
      perUserLimit: 1,
      allowedCategoryIds: [],
      allowedProductIds: [],
      isActive: true,
    });
    mockPrisma.couponUsage.count.mockResolvedValue(1);

    await expect(
      service.validateCoupon('SANTA10', 1000, 'user-1'),
    ).rejects.toThrow(BadRequestException);
  });
});

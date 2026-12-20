import { BadRequestException } from '@nestjs/common';
import { ShippingService } from '../src/modules/shipping/shipping.service.js';

describe('ShippingService', () => {
  const service = new ShippingService({} as any);

  it('calculates complimentary shipping for orders >= 999', () => {
    expect(service.calculateShippingCost(999)).toBe(0);
    expect(service.calculateShippingCost(500)).toBe(79);
  });

  it('checks valid Indian pincode serviceability', () => {
    const res = service.checkPincode('110001');
    expect(res.serviceable).toBe(true);
    expect(res.estimatedDays).toBe(3);
  });

  it('rejects invalid pincode format', () => {
    expect(() => service.checkPincode('0123')).toThrow(BadRequestException);
  });
});

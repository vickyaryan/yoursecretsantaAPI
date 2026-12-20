import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionGuard } from '../src/common/guards/permission.guard.js';

describe('PermissionGuard (Granular RBAC)', () => {
  it('blocks user missing required granular permission', () => {
    const reflector = {
      getAllAndOverride: () => ['orders.refund'],
    } as unknown as Reflector;
    const guard = new PermissionGuard(reflector);

    const ctx: any = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({
          user: {
            userId: 'u1',
            role: 'PRODUCT_MANAGER',
            permissions: ['products.read', 'products.create'],
          },
        }),
      }),
    };

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('allows user holding required granular permission', () => {
    const reflector = {
      getAllAndOverride: () => ['products.create'],
    } as unknown as Reflector;
    const guard = new PermissionGuard(reflector);

    const ctx: any = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({
          user: {
            userId: 'u2',
            role: 'PRODUCT_MANAGER',
            permissions: ['products.read', 'products.create'],
          },
        }),
      }),
    };

    expect(guard.canActivate(ctx)).toBe(true);
  });
});

import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from '../src/common/guards/roles.guard.js';

describe('RolesGuard (RBAC)', () => {
  it('blocks CUSTOMER from accessing ADMIN route', () => {
    const reflector = {
      getAllAndOverride: (key: string) =>
        key === 'roles' ? ['ADMIN', 'SUPER_ADMIN'] : undefined,
    } as unknown as Reflector;

    const guard = new RolesGuard(reflector);
    const ctx: any = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({
          user: { userId: 'u1', role: 'CUSTOMER', permissions: [] },
        }),
      }),
    };

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('allows SUPER_ADMIN on any role-protected route', () => {
    const reflector = {
      getAllAndOverride: (key: string) =>
        key === 'roles' ? ['ORDER_MANAGER'] : undefined,
    } as unknown as Reflector;

    const guard = new RolesGuard(reflector);
    const ctx: any = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({
          user: { userId: 'u0', role: 'SUPER_ADMIN', permissions: [] },
        }),
      }),
    };

    expect(guard.canActivate(ctx)).toBe(true);
  });
});

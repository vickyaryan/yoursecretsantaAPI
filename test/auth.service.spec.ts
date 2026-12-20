import { jest } from '@jest/globals';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import bcrypt from 'bcryptjs';
import { AuthService } from '../src/modules/auth/auth.service.js';

describe('AuthService', () => {
  const mockPrisma: any = {
    user: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    role: { upsert: jest.fn() },
    refreshToken: {
      create: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
  };

  const jwtService = new JwtService({});
  const configService = {
    get: (k: string) => {
      if (k === 'jwt.accessSecret') return 'test-access-secret-1234567890123456';
      if (k === 'jwt.accessExpiresIn') return '15m';
      return '';
    },
  } as unknown as ConfigService;

  let service: AuthService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new AuthService(mockPrisma, jwtService, configService);
  });

  it('registers a new customer and issues access + refresh tokens', async () => {
    mockPrisma.user.findUnique.mockResolvedValue(null);
    mockPrisma.role.upsert.mockResolvedValue({ id: 'role-1', name: 'CUSTOMER' });
    mockPrisma.user.create.mockResolvedValue({
      id: 'user-1',
      name: 'Aarav',
      email: 'aarav@example.com',
      role: { name: 'CUSTOMER', permissions: [] },
    });
    mockPrisma.refreshToken.create.mockResolvedValue({ id: 'rt-1' });

    const res = await service.register({
      name: 'Aarav',
      email: 'aarav@example.com',
      password: 'Password123!',
    });

    expect(res.accessToken).toBeDefined();
    expect(res.refreshToken).toBeDefined();
    expect(res.user.email).toBe('aarav@example.com');
  });

  it('locks account on repeated invalid password attempts', async () => {
    const hash = await bcrypt.hash('CorrectPass123!', 10);
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'aarav@example.com',
      passwordHash: hash,
      failedLoginAttempts: 4,
      lockedUntil: null,
      deletedAt: null,
      role: { name: 'CUSTOMER', permissions: [] },
    });

    await expect(
      service.login({ email: 'aarav@example.com', password: 'WrongPassword' }),
    ).rejects.toThrow(UnauthorizedException);

    expect(mockPrisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'user-1' },
        data: expect.objectContaining({ failedLoginAttempts: 5 }),
      }),
    );
  });

  it('blocks login when account is currently locked', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      passwordHash: 'hash',
      lockedUntil: new Date(Date.now() + 60_000),
      deletedAt: null,
      role: { name: 'CUSTOMER', permissions: [] },
    });

    await expect(
      service.login({ email: 'aarav@example.com', password: 'any' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('revokes entire token family on refresh token reuse detection', async () => {
    mockPrisma.refreshToken.findUnique.mockResolvedValue({
      id: 'rt-old',
      familyId: 'fam-1',
      revokedAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });

    await expect(
      service.refresh({ refreshToken: 'reused-token-value-123456' }),
    ).rejects.toThrow(UnauthorizedException);

    expect(mockPrisma.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { familyId: 'fam-1' },
      data: { revokedAt: expect.any(Date) },
    });
  });
});

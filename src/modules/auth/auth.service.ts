import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import argon2 from 'argon2';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { PrismaService } from '../../database/prisma.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type {
  ForgotPasswordDto,
  GoogleAuthDto,
  LoginDto,
  RefreshTokenDto,
  RegisterDto,
  ResetPasswordDto,
  VerifyEmailDto,
} from './dto/auth.dto.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly notifications: NotificationsService,
  ) {}

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  private async issueTokens(
    user: {
      id: string;
      email: string;
      name: string;
      role: { name: string; permissions: { permission: { code: string } }[] };
    },
    meta: { ipAddress?: string; userAgent?: string; familyId?: string } = {},
  ) {
    const permissions = user.role.permissions.map((rp) => rp.permission.code);
    const accessPayload = {
      sub: user.id,
      email: user.email,
      role: user.role.name,
      permissions,
    };

    const accessToken = await this.jwtService.signAsync(accessPayload, {
      secret: this.config.get<string>('jwt.accessSecret'),
      expiresIn: (this.config.get<string>('jwt.accessExpiresIn') || '15m') as '15m',
    });

    const rawRefresh = crypto.randomBytes(48).toString('hex');
    const tokenHash = this.hashToken(rawRefresh);
    const familyId = meta.familyId || crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const createdRefresh = await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash,
        familyId,
        expiresAt,
        ipAddress: meta.ipAddress || null,
        userAgent: meta.userAgent || null,
      },
    });

    return {
      accessToken,
      refreshToken: rawRefresh,
      refreshRecordId: createdRefresh.id,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role.name,
      },
    };
  }

  async register(
    dto: RegisterDto,
    meta: { ipAddress?: string; userAgent?: string } = {},
  ) {
    const email = dto.email.toLowerCase().trim();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing && existing.passwordHash) {
      throw new ConflictException('Email is already registered');
    }

    const customerRole = await this.prisma.role.upsert({
      where: { name: 'CUSTOMER' },
      update: {},
      create: { name: 'CUSTOMER', description: 'Standard customer account' },
    });

    const passwordHash = await argon2.hash(dto.password, {
      type: argon2.argon2id,
    });
    const emailVerifyToken = crypto.randomBytes(32).toString('hex');

    const user = existing
      ? await this.prisma.user.update({
          where: { id: existing.id },
          data: {
            name: dto.name.trim(),
            phone: dto.phone || existing.phone || null,
            passwordHash,
            emailVerifyToken: this.hashToken(emailVerifyToken),
          },
          include: {
            role: {
              include: { permissions: { include: { permission: true } } },
            },
          },
        })
      : await this.prisma.user.create({
          data: {
            name: dto.name.trim(),
            email,
            phone: dto.phone || null,
            passwordHash,
            emailVerifyToken: this.hashToken(emailVerifyToken),
            roleId: customerRole.id,
          },
          include: {
            role: {
              include: { permissions: { include: { permission: true } } },
            },
          },
        });

    // Link any previous guest orders placed with this email
    await this.prisma.order
      .updateMany({
        where: { customerEmail: email, userId: null },
        data: { userId: user.id },
      })
      .catch(() => {});

    const tokens = await this.issueTokens(user, meta);
    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: tokens.user,
    };
  }

  async login(
    dto: LoginDto,
    meta: { ipAddress?: string; userAgent?: string } = {},
  ) {
    const email = dto.email.toLowerCase().trim();
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: {
        role: {
          include: { permissions: { include: { permission: true } } },
        },
      },
    });

    if (!user || user.deletedAt || !user.passwordHash) {
      throw new UnauthorizedException('Invalid email or password');
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new ForbiddenException(
        'Account temporarily locked due to multiple failed attempts. Try again later.',
      );
    }

    const valid = user.passwordHash.startsWith('$argon2')
      ? await argon2.verify(user.passwordHash, dto.password)
      : await bcrypt.compare(dto.password, user.passwordHash);
    if (!valid) {
      const attempts = user.failedLoginAttempts + 1;
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: attempts,
          lockedUntil:
            attempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null,
        },
      });
      throw new UnauthorizedException('Invalid email or password');
    }

    if (user.failedLoginAttempts > 0 || user.lockedUntil) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { failedLoginAttempts: 0, lockedUntil: null },
      });
    }

    // Link any previous guest orders placed with this email
    await this.prisma.order
      .updateMany({
        where: { customerEmail: email, userId: null },
        data: { userId: user.id },
      })
      .catch(() => {});

    const tokens = await this.issueTokens(user, meta);
    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: tokens.user,
    };
  }

  async refresh(
    dto: RefreshTokenDto,
    meta: { ipAddress?: string; userAgent?: string } = {},
  ) {
    const tokenHash = this.hashToken(dto.refreshToken);
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: {
            role: {
              include: { permissions: { include: { permission: true } } },
            },
          },
        },
      },
    });

    if (!existing) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    // Reuse detection: if token was already revoked, revoke entire family!
    if (existing.revokedAt) {
      await this.prisma.refreshToken.updateMany({
        where: { familyId: existing.familyId },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException(
        'Refresh token reuse detected. Session family revoked.',
      );
    }

    if (existing.expiresAt < new Date()) {
      throw new UnauthorizedException('Refresh token expired');
    }

    const next = await this.issueTokens(existing.user, {
      ...meta,
      familyId: existing.familyId,
    });

    await this.prisma.refreshToken.update({
      where: { id: existing.id },
      data: {
        revokedAt: new Date(),
        replacedByTokenId: next.refreshRecordId,
      },
    });

    return {
      accessToken: next.accessToken,
      refreshToken: next.refreshToken,
      user: next.user,
    };
  }

  async logout(refreshToken: string) {
    if (!refreshToken) return { loggedOut: true };
    const tokenHash = this.hashToken(refreshToken);
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
    });
    if (existing) {
      await this.prisma.refreshToken.updateMany({
        where: { familyId: existing.familyId },
        data: { revokedAt: new Date() },
      });
    }
    return { loggedOut: true };
  }

  async verifyEmail(dto: VerifyEmailDto) {
    const tokenHash = this.hashToken(dto.token);
    const user = await this.prisma.user.findFirst({
      where: { emailVerifyToken: tokenHash },
    });
    if (!user) {
      throw new BadRequestException('Invalid or expired verification token');
    }
    await this.prisma.user.update({
      where: { id: user.id },
      data: { isEmailVerified: true, emailVerifyToken: null },
    });
    return { verified: true };
  }

  async forgotPassword(dto: ForgotPasswordDto, requestOrigin?: string) {
    const email = dto.email.toLowerCase().trim();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) {
      throw new NotFoundException(
        'No account found with this email address. Please create a profile first.',
      );
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordResetToken: this.hashToken(rawToken),
        passwordResetExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
      },
    });

    const validOrigin =
      requestOrigin && /^https?:\/\/[^/]+$/i.test(requestOrigin)
        ? requestOrigin
        : null;
    const siteUrl = (
      validOrigin ||
      process.env.NEXT_PUBLIC_SITE_URL ||
      'https://paidaqhua.com'
    ).replace(/\/+$/, '');
    const resetLink = `${siteUrl}/reset-password?token=${rawToken}&email=${encodeURIComponent(email)}`;

    const mailRes = await this.notifications.sendEmailNow({
      userId: user.id,
      to: email,
      subject: 'YourSecretSanta Password Reset Request',
      text: `Hello ${user.name},\n\nWe received a request to reset the password for your account (${email}).\n\nOpen this link within 30 minutes to choose a new password:\n${resetLink}\n\nIf you did not make this request, you can safely ignore this message.\n\nWarm regards,\nYourSecretSanta Support`,
      html: `<!DOCTYPE html><html><body style="font-family:Arial,sans-serif;color:#2c2220;line-height:1.6;max-width:560px;margin:0 auto;padding:24px;"><h2 style="color:#6B1D2F;margin-bottom:12px;">Password Reset Request</h2><p>Hello ${user.name},</p><p>We received a request to reset the password for your account (${email}). This link is valid for 30 minutes.</p><p style="margin:24px 0;"><a href="${resetLink}" style="display:inline-block;padding:12px 24px;background:#6B1D2F;color:#ffffff;border-radius:24px;text-decoration:none;font-weight:bold;">Set New Password</a></p><p style="font-size:13px;color:#666;">If you did not request a password change, you can safely ignore this email.</p><hr style="border:none;border-top:1px solid #e6dfd5;margin:24px 0;"/><p style="font-size:12px;color:#888;">YourSecretSanta &bull; support@yoursecretsanta.in</p></body></html>`,
    });

    return {
      sent: true,
      emailDelivered: mailRes.delivered,
      message: mailRes.delivered
        ? 'Password reset link has been sent to your email.'
        : `Password reset link generated, but email failed: ${mailRes.reason || 'Unknown SMTP error'}`,
    };
  }

  async resetPassword(dto: ResetPasswordDto) {
    const tokenHash = this.hashToken(dto.token);
    const user = await this.prisma.user.findFirst({
      where: {
        passwordResetToken: tokenHash,
        passwordResetExpiresAt: { gt: new Date() },
      },
    });
    if (!user) {
      throw new BadRequestException('Invalid or expired password reset token');
    }
    const passwordHash = await argon2.hash(dto.newPassword, {
      type: argon2.argon2id,
    });
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          passwordResetToken: null,
          passwordResetExpiresAt: null,
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    return { reset: true };
  }

  async googleAuth(
    dto: GoogleAuthDto,
    meta: { ipAddress?: string; userAgent?: string } = {},
  ) {
    const googleClientId = process.env.GOOGLE_CLIENT_ID;
    if (!googleClientId) {
      throw new BadRequestException('Google OAuth is not configured');
    }

    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(dto.idToken)}`,
    );
    if (!res.ok) {
      throw new UnauthorizedException('Invalid Google ID token');
    }
    const payload = (await res.json()) as {
      aud?: string;
      sub?: string;
      email?: string;
      name?: string;
      email_verified?: string;
    };

    if (payload.aud !== googleClientId || !payload.email || !payload.sub) {
      throw new UnauthorizedException('Google token audience mismatch');
    }

    const email = payload.email.toLowerCase();
    let user = await this.prisma.user.findUnique({
      where: { email },
      include: {
        role: { include: { permissions: { include: { permission: true } } } },
      },
    });

    if (!user) {
      const customerRole = await this.prisma.role.upsert({
        where: { name: 'CUSTOMER' },
        update: {},
        create: { name: 'CUSTOMER' },
      });
      user = await this.prisma.user.create({
        data: {
          name: payload.name || email.split('@')[0],
          email,
          googleId: payload.sub,
          isEmailVerified: payload.email_verified === 'true',
          roleId: customerRole.id,
        },
        include: {
          role: { include: { permissions: { include: { permission: true } } } },
        },
      });
    }

    // Link any previous guest orders placed with this email
    await this.prisma.order
      .updateMany({
        where: { customerEmail: email, userId: null },
        data: { userId: user.id },
      })
      .catch(() => {});

    const tokens = await this.issueTokens(user, meta);
    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: tokens.user,
    };
  }
}

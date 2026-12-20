import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, Matches, MinLength } from 'class-validator';
import { CurrentUser, type AuthUser } from '../../common/decorators/current-user.decorator.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AddressesService } from '../addresses/addresses.service.js';
import { CreateAddressDto } from '../addresses/dto/address.dto.js';
import { OrdersService } from '../orders/orders.service.js';
import { CreateReviewDto, ReviewsService } from '../reviews/reviews.service.js';
import { UsersService } from '../users/users.service.js';
import { WishlistService } from '../wishlist/wishlist.service.js';

class UpdateCustomerProfileDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  name?: string;

  @IsOptional()
  @Matches(/^[6-9]\d{9}$/)
  phone?: string;
}

class ReturnRequestDto {
  @ApiProperty()
  @IsString()
  @MinLength(5)
  reason: string;
}

class CreateSupportTicketDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('4')
  orderId?: string;

  @ApiProperty()
  @IsString()
  @MinLength(3)
  subject: string;

  @ApiProperty()
  @IsString()
  @MinLength(10)
  message: string;
}

@ApiTags('Customer Dashboard')
@ApiBearerAuth()
@Controller('customer')
export class CustomerController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly usersService: UsersService,
    private readonly addressesService: AddressesService,
    private readonly ordersService: OrdersService,
    private readonly wishlistService: WishlistService,
    private readonly reviewsService: ReviewsService,
  ) {}

  @Get('dashboard')
  @ApiOperation({ summary: 'Customer dashboard overview' })
  async dashboard(@CurrentUser() user: AuthUser) {
    const [profile, orders, wishlistItems, coupons] = await Promise.all([
      this.usersService.getProfile(user.userId),
      this.ordersService.findUserOrders(user.userId),
      this.wishlistService.getWishlist(user.userId),
      this.prisma.coupon.findMany({
        where: {
          isActive: true,
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        },
        select: {
          id: true,
          code: true,
          description: true,
          discountType: true,
          discountValue: true,
          minOrderValue: true,
          maxDiscount: true,
          expiresAt: true,
        },
        take: 10,
      }),
    ]);

    const activeOrders = orders.filter(
      (o) => !['DELIVERED', 'CANCELLED', 'RETURNED', 'REFUNDED'].includes(o.status),
    ).length;

    return {
      profile,
      totalOrders: orders.length,
      activeOrders,
      wishlistCount: wishlistItems.length,
      recentOrders: orders.slice(0, 5),
      availableCoupons: coupons,
    };
  }

  @Get('profile')
  @ApiOperation({ summary: 'Get customer profile' })
  getProfile(@CurrentUser() user: AuthUser) {
    return this.usersService.getProfile(user.userId);
  }

  @Patch('profile')
  @ApiOperation({ summary: 'Update customer profile' })
  updateProfile(
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateCustomerProfileDto,
  ) {
    return this.usersService.updateProfile(user.userId, dto);
  }

  @Get('addresses')
  @ApiOperation({ summary: 'List customer addresses' })
  getAddresses(@CurrentUser() user: AuthUser) {
    return this.addressesService.findAll(user.userId);
  }

  @Post('addresses')
  @ApiOperation({ summary: 'Create customer address' })
  createAddress(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateAddressDto,
  ) {
    return this.addressesService.create(user.userId, dto);
  }

  @Patch('addresses/:id')
  @ApiOperation({ summary: 'Update customer address' })
  async updateAddress(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: Partial<CreateAddressDto>,
  ) {
    const existing = await this.prisma.userAddress.findFirst({
      where: { id, userId: user.userId },
    });
    if (!existing) throw new NotFoundException('Address not found');
    if (dto.isDefault) {
      await this.prisma.userAddress.updateMany({
        where: { userId: user.userId },
        data: { isDefault: false },
      });
    }
    return this.prisma.userAddress.update({ where: { id }, data: dto });
  }

  @Delete('addresses/:id')
  @ApiOperation({ summary: 'Delete customer address' })
  deleteAddress(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.addressesService.remove(user.userId, id);
  }

  @Get('orders')
  @ApiOperation({ summary: 'List customer orders' })
  getOrders(@CurrentUser() user: AuthUser) {
    return this.ordersService.findUserOrders(user.userId);
  }

  @Get('orders/:id')
  @ApiOperation({ summary: 'Get customer order detail' })
  getOrder(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.ordersService.findById(id, user.userId, user.role);
  }

  @Post('orders/:id/cancel')
  @ApiOperation({ summary: 'Cancel eligible customer order' })
  cancelOrder(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.ordersService.cancelOrder(id, user.userId);
  }

  @Post('orders/:id/return')
  @ApiOperation({ summary: 'Request return/refund for delivered order' })
  async returnOrder(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReturnRequestDto,
  ) {
    const order = await this.ordersService.findById(id, user.userId, user.role);
    if (order.status !== 'DELIVERED') {
      throw new BadRequestException('Only delivered orders are eligible for return');
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.order.update({
        where: { id: order.id },
        data: { status: 'RETURN_REQUESTED' },
      });
      return tx.refund.create({
        data: {
          orderId: order.id,
          paymentId: order.payments[0]?.id || null,
          amount: order.totalAmount,
          reason: dto.reason,
          status: 'REQUESTED',
        },
      });
    });
  }

  @Get('wishlist')
  @ApiOperation({ summary: 'Get customer wishlist' })
  getWishlist(@CurrentUser() user: AuthUser) {
    return this.wishlistService.getWishlist(user.userId);
  }

  @Get('reviews')
  @ApiOperation({ summary: 'List customer submitted reviews' })
  getReviews(@CurrentUser() user: AuthUser) {
    return this.prisma.review.findMany({
      where: { userId: user.userId },
      include: { product: { select: { name: true, slug: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Post('reviews')
  @ApiOperation({ summary: 'Submit verified-purchase review' })
  createReview(@CurrentUser() user: AuthUser, @Body() dto: CreateReviewDto) {
    return this.reviewsService.create(user.userId, dto);
  }

  @Get('coupons')
  @ApiOperation({ summary: 'List active coupons eligible for customer' })
  getCoupons() {
    return this.prisma.coupon.findMany({
      where: {
        isActive: true,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Get('notifications')
  @ApiOperation({ summary: 'List customer notifications' })
  getNotifications(@CurrentUser() user: AuthUser) {
    return this.prisma.notification.findMany({
      where: { userId: user.userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  @Patch('notifications/:id/read')
  @ApiOperation({ summary: 'Mark notification as read' })
  async markNotificationRead(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const notif = await this.prisma.notification.findFirst({
      where: { id, userId: user.userId },
    });
    if (!notif) throw new NotFoundException('Notification not found');
    return this.prisma.notification.update({
      where: { id },
      data: { isRead: true },
    });
  }

  @Get('support')
  @ApiOperation({ summary: 'List customer support tickets' })
  getSupportTickets(@CurrentUser() user: AuthUser) {
    return this.prisma.supportTicket.findMany({
      where: { userId: user.userId },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Post('support')
  @ApiOperation({ summary: 'Create customer support ticket' })
  createSupportTicket(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateSupportTicketDto,
  ) {
    return this.prisma.supportTicket.create({
      data: {
        userId: user.userId,
        orderId: dto.orderId || null,
        subject: dto.subject,
        message: dto.message,
      },
    });
  }

  @Get('sessions')
  @ApiOperation({ summary: 'List active customer sessions (refresh tokens)' })
  getSessions(@CurrentUser() user: AuthUser) {
    return this.prisma.refreshToken.findMany({
      where: {
        userId: user.userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: {
        id: true,
        userAgent: true,
        ipAddress: true,
        createdAt: true,
        expiresAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Delete('sessions/:id')
  @ApiOperation({ summary: 'Revoke a specific session' })
  async revokeSession(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const rt = await this.prisma.refreshToken.findFirst({
      where: { id, userId: user.userId },
    });
    if (!rt) throw new NotFoundException('Session not found');
    await this.prisma.refreshToken.update({
      where: { id },
      data: { revokedAt: new Date() },
    });
    return { revoked: true };
  }
}

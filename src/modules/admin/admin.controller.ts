import { NOT_DELETED } from '../../common/utils/prisma-filters.js';
import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import type { OrderStatus, RoleName } from '@prisma/client';
import argon2 from 'argon2';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  MinLength,
} from 'class-validator';
import { RequirePermissions, Roles } from '../../common/decorators/auth.decorators.js';
import { CurrentUser, type AuthUser } from '../../common/decorators/current-user.decorator.js';
import { PrismaService } from '../../database/prisma.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { OrdersService } from '../orders/orders.service.js';
import { PaymentsService } from '../payments/payments.service.js';
import { CreateProductDto, ProductQueryDto, UpdateProductDto } from '../products/dto/product.dto.js';
import { ProductsService } from '../products/products.service.js';
import { ReviewsService } from '../reviews/reviews.service.js';

class AdjustInventoryDto {
  @ApiProperty({ example: 10 })
  @Type(() => Number)
  @IsInt()
  delta: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

class RefundDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  amountInr?: number;
}

class UpdateSettingDto {
  @ApiProperty()
  @IsString()
  key: string;

  @ApiProperty()
  @IsString()
  value: string;
}

class CreateStaffDto {
  @ApiProperty()
  @IsString()
  @MinLength(2)
  name: string;

  @ApiProperty()
  @IsEmail()
  email: string;

  @ApiProperty()
  @IsString()
  @MinLength(8)
  password: string;

  @ApiProperty({ enum: ['ADMIN', 'PRODUCT_MANAGER', 'ORDER_MANAGER'] })
  @IsEnum(['ADMIN', 'PRODUCT_MANAGER', 'ORDER_MANAGER'])
  role: 'ADMIN' | 'PRODUCT_MANAGER' | 'ORDER_MANAGER';
}

class UpdateStaffDto {
  @IsOptional()
  @IsEnum(['ADMIN', 'PRODUCT_MANAGER', 'ORDER_MANAGER'])
  role?: 'ADMIN' | 'PRODUCT_MANAGER' | 'ORDER_MANAGER';

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

@ApiTags('Admin')
@ApiBearerAuth()
@Roles('SUPER_ADMIN', 'ADMIN', 'PRODUCT_MANAGER', 'ORDER_MANAGER')
@Controller('admin')
export class AdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventoryService: InventoryService,
    private readonly paymentsService: PaymentsService,
    private readonly productsService: ProductsService,
    private readonly ordersService: OrdersService,
    private readonly reviewsService: ReviewsService,
  ) {}

  private resolveDateRange(range?: string, from?: string, to?: string) {
    const now = new Date();
    if (range === 'today') {
      const start = new Date(now);
      start.setHours(0, 0, 0, 0);
      return { gte: start, lte: now };
    }
    if (range === 'yesterday') {
      const start = new Date(now);
      start.setDate(now.getDate() - 1);
      start.setHours(0, 0, 0, 0);
      const end = new Date(start);
      end.setHours(23, 59, 59, 999);
      return { gte: start, lte: end };
    }
    if (range === '7d') {
      return { gte: new Date(now.getTime() - 7 * 86400000), lte: now };
    }
    if (range === '90d') {
      return { gte: new Date(now.getTime() - 90 * 86400000), lte: now };
    }
    if (range === 'custom' && from && to) {
      return { gte: new Date(from), lte: new Date(`${to}T23:59:59`) };
    }
    return { gte: new Date(now.getTime() - 30 * 86400000), lte: now };
  }

  private async logActivity(
    adminId: string,
    action: string,
    target?: string,
    details?: Record<string, unknown>,
  ) {
    await this.prisma.adminActivity.create({
      data: {
        adminId,
        action,
        target: target || null,
        details: (details as object) || undefined,
      },
    });
  }

  @Get('dashboard')
  @ApiOperation({ summary: 'Admin dashboard summary' })
  dashboard() {
    return this.dashboardOverview();
  }

  @Get('dashboard/overview')
  @RequirePermissions('analytics.read')
  @ApiOperation({ summary: 'Admin dashboard overview with date filtering' })
  async dashboardOverview(
    @Query('range') range?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const dateFilter = this.resolveDateRange(range, from, to);
    const [
      totalOrders,
      salesAgg,
      totalCustomers,
      totalProducts,
      pendingReviews,
      recentOrders,
      refundAgg,
    ] = await Promise.all([
      this.prisma.order.count({ where: { createdAt: dateFilter } }),
      this.prisma.order.aggregate({
        where: { createdAt: dateFilter, status: { not: 'CANCELLED' } },
        _sum: { totalAmount: true, discountAmount: true },
        _avg: { totalAmount: true },
      }),
      this.prisma.user.count({ where: { AND: [NOT_DELETED] } }),
      this.prisma.product.count({ where: { AND: [NOT_DELETED] } }),
      this.prisma.review.count({ where: { isApproved: false } }),
      this.prisma.order.findMany({
        take: 10,
        orderBy: { createdAt: 'desc' },
        include: { items: true, payments: true },
      }),
      this.prisma.refund.aggregate({
        where: { createdAt: dateFilter, status: 'PROCESSED' },
        _sum: { amount: true },
      }),
    ]);

    const grossSales = Number(salesAgg._sum.totalAmount || 0);
    const refundTotal = Number(refundAgg._sum.amount || 0);

    return {
      totalOrders,
      totalSales: grossSales,
      grossSales,
      netSales: Math.max(0, grossSales - refundTotal),
      averageOrderValue: Number(salesAgg._avg.totalAmount || 0),
      refundTotal,
      totalCustomers,
      totalProducts,
      pendingReviews,
      recentOrders,
    };
  }

  @Get('dashboard/sales')
  @RequirePermissions('analytics.read')
  @ApiOperation({ summary: 'Sales metrics with date range' })
  async dashboardSales(
    @Query('range') range?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const dateFilter = this.resolveDateRange(range, from, to);
    const agg = await this.prisma.order.aggregate({
      where: { createdAt: dateFilter, status: { not: 'CANCELLED' } },
      _sum: { totalAmount: true, discountAmount: true },
      _count: { id: true },
      _avg: { totalAmount: true },
    });
    return {
      orders: agg._count.id,
      grossSales: Number(agg._sum.totalAmount || 0),
      discounts: Number(agg._sum.discountAmount || 0),
      averageOrderValue: Number(agg._avg.totalAmount || 0),
    };
  }

  @Get('dashboard/orders')
  @RequirePermissions('orders.read')
  @ApiOperation({ summary: 'Order status breakdown' })
  async dashboardOrders() {
    const grouped = await this.prisma.order.groupBy({
      by: ['status'],
      _count: { id: true },
    });
    return grouped;
  }

  @Get('dashboard/top-products')
  @RequirePermissions('analytics.read')
  @ApiOperation({ summary: 'Top selling products' })
  topProducts() {
    return this.prisma.product.findMany({
      where: { AND: [NOT_DELETED] },
      orderBy: { salesCount: 'desc' },
      take: 10,
      select: { id: true, name: true, slug: true, price: true, salesCount: true },
    });
  }

  @Get('dashboard/recent-activity')
  @RequirePermissions('audit_logs.read')
  @ApiOperation({ summary: 'Recent admin & audit activity' })
  recentActivity() {
    return this.prisma.adminActivity.findMany({
      include: { admin: { select: { name: true, email: true } } },
      orderBy: { createdAt: 'desc' },
      take: 25,
    });
  }

  // Products
  @Get('products')
  @RequirePermissions('products.read')
  @ApiOperation({ summary: 'Admin product list (includes drafts/costPrice)' })
  adminProducts(@Query() query: ProductQueryDto) {
    return this.productsService.findAll(query);
  }

  @Post('products')
  @RequirePermissions('products.create')
  @ApiOperation({ summary: 'Create product (Admin)' })
  async createProduct(@CurrentUser() admin: AuthUser, @Body() dto: CreateProductDto) {
    const p = await this.productsService.create(dto);
    await this.logActivity(admin.userId, 'CREATE_PRODUCT', p.id);
    return p;
  }

  @Patch('products/:id')
  @RequirePermissions('products.update')
  @ApiOperation({ summary: 'Update product (Admin)' })
  async updateProduct(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductDto,
  ) {
    const p = await this.productsService.update(id, dto);
    await this.logActivity(admin.userId, 'UPDATE_PRODUCT', id);
    return p;
  }

  @Delete('products/:id')
  @RequirePermissions('products.delete')
  @ApiOperation({ summary: 'Archive product (Admin)' })
  async deleteProduct(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const res = await this.productsService.softDelete(id);
    await this.logActivity(admin.userId, 'DELETE_PRODUCT', id);
    return res;
  }

  // Orders
  @Get('orders')
  @RequirePermissions('orders.read')
  @ApiOperation({ summary: 'List all orders (Admin)' })
  orders() {
    return this.prisma.order.findMany({
      include: { items: true, payments: true, shipment: true, refunds: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  @Get('orders/:id')
  @RequirePermissions('orders.read')
  @ApiOperation({ summary: 'Get order details (Admin)' })
  orderDetail(@CurrentUser() admin: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.ordersService.findById(id, admin.userId, admin.role);
  }

  @Patch('orders/:id/status')
  @RequirePermissions('orders.update')
  @ApiOperation({ summary: 'Update order status with state-transition validation' })
  async updateOrderStatus(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body('status') status: OrderStatus,
  ) {
    const res = await this.ordersService.updateStatus(id, status);
    await this.logActivity(admin.userId, 'UPDATE_ORDER_STATUS', id, { status });
    return res;
  }

  // Customers
  @Get('customers')
  @RequirePermissions('customers.read')
  @ApiOperation({ summary: 'List customers' })
  customers() {
    return this.prisma.user.findMany({
      where: { AND: [NOT_DELETED], role: { name: 'CUSTOMER' } },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        isActive: true,
        isEmailVerified: true,
        createdAt: true,
        _count: { select: { orders: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  @Get('customers/:id')
  @RequirePermissions('customers.read')
  @ApiOperation({ summary: 'Get customer details and order history' })
  async customerDetail(@Param('id', ParseUUIDPipe) id: string) {
    const customer = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        isActive: true,
        createdAt: true,
        orders: { include: { items: true }, orderBy: { createdAt: 'desc' } },
        supportTickets: true,
      },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    return customer;
  }

  // Payments & Refunds
  @Get('payments')
  @RequirePermissions('orders.read')
  @ApiOperation({ summary: 'List all payments' })
  payments() {
    return this.prisma.payment.findMany({
      include: { order: { select: { orderNumber: true, customerName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  @Get('refunds')
  @RequirePermissions('orders.refund')
  @ApiOperation({ summary: 'List all refunds' })
  refunds() {
    return this.prisma.refund.findMany({
      include: { order: { select: { orderNumber: true, customerName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  @Post('payments/:paymentId/refund')
  @RequirePermissions('orders.refund')
  @ApiOperation({ summary: 'Issue Razorpay refund' })
  async refund(
    @CurrentUser() admin: AuthUser,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
    @Body() dto: RefundDto,
  ) {
    const res = await this.paymentsService.refundPayment(paymentId, dto.amountInr);
    await this.logActivity(admin.userId, 'REFUND_PAYMENT', paymentId, {
      amountInr: dto.amountInr,
    });
    return res;
  }

  // Inventory
  @Get('inventory')
  @RequirePermissions('inventory.read')
  @ApiOperation({ summary: 'List inventory levels' })
  inventoryList() {
    return this.prisma.inventory.findMany({
      include: { product: { select: { id: true, name: true, slug: true } } },
    });
  }

  @Get('inventory/low-stock')
  @RequirePermissions('inventory.read')
  @ApiOperation({ summary: 'Get low stock report' })
  lowStock() {
    return this.inventoryService.getLowStock();
  }

  @Patch('inventory/:id')
  @RequirePermissions('inventory.update')
  @ApiOperation({ summary: 'Adjust inventory by product/inventory id' })
  async patchInventory(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdjustInventoryDto,
  ) {
    const res = await this.inventoryService.adjustStock(id, dto.delta, dto.note);
    await this.logActivity(admin.userId, 'ADJUST_INVENTORY', id, { delta: dto.delta });
    return res;
  }

  @Post('inventory/:productId/adjust')
  @RequirePermissions('inventory.update')
  @ApiOperation({ summary: 'Adjust inventory stock atomically' })
  async adjustInventory(
    @CurrentUser() admin: AuthUser,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: AdjustInventoryDto,
  ) {
    const res = await this.inventoryService.adjustStock(productId, dto.delta, dto.note);
    await this.logActivity(admin.userId, 'ADJUST_INVENTORY', productId, {
      delta: dto.delta,
    });
    return res;
  }

  // Reviews
  @Get('reviews')
  @RequirePermissions('products.read')
  @ApiOperation({ summary: 'List all reviews for moderation' })
  allReviews() {
    return this.prisma.review.findMany({
      include: {
        product: { select: { name: true, slug: true } },
        user: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Patch('reviews/:id/moderate')
  @RequirePermissions('products.update')
  @ApiOperation({ summary: 'Moderate customer review' })
  moderateReview(
    @Param('id', ParseUUIDPipe) id: string,
    @Body('isApproved') isApproved: boolean,
  ) {
    return this.reviewsService.moderate(id, Boolean(isApproved));
  }

  // Staff Management
  @Get('staff')
  @RequirePermissions('staff.manage')
  @ApiOperation({ summary: 'List staff accounts (SUPER_ADMIN)' })
  staffList() {
    return this.prisma.user.findMany({
      where: {
        AND: [NOT_DELETED],
        role: { name: { in: ['SUPER_ADMIN', 'ADMIN', 'PRODUCT_MANAGER', 'ORDER_MANAGER'] } },
      },
      select: {
        id: true,
        name: true,
        email: true,
        isActive: true,
        createdAt: true,
        role: { select: { name: true } },
      },
    });
  }

  @Post('staff')
  @RequirePermissions('staff.manage')
  @ApiOperation({ summary: 'Create staff account (SUPER_ADMIN)' })
  async createStaff(@CurrentUser() admin: AuthUser, @Body() dto: CreateStaffDto) {
    const email = dto.email.toLowerCase().trim();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) throw new ConflictException('Email already exists');

    const roleRecord = await this.prisma.role.findUnique({
      where: { name: dto.role as RoleName },
    });
    if (!roleRecord) throw new NotFoundException('Role not found');

    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
    const created = await this.prisma.user.create({
      data: {
        name: dto.name,
        email,
        passwordHash,
        isEmailVerified: true,
        roleId: roleRecord.id,
      },
      select: { id: true, name: true, email: true, role: { select: { name: true } } },
    });
    await this.logActivity(admin.userId, 'CREATE_STAFF', created.id, { role: dto.role });
    return created;
  }

  @Patch('staff/:id')
  @RequirePermissions('staff.manage')
  @ApiOperation({ summary: 'Update staff role or activation status' })
  async updateStaff(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateStaffDto,
  ) {
    let roleId: string | undefined;
    if (dto.role) {
      const r = await this.prisma.role.findUnique({ where: { name: dto.role as RoleName } });
      if (!r) throw new NotFoundException('Role not found');
      roleId = r.id;
    }
    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        ...(roleId ? { roleId } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
      select: { id: true, name: true, email: true, isActive: true, role: { select: { name: true } } },
    });
    await this.logActivity(admin.userId, 'UPDATE_STAFF', id, dto as Record<string, unknown>);
    return updated;
  }

  @Delete('staff/:id')
  @RequirePermissions('staff.manage')
  @ApiOperation({ summary: 'Deactivate/soft-delete staff account' })
  async removeStaff(@CurrentUser() admin: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.user.update({
      where: { id },
      data: { isActive: false, deletedAt: new Date() },
    });
    await this.logActivity(admin.userId, 'DELETE_STAFF', id);
    return { deleted: true };
  }

  // Audit Logs & Settings
  @Get('activities')
  @RequirePermissions('audit_logs.read')
  @ApiOperation({ summary: 'View admin activity logs' })
  activities() {
    return this.prisma.adminActivity.findMany({
      include: { admin: { select: { name: true, email: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  @Get('audit-logs')
  @RequirePermissions('audit_logs.read')
  @ApiOperation({ summary: 'View immutable audit logs' })
  auditLogs() {
    return this.prisma.adminActivity.findMany({
      include: { admin: { select: { name: true, email: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  @Put('settings')
  @RequirePermissions('settings.manage')
  @ApiOperation({ summary: 'Update store setting' })
  async updateSetting(@CurrentUser() admin: AuthUser, @Body() dto: UpdateSettingDto) {
    const setting = await this.prisma.siteSetting.upsert({
      where: { key: dto.key },
      update: { value: dto.value },
      create: { key: dto.key, value: dto.value },
    });
    await this.logActivity(admin.userId, 'UPDATE_SETTING', dto.key, { value: dto.value });
    return setting;
  }
}

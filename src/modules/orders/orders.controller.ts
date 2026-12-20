import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { Roles } from '../../common/decorators/auth.decorators.js';
import { CurrentUser, type AuthUser } from '../../common/decorators/current-user.decorator.js';
import { OrdersService } from './orders.service.js';

const ORDER_STATUSES = [
  'PENDING',
  'CONFIRMED',
  'PROCESSING',
  'PACKED',
  'SHIPPED',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
  'RETURN_REQUESTED',
  'RETURNED',
  'REFUNDED',
] as const;

class UpdateOrderStatusDto {
  @ApiProperty({ enum: ORDER_STATUSES })
  @IsEnum(ORDER_STATUSES)
  status: (typeof ORDER_STATUSES)[number];
}

@ApiTags('Orders')
@ApiBearerAuth()
@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  @ApiOperation({ summary: 'List authenticated customer orders' })
  findMyOrders(@CurrentUser() user: AuthUser) {
    return this.ordersService.findUserOrders(user.userId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get order details (owner or admin)' })
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.ordersService.findById(id, user.userId, user.role);
  }

  @Post(':id/cancel')
  @ApiOperation({ summary: 'Cancel own pending/confirmed order' })
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.ordersService.cancelOrder(id, user.userId);
  }

  @Patch(':id/status')
  @Roles('SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER')
  @ApiOperation({ summary: 'Update order status (Admin / Order Manager)' })
  updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrderStatusDto,
  ) {
    return this.ordersService.updateStatus(id, dto.status);
  }
}

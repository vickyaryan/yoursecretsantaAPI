import { Body, Controller, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/auth.decorators.js';
import { CurrentUser, type AuthUser } from '../../common/decorators/current-user.decorator.js';
import { CheckoutService } from './checkout.service.js';
import { CheckoutDto } from './dto/checkout.dto.js';

@ApiTags('Checkout')
@Controller('checkout')
export class CheckoutController {
  constructor(private readonly checkoutService: CheckoutService) {}

  @Public()
  @Post('validate')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Validate cart items, stock, and coupon pricing before order creation' })
  validate(@Body() dto: CheckoutDto, @CurrentUser() user?: AuthUser) {
    return this.checkoutService.validate(dto, user?.userId);
  }

  @Public()
  @Post('create-order')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Validate cart, reserve stock, and create order' })
  createOrder(@Body() dto: CheckoutDto, @CurrentUser() user?: AuthUser) {
    return this.checkoutService.checkout(dto, user?.userId);
  }

  @Public()
  @Post()
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create order (alias)' })
  checkout(@Body() dto: CheckoutDto, @CurrentUser() user?: AuthUser) {
    return this.checkoutService.checkout(dto, user?.userId);
  }
}

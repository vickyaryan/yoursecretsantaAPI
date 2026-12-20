import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { Public } from '../../common/decorators/auth.decorators.js';
import { CurrentUser, type AuthUser } from '../../common/decorators/current-user.decorator.js';
import { CartService } from './cart.service.js';

class AddCartItemDto {
  @ApiProperty()
  @IsUUID('4')
  productId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('4')
  variantId?: string;

  @ApiProperty({ default: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  quantity: number;
}

class UpdateCartItemDto {
  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(20)
  quantity: number;
}

@ApiTags('Cart')
@ApiHeader({ name: 'x-guest-id', required: false, description: 'Guest session UUID' })
@Controller('cart')
export class CartController {
  constructor(private readonly cartService: CartService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Get active user or guest cart with server-calculated pricing' })
  getCart(
    @CurrentUser() user: AuthUser | undefined,
    @Headers('x-guest-id') guestId?: string,
  ) {
    return this.cartService.getCart(user?.userId, guestId);
  }

  @Public()
  @Post('items')
  @ApiOperation({ summary: 'Add item to cart' })
  addItem(
    @CurrentUser() user: AuthUser | undefined,
    @Headers('x-guest-id') guestId: string | undefined,
    @Body() dto: AddCartItemDto,
  ) {
    return this.cartService.addItem(
      user?.userId,
      guestId,
      dto.productId,
      dto.quantity,
      dto.variantId,
    );
  }

  @Public()
  @Patch('items/:id')
  @ApiOperation({ summary: 'Update cart item quantity' })
  updateItem(
    @CurrentUser() user: AuthUser | undefined,
    @Headers('x-guest-id') guestId: string | undefined,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCartItemDto,
  ) {
    return this.cartService.updateItem(user?.userId, guestId, id, dto.quantity);
  }

  @Public()
  @Delete('items/:id')
  @ApiOperation({ summary: 'Remove item from cart' })
  removeItem(
    @CurrentUser() user: AuthUser | undefined,
    @Headers('x-guest-id') guestId: string | undefined,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.cartService.removeItem(user?.userId, guestId, id);
  }

  @Public()
  @Delete()
  @ApiOperation({ summary: 'Clear cart' })
  clearCart(
    @CurrentUser() user: AuthUser | undefined,
    @Headers('x-guest-id') guestId?: string,
  ) {
    return this.cartService.clearCart(user?.userId, guestId);
  }

  @Post('merge')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Merge guest cart into authenticated user cart after login' })
  mergeCart(
    @CurrentUser() user: AuthUser,
    @Headers('x-guest-id') guestId: string,
  ) {
    return this.cartService.mergeGuestCart(user.userId, guestId);
  }
}

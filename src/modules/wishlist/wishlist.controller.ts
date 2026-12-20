import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';
import { CurrentUser, type AuthUser } from '../../common/decorators/current-user.decorator.js';
import { WishlistService } from './wishlist.service.js';

class WishlistAddDto {
  @ApiProperty()
  @IsUUID('4')
  productId: string;
}

@ApiTags('Wishlist')
@ApiBearerAuth()
@Controller('wishlist')
export class WishlistController {
  constructor(private readonly wishlistService: WishlistService) {}

  @Get()
  @ApiOperation({ summary: 'Get authenticated user wishlist' })
  getWishlist(@CurrentUser() user: AuthUser) {
    return this.wishlistService.getWishlist(user.userId);
  }

  @Post()
  @ApiOperation({ summary: 'Add product to wishlist' })
  add(@CurrentUser() user: AuthUser, @Body() dto: WishlistAddDto) {
    return this.wishlistService.addProduct(user.userId, dto.productId);
  }

  @Post('items')
  @ApiOperation({ summary: 'Add product to wishlist (items alias)' })
  addItem(@CurrentUser() user: AuthUser, @Body() dto: WishlistAddDto) {
    return this.wishlistService.addProduct(user.userId, dto.productId);
  }

  @Delete('items/:productId')
  @ApiOperation({ summary: 'Remove product from wishlist (items alias)' })
  removeItem(
    @CurrentUser() user: AuthUser,
    @Param('productId', ParseUUIDPipe) productId: string,
  ) {
    return this.wishlistService.removeProduct(user.userId, productId);
  }

  @Delete(':productId')
  @ApiOperation({ summary: 'Remove product from wishlist' })
  remove(
    @CurrentUser() user: AuthUser,
    @Param('productId', ParseUUIDPipe) productId: string,
  ) {
    return this.wishlistService.removeProduct(user.userId, productId);
  }

  @Post(':productId/move-to-cart')
  @ApiOperation({ summary: 'Move wishlist item to cart' })
  moveToCart(
    @CurrentUser() user: AuthUser,
    @Param('productId', ParseUUIDPipe) productId: string,
  ) {
    return this.wishlistService.moveToCart(user.userId, productId);
  }
}

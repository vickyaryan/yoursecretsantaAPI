import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { CartService } from '../cart/cart.service.js';

@Injectable()
export class WishlistService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cartService: CartService,
  ) {}

  private async getOrCreate(userId: string) {
    let wl = await this.prisma.wishlist.findUnique({ where: { userId } });
    if (!wl) wl = await this.prisma.wishlist.create({ data: { userId } });
    return wl;
  }

  async getWishlist(userId: string) {
    const wl = await this.getOrCreate(userId);
    return this.prisma.wishlistItem.findMany({
      where: { wishlistId: wl.id },
      include: {
        product: {
          include: { images: { orderBy: { sortOrder: 'asc' }, take: 1 } },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async addProduct(userId: string, productId: string) {
    const prod = await this.prisma.product.findUnique({ where: { id: productId } });
    if (!prod || prod.deletedAt) throw new NotFoundException('Product not found');
    const wl = await this.getOrCreate(userId);
    await this.prisma.wishlistItem.upsert({
      where: { wishlistId_productId: { wishlistId: wl.id, productId } },
      update: {},
      create: { wishlistId: wl.id, productId },
    });
    return this.getWishlist(userId);
  }

  async removeProduct(userId: string, productId: string) {
    const wl = await this.getOrCreate(userId);
    await this.prisma.wishlistItem.deleteMany({
      where: { wishlistId: wl.id, productId },
    });
    return this.getWishlist(userId);
  }

  async moveToCart(userId: string, productId: string) {
    await this.cartService.addItem(userId, undefined, productId, 1);
    await this.removeProduct(userId, productId);
    return { movedToCart: true };
  }
}

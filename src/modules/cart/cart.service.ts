import { NOT_DELETED } from '../../common/utils/prisma-filters.js';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';

@Injectable()
export class CartService {
  constructor(private readonly prisma: PrismaService) {}

  private async resolveCart(userId?: string, guestId?: string) {
    if (!userId && !guestId) {
      throw new BadRequestException('Either authentication or x-guest-id header is required');
    }
    if (userId) {
      let cart = await this.prisma.cart.findUnique({ where: { userId } });
      if (!cart) cart = await this.prisma.cart.create({ data: { userId } });
      return cart;
    }
    let cart = await this.prisma.cart.findUnique({ where: { guestId } });
    if (!cart) cart = await this.prisma.cart.create({ data: { guestId } });
    return cart;
  }

  async getCart(userId?: string, guestId?: string) {
    const cart = await this.resolveCart(userId, guestId);
    const items = await this.prisma.cartItem.findMany({
      where: { cartId: cart.id },
      include: {
        product: {
          include: {
            images: { orderBy: { sortOrder: 'asc' }, take: 1 },
            inventory: { select: { quantityAvailable: true } },
          },
        },
        variant: true,
      },
    });

    let subtotal = 0;
    const formatted = items.map((item) => {
      const base = Number(item.product.price);
      const delta = item.variant ? Number(item.variant.priceDelta) : 0;
      const unitPrice = base + delta;
      const lineTotal = unitPrice * item.quantity;
      subtotal += lineTotal;
      return {
        id: item.id,
        productId: item.productId,
        variantId: item.variantId,
        name: item.product.name,
        slug: item.product.slug,
        image: item.product.images[0]?.url || null,
        unitPrice,
        quantity: item.quantity,
        lineTotal,
        availableStock: item.product.inventory?.quantityAvailable ?? 0,
      };
    });

    return {
      cartId: cart.id,
      items: formatted,
      subtotal,
      itemCount: formatted.reduce((sum, i) => sum + i.quantity, 0),
    };
  }

  async addItem(
    userId: string | undefined,
    guestId: string | undefined,
    productId: string,
    quantity: number,
    variantId?: string,
  ) {
    if (quantity < 1 || quantity > 20) {
      throw new BadRequestException('Quantity must be between 1 and 20');
    }
    const product = await this.prisma.product.findFirst({
      where: { id: productId, AND: [NOT_DELETED], status: 'ACTIVE' },
      include: { inventory: true },
    });
    if (!product) throw new NotFoundException('Product not available');

    const available = product.inventory?.quantityAvailable ?? 0;
    if (available < quantity) {
      throw new BadRequestException(`Only ${available} units available in stock`);
    }

    const cart = await this.resolveCart(userId, guestId);
    const existing = await this.prisma.cartItem.findFirst({
      where: { cartId: cart.id, productId, variantId: variantId ?? null },
    });

    if (existing) {
      const nextQty = existing.quantity + quantity;
      if (nextQty > available) {
        throw new BadRequestException(`Only ${available} units available in stock`);
      }
      await this.prisma.cartItem.update({
        where: { id: existing.id },
        data: { quantity: nextQty },
      });
    } else {
      await this.prisma.cartItem.create({
        data: {
          cartId: cart.id,
          productId,
          variantId: variantId ?? null,
          quantity,
        },
      });
    }

    return this.getCart(userId, guestId);
  }

  async updateItem(
    userId: string | undefined,
    guestId: string | undefined,
    itemId: string,
    quantity: number,
  ) {
    const cart = await this.resolveCart(userId, guestId);
    const item = await this.prisma.cartItem.findFirst({
      where: { id: itemId, cartId: cart.id },
      include: { product: { include: { inventory: true } } },
    });
    if (!item) throw new NotFoundException('Cart item not found');

    if (quantity <= 0) {
      await this.prisma.cartItem.delete({ where: { id: item.id } });
    } else {
      const available = item.product.inventory?.quantityAvailable ?? 0;
      if (quantity > available) {
        throw new BadRequestException(`Only ${available} units available`);
      }
      await this.prisma.cartItem.update({
        where: { id: item.id },
        data: { quantity },
      });
    }
    return this.getCart(userId, guestId);
  }

  async removeItem(
    userId: string | undefined,
    guestId: string | undefined,
    itemId: string,
  ) {
    const cart = await this.resolveCart(userId, guestId);
    await this.prisma.cartItem.deleteMany({
      where: { id: itemId, cartId: cart.id },
    });
    return this.getCart(userId, guestId);
  }

  async clearCart(userId?: string, guestId?: string) {
    const cart = await this.resolveCart(userId, guestId);
    await this.prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
    return { cleared: true };
  }

  async mergeGuestCart(userId: string, guestId: string) {
    const guestCart = await this.prisma.cart.findUnique({
      where: { guestId },
      include: { items: true },
    });
    if (!guestCart || guestCart.items.length === 0) {
      return this.getCart(userId);
    }
    const userCart = await this.resolveCart(userId);
    for (const item of guestCart.items) {
      const existing = await this.prisma.cartItem.findFirst({
        where: {
          cartId: userCart.id,
          productId: item.productId,
          variantId: item.variantId,
        },
      });
      if (existing) {
        await this.prisma.cartItem.update({
          where: { id: existing.id },
          data: { quantity: existing.quantity + item.quantity },
        });
      } else {
        await this.prisma.cartItem.create({
          data: {
            cartId: userCart.id,
            productId: item.productId,
            variantId: item.variantId,
            quantity: item.quantity,
          },
        });
      }
    }
    await this.prisma.cart.delete({ where: { id: guestCart.id } });
    return this.getCart(userId);
  }
}

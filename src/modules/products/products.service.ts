import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service.js';
import { NOT_DELETED } from '../../common/utils/prisma-filters.js';
import {
  CloudinaryService,
  type UploadedImageFile,
} from '../../integrations/cloudinary/cloudinary.service.js';
import type {
  CreateProductDto,
  ProductQueryDto,
  UpdateProductDto,
} from './dto/product.dto.js';

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cloudinary: CloudinaryService,
  ) {}

  private publicSelect() {
    return {
      id: true,
      name: true,
      slug: true,
      sku: true,
      shortDescription: true,
      description: true,
      price: true,
      compareAtPrice: true,
      tags: true,
      weightGrams: true,
      dimensions: true,
      seoTitle: true,
      seoDescription: true,
      seoKeywords: true,
      status: true,
      isFeatured: true,
      isBestseller: true,
      salesCount: true,
      averageRating: true,
      reviewCount: true,
      createdAt: true,
      updatedAt: true,
      images: {
        select: { id: true, url: true, alt: true, sortOrder: true },
        orderBy: { sortOrder: 'asc' as const },
      },
      variants: true,
      categories: { include: { category: true } },
      inventory: {
        select: { quantityAvailable: true, quantityReserved: true },
      },
    };
  }

  async findAll(query: ProductQueryDto) {
    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;

    const where: Prisma.ProductWhereInput = {
      AND: [NOT_DELETED],
      status: 'ACTIVE',
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { description: { contains: query.search, mode: 'insensitive' } },
              { sku: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(query.category
        ? { categories: { some: { category: { slug: query.category } } } }
        : {}),
      ...(query.collection
        ? { collections: { some: { collection: { slug: query.collection } } } }
        : {}),
      ...(query.tag ? { tags: { has: query.tag } } : {}),
      ...(query.featured !== undefined ? { isFeatured: query.featured } : {}),
      ...(query.bestseller !== undefined
        ? { isBestseller: query.bestseller }
        : {}),
      ...(query.minPrice !== undefined || query.maxPrice !== undefined
        ? {
            price: {
              ...(query.minPrice !== undefined ? { gte: query.minPrice } : {}),
              ...(query.maxPrice !== undefined ? { lte: query.maxPrice } : {}),
            },
          }
        : {}),
      ...(query.inStock ? { inventory: { quantityAvailable: { gt: 0 } } } : {}),
    };

    let orderBy: Prisma.ProductOrderByWithRelationInput = { createdAt: 'desc' };
    if (query.sort === 'price_asc') orderBy = { price: 'asc' };
    else if (query.sort === 'price_desc') orderBy = { price: 'desc' };
    else if (query.sort === 'popular') orderBy = { salesCount: 'desc' };

    const [items, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        select: this.publicSelect(),
        orderBy,
        skip,
        take: limit,
      }),
      this.prisma.product.count({ where }),
    ]);

    return {
      items,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findBySlug(slug: string) {
    const product = await this.prisma.product.findFirst({
      where: { slug, AND: [NOT_DELETED], status: 'ACTIVE' },
      select: this.publicSelect(),
    });
    if (!product) throw new NotFoundException('Product not found');

    const categoryIds = product.categories.map((c) => c.categoryId);
    const related = await this.prisma.product.findMany({
      where: {
        id: { not: product.id },
        AND: [NOT_DELETED],
        status: 'ACTIVE',
        ...(categoryIds.length > 0
          ? { categories: { some: { categoryId: { in: categoryIds } } } }
          : {}),
      },
      select: this.publicSelect(),
      take: 4,
    });

    return { product, related };
  }

  async create(dto: CreateProductDto) {
    const existing = await this.prisma.product.findFirst({
      where: { OR: [{ slug: dto.slug }, { sku: dto.sku }] },
    });
    if (existing) {
      throw new ConflictException('Product with this slug or SKU already exists');
    }

    return this.prisma.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          name: dto.name,
          slug: dto.slug,
          sku: dto.sku,
          shortDescription: dto.shortDescription,
          description: dto.description,
          price: dto.price,
          compareAtPrice: dto.compareAtPrice,
          costPrice: dto.costPrice,
          tags: dto.tags || [],
          weightGrams: dto.weightGrams,
          dimensions: (dto.dimensions as Prisma.InputJsonValue) ?? undefined,
          seoTitle: dto.seoTitle,
          seoDescription: dto.seoDescription,
          seoKeywords: dto.seoKeywords || [],
          status: dto.status || 'ACTIVE',
          isFeatured: dto.isFeatured ?? false,
          isBestseller: dto.isBestseller ?? false,
          ...(dto.categoryIds?.length
            ? {
                categories: {
                  create: dto.categoryIds.map((categoryId) => ({ categoryId })),
                },
              }
            : {}),
        },
      });

      const initialStock = dto.stock ?? 0;
      const inventory = await tx.inventory.create({
        data: {
          productId: product.id,
          sku: product.sku,
          quantityAvailable: initialStock,
        },
      });

      if (initialStock > 0) {
        await tx.inventoryTransaction.create({
          data: {
            inventoryId: inventory.id,
            type: 'RESTOCK',
            quantity: initialStock,
            note: 'Initial stock on product creation',
          },
        });
      }

      return product;
    });
  }

  async update(id: string, dto: UpdateProductDto) {
    const existing = await this.prisma.product.findUnique({ where: { id } });
    if (!existing || existing.deletedAt) {
      throw new NotFoundException('Product not found');
    }

    const updated = await this.prisma.product.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.slug !== undefined ? { slug: dto.slug } : {}),
        ...(dto.shortDescription !== undefined
          ? { shortDescription: dto.shortDescription }
          : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.price !== undefined ? { price: dto.price } : {}),
        ...(dto.compareAtPrice !== undefined
          ? { compareAtPrice: dto.compareAtPrice }
          : {}),
        ...(dto.costPrice !== undefined ? { costPrice: dto.costPrice } : {}),
        ...(dto.tags !== undefined ? { tags: dto.tags } : {}),
        ...(dto.seoTitle !== undefined ? { seoTitle: dto.seoTitle } : {}),
        ...(dto.seoDescription !== undefined
          ? { seoDescription: dto.seoDescription }
          : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.isFeatured !== undefined ? { isFeatured: dto.isFeatured } : {}),
        ...(dto.isBestseller !== undefined
          ? { isBestseller: dto.isBestseller }
          : {}),
      },
    });

    if (dto.stock !== undefined) {
      await this.prisma.inventory.upsert({
        where: { productId: id },
        update: { quantityAvailable: dto.stock },
        create: {
          productId: id,
          sku: updated.sku,
          quantityAvailable: dto.stock,
          quantityReserved: 0,
        },
      });
    }

    return updated;
  }

  async softDelete(id: string) {
    const existing = await this.prisma.product.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Product not found');
    await this.prisma.product.update({
      where: { id },
      data: { deletedAt: new Date(), status: 'ARCHIVED' },
    });
    return { deleted: true };
  }

  async uploadImages(
    productId: string,
    files: UploadedImageFile[],
  ) {
    const product = await this.prisma.product.findUnique({ where: { id: productId } });
    if (!product) throw new NotFoundException('Product not found');

    const count = await this.prisma.productImage.count({ where: { productId } });
    const uploaded = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (this.cloudinary.isConfigured()) {
        const { url, publicId } = await this.cloudinary.uploadProductImage(file);
        const img = await this.prisma.productImage.create({
          data: {
            productId,
            url,
            cloudinaryPublicId: publicId,
            alt: product.name,
            sortOrder: count + i,
          },
          select: { id: true, url: true, alt: true, sortOrder: true },
        });
        uploaded.push(img);
      } else {
        this.cloudinary.validateFile(file);
        const id = crypto.randomUUID();
        const img = await this.prisma.productImage.create({
          data: {
            id,
            productId,
            url: `/api/v1/products/images/${id}`,
            cloudinaryPublicId: `db:${id}`,
            data: new Uint8Array(file.buffer),
            mimeType: file.mimetype,
            alt: product.name,
            sortOrder: count + i,
          },
          select: { id: true, url: true, alt: true, sortOrder: true },
        });
        uploaded.push(img);
      }
    }
    return uploaded;
  }

  async getImageBinary(imageId: string) {
    const img = await this.prisma.productImage.findUnique({
      where: { id: imageId },
      select: { data: true, mimeType: true },
    });
    if (!img || !img.data) throw new NotFoundException('Image not found');
    return {
      data: Buffer.from(img.data),
      mimeType: img.mimeType || 'image/webp',
    };
  }

  async deleteImage(productId: string, imageId: string) {
    const img = await this.prisma.productImage.findFirst({
      where: { id: imageId, productId },
    });
    if (!img) throw new NotFoundException('Image not found');
    if (img.cloudinaryPublicId && !img.cloudinaryPublicId.startsWith('db:')) {
      await this.cloudinary.deleteImage(img.cloudinaryPublicId);
    }
    await this.prisma.productImage.delete({ where: { id: imageId } });
    return { deleted: true };
  }
}

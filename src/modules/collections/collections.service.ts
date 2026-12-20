import { NOT_DELETED } from '../../common/utils/prisma-filters.js';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsNumber, IsOptional, IsString, Matches, MinLength } from 'class-validator';
import { PrismaService } from '../../database/prisma.service.js';

export class CreateCollectionDto {
  @ApiProperty()
  @IsString()
  @MinLength(2)
  name: string;

  @ApiProperty()
  @Matches(/^[a-z0-9-]+$/)
  slug: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  ruleMaxPrice?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  ruleTag?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  seoTitle?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  seoDescription?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  sortOrder?: number;
}

@Injectable()
export class CollectionsService {
  constructor(private readonly prisma: PrismaService) {}

  findAll() {
    return this.prisma.collection.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
    });
  }

  async findBySlug(slug: string) {
    const col = await this.prisma.collection.findUnique({
      where: { slug },
      include: {
        products: {
          include: {
            product: {
              include: { images: { orderBy: { sortOrder: 'asc' } } },
            },
          },
        },
      },
    });
    if (!col || !col.isActive) throw new NotFoundException('Collection not found');

    // If collection has dynamic rule (e.g. ruleMaxPrice or ruleTag), also match products dynamically
    const dynamicProducts =
      col.ruleMaxPrice || col.ruleTag
        ? await this.prisma.product.findMany({
            where: {
              AND: [NOT_DELETED],
              status: 'ACTIVE',
              ...(col.ruleMaxPrice ? { price: { lte: col.ruleMaxPrice } } : {}),
              ...(col.ruleTag ? { tags: { has: col.ruleTag } } : {}),
            },
            include: { images: { orderBy: { sortOrder: 'asc' } } },
          })
        : [];

    const mappedProducts = col.products.map((p) => p.product);
    const mergedMap = new Map<string, (typeof mappedProducts)[number]>();
    for (const p of [...mappedProducts, ...dynamicProducts]) {
      mergedMap.set(p.id, p);
    }

    return {
      collection: col,
      products: Array.from(mergedMap.values()),
    };
  }

  async create(dto: CreateCollectionDto) {
    const exists = await this.prisma.collection.findUnique({ where: { slug: dto.slug } });
    if (exists) throw new ConflictException('Collection slug already exists');
    return this.prisma.collection.create({ data: dto });
  }

  async remove(id: string) {
    await this.prisma.collection.delete({ where: { id } });
    return { deleted: true };
  }
}

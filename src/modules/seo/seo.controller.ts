import { NOT_DELETED } from '../../common/utils/prisma-filters.js';
import { Body, Controller, Get, NotFoundException, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString } from 'class-validator';
import { Public, Roles } from '../../common/decorators/auth.decorators.js';
import { PrismaService } from '../../database/prisma.service.js';

class CreateRedirectDto {
  @ApiProperty({ example: '/old-gift-url' })
  @IsString()
  source: string;

  @ApiProperty({ example: '/products/golden-rose' })
  @IsString()
  destination: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  permanent?: boolean;
}

@ApiTags('SEO')
@Controller('seo')
export class SeoController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get('products/:slug')
  @ApiOperation({ summary: 'Get SEO metadata and structured data fields for a product' })
  async productSeo(@Param('slug') slug: string) {
    const p = await this.prisma.product.findFirst({
      where: { slug, AND: [NOT_DELETED], status: 'ACTIVE' },
      include: {
        images: { orderBy: { sortOrder: 'asc' }, take: 1 },
        inventory: { select: { quantityAvailable: true } },
      },
    });
    if (!p) throw new NotFoundException('Product not found');

    return {
      slug: p.slug,
      canonicalPath: `/products/${p.slug}`,
      seoTitle: p.seoTitle || `${p.name} | YourSecretSanta`,
      seoDescription: p.seoDescription || p.shortDescription || p.description.slice(0, 155),
      seoKeywords: p.seoKeywords,
      structuredData: {
        '@type': 'Product',
        name: p.name,
        sku: p.sku,
        price: Number(p.price),
        priceCurrency: 'INR',
        availability:
          (p.inventory?.quantityAvailable ?? 0) > 0 ? 'InStock' : 'OutOfStock',
        image: p.images[0]?.url || null,
        ratingValue: Number(p.averageRating),
        reviewCount: p.reviewCount,
      },
    };
  }

  @Public()
  @Get('categories/:slug')
  @ApiOperation({ summary: 'Get SEO metadata for a category' })
  async categorySeo(@Param('slug') slug: string) {
    const c = await this.prisma.category.findFirst({
      where: { slug, AND: [NOT_DELETED], isActive: true },
    });
    if (!c) throw new NotFoundException('Category not found');

    return {
      slug: c.slug,
      canonicalPath: `/collections/${c.slug}`,
      seoTitle: c.seoTitle || `${c.name} | YourSecretSanta`,
      seoDescription: c.seoDescription || c.description || '',
      seoKeywords: c.seoKeywords,
    };
  }

  @Public()
  @Get('collections/:slug')
  @ApiOperation({ summary: 'Get SEO metadata for a collection' })
  async collectionSeo(@Param('slug') slug: string) {
    const col = await this.prisma.collection.findFirst({
      where: { slug, isActive: true },
    });
    if (!col) throw new NotFoundException('Collection not found');

    return {
      slug: col.slug,
      canonicalPath: `/collections/${col.slug}`,
      seoTitle: col.seoTitle || `${col.name} | YourSecretSanta`,
      seoDescription: col.seoDescription || col.description || '',
    };
  }

  @Public()
  @Get('sitemap')
  @ApiOperation({ summary: 'Get all active product, category, and collection slugs for Next.js sitemap' })
  async sitemapData() {
    const [products, categories, collections] = await Promise.all([
      this.prisma.product.findMany({
        where: { AND: [NOT_DELETED], status: 'ACTIVE' },
        select: { slug: true, updatedAt: true },
      }),
      this.prisma.category.findMany({
        where: { AND: [NOT_DELETED], isActive: true },
        select: { slug: true, updatedAt: true },
      }),
      this.prisma.collection.findMany({
        where: { isActive: true },
        select: { slug: true, updatedAt: true },
      }),
    ]);
    return { products, categories, collections };
  }

  @Public()
  @Get('redirects')
  @ApiOperation({ summary: 'List active URL redirect rules' })
  redirects() {
    return this.prisma.redirectRule.findMany({ where: { isActive: true } });
  }

  @Post('redirects')
  @ApiBearerAuth()
  @Roles('SUPER_ADMIN', 'ADMIN')
  @ApiOperation({ summary: 'Create URL redirect rule (Admin)' })
  createRedirect(@Body() dto: CreateRedirectDto) {
    return this.prisma.redirectRule.create({
      data: {
        source: dto.source,
        destination: dto.destination,
        permanent: dto.permanent ?? true,
      },
    });
  }
}

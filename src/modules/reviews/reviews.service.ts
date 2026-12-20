import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, IsUUID, Max, Min, MinLength } from 'class-validator';
import { PrismaService } from '../../database/prisma.service.js';

export class CreateReviewDto {
  @ApiProperty()
  @IsUUID('4')
  productId: string;

  @ApiProperty({ minimum: 1, maximum: 5 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  rating: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  title?: string;

  @ApiProperty()
  @IsString()
  @MinLength(10)
  comment: string;
}

@Injectable()
export class ReviewsService {
  constructor(private readonly prisma: PrismaService) {}

  findApprovedByProduct(productId: string) {
    return this.prisma.review.findMany({
      where: { productId, isApproved: true },
      include: { user: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async create(userId: string, dto: CreateReviewDto) {
    const existing = await this.prisma.review.findUnique({
      where: { productId_userId: { productId: dto.productId, userId } },
    });
    if (existing) {
      throw new ConflictException('You have already reviewed this product');
    }

    const deliveredOrder = await this.prisma.order.findFirst({
      where: {
        userId,
        status: 'DELIVERED',
        items: { some: { productId: dto.productId } },
      },
    });
    if (!deliveredOrder) {
      throw new BadRequestException(
        'Only customers with a delivered order for this product can submit a verified review',
      );
    }

    return this.prisma.review.create({
      data: {
        productId: dto.productId,
        userId,
        rating: dto.rating,
        title: dto.title || null,
        comment: dto.comment,
        isVerifiedPurchase: true,
        isApproved: false,
      },
    });
  }

  async moderate(reviewId: string, isApproved: boolean) {
    const review = await this.prisma.review.update({
      where: { id: reviewId },
      data: { isApproved },
    });

    const agg = await this.prisma.review.aggregate({
      where: { productId: review.productId, isApproved: true },
      _avg: { rating: true },
      _count: { id: true },
    });

    await this.prisma.product.update({
      where: { id: review.productId },
      data: {
        averageRating: agg._avg.rating || 0,
        reviewCount: agg._count.id,
      },
    });

    return review;
  }
}

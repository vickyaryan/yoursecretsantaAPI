import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';
import { Public, Roles } from '../../common/decorators/auth.decorators.js';
import { CurrentUser, type AuthUser } from '../../common/decorators/current-user.decorator.js';
import { CreateReviewDto, ReviewsService } from './reviews.service.js';

class ModerateReviewDto {
  @IsBoolean()
  isApproved: boolean;
}

@ApiTags('Reviews')
@Controller('reviews')
export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Public()
  @Get('product/:productId')
  @ApiOperation({ summary: 'Get approved reviews for a product' })
  findByProduct(@Param('productId', ParseUUIDPipe) productId: string) {
    return this.reviewsService.findApprovedByProduct(productId);
  }

  @Post()
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Submit a verified-purchase product review' })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateReviewDto) {
    return this.reviewsService.create(user.userId, dto);
  }

  @Patch(':id/moderate')
  @ApiBearerAuth()
  @Roles('SUPER_ADMIN', 'ADMIN')
  @ApiOperation({ summary: 'Approve or reject a review (Admin)' })
  moderate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ModerateReviewDto,
  ) {
    return this.reviewsService.moderate(id, dto.isApproved);
  }
}

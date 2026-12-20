import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public, Roles } from '../../common/decorators/auth.decorators.js';
import type { UploadedImageFile } from '../../integrations/cloudinary/cloudinary.service.js';
import {
  CreateProductDto,
  ProductQueryDto,
  UpdateProductDto,
} from './dto/product.dto.js';
import { ProductsService } from './products.service.js';

@ApiTags('Products')
@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'List products with search, filtering, sorting, and pagination' })
  findAll(@Query() query: ProductQueryDto) {
    return this.productsService.findAll(query);
  }

  @Public()
  @Get('images/:imageId')
  @ApiOperation({ summary: 'Serve uploaded product image from database' })
  async serveImage(
    @Param('imageId', ParseUUIDPipe) imageId: string,
    @Res() res: Response,
  ) {
    const { data, mimeType } = await this.productsService.getImageBinary(imageId);
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(data);
  }

  @Public()
  @Get(':slug')
  @ApiOperation({ summary: 'Get product details by slug with related products' })
  findBySlug(@Param('slug') slug: string) {
    return this.productsService.findBySlug(slug);
  }

  @Post()
  @ApiBearerAuth()
  @Roles('SUPER_ADMIN', 'ADMIN', 'PRODUCT_MANAGER')
  @ApiOperation({ summary: 'Create a new product (Admin / Product Manager)' })
  create(@Body() dto: CreateProductDto) {
    return this.productsService.create(dto);
  }

  @Patch(':id')
  @ApiBearerAuth()
  @Roles('SUPER_ADMIN', 'ADMIN', 'PRODUCT_MANAGER')
  @ApiOperation({ summary: 'Update a product by ID' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.productsService.update(id, dto);
  }

  @Delete(':id')
  @ApiBearerAuth()
  @Roles('SUPER_ADMIN', 'ADMIN', 'PRODUCT_MANAGER')
  @ApiOperation({ summary: 'Soft-delete a product by ID' })
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.productsService.softDelete(id);
  }

  @Post(':id/images')
  @ApiBearerAuth()
  @Roles('SUPER_ADMIN', 'ADMIN', 'PRODUCT_MANAGER')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FilesInterceptor('files', 8))
  @ApiOperation({ summary: 'Upload up to 8 product images to Cloudinary' })
  uploadImages(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFiles() files: UploadedImageFile[],
  ) {
    return this.productsService.uploadImages(id, files);
  }

  @Delete(':id/images/:imageId')
  @ApiBearerAuth()
  @Roles('SUPER_ADMIN', 'ADMIN', 'PRODUCT_MANAGER')
  @ApiOperation({ summary: 'Delete product image from Cloudinary and DB' })
  deleteImage(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
  ) {
    return this.productsService.deleteImage(id, imageId);
  }
}

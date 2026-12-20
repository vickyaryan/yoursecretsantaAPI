import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { Public, Roles } from '../../common/decorators/auth.decorators.js';
import { ShippingService } from './shipping.service.js';

class CreateShipmentDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  trackingNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  trackingUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  status?: 'PENDING' | 'LABEL_CREATED' | 'PICKED_UP' | 'IN_TRANSIT' | 'OUT_FOR_DELIVERY' | 'DELIVERED';
}

@ApiTags('Shipping')
@Controller('shipping')
export class ShippingController {
  constructor(private readonly shippingService: ShippingService) {}

  @Public()
  @Get('serviceability')
  @ApiOperation({ summary: 'Check pincode delivery serviceability and ETA' })
  check(@Query('pincode') pincode: string) {
    return this.shippingService.checkPincode(pincode);
  }

  @Get(':orderId/tracking')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get shipment tracking for an order' })
  tracking(@Param('orderId', ParseUUIDPipe) orderId: string) {
    return this.shippingService.getTracking(orderId);
  }

  @Post(':orderId/shipment')
  @ApiBearerAuth()
  @Roles('SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER')
  @ApiOperation({ summary: 'Create or update shipment tracking (Admin/Order Manager)' })
  upsertShipment(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: CreateShipmentDto,
  ) {
    return this.shippingService.createOrUpdateShipment(orderId, dto);
  }
}

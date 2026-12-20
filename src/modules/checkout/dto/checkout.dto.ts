import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

class CheckoutAddressDto {
  @ApiProperty()
  @IsString()
  @MinLength(5)
  line1: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  line2?: string;

  @ApiProperty()
  @IsString()
  @MinLength(2)
  city: string;

  @ApiProperty()
  @IsString()
  @MinLength(2)
  state: string;

  @ApiProperty()
  @Matches(/^\d{6}$/)
  pincode: string;
}

class CheckoutItemDto {
  @ApiProperty()
  @IsUUID('4')
  productId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('4')
  variantId?: string;

  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  quantity: number;
}

export class CheckoutDto {
  @ApiProperty()
  @IsString()
  @MinLength(2)
  customerName: string;

  @ApiProperty()
  @IsEmail()
  customerEmail: string;

  @ApiProperty()
  @Matches(/^[6-9]\d{9}$/)
  customerPhone: string;

  @ApiProperty({ type: CheckoutAddressDto })
  @ValidateNested()
  @Type(() => CheckoutAddressDto)
  shippingAddress: CheckoutAddressDto;

  @ApiProperty({ type: [CheckoutItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CheckoutItemDto)
  items: CheckoutItemDto[];

  @ApiProperty({ enum: ['RAZORPAY', 'CASHFREE', 'COD'] })
  @IsEnum(['RAZORPAY', 'CASHFREE', 'COD'])
  paymentMethod: 'RAZORPAY' | 'CASHFREE' | 'COD';

  @ApiPropertyOptional({ enum: ['STANDARD', 'QUICK'], default: 'STANDARD' })
  @IsOptional()
  @IsEnum(['STANDARD', 'QUICK'])
  shippingMethod?: 'STANDARD' | 'QUICK';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  couponCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  idempotencyKey?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

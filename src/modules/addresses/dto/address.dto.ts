import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, Matches, MinLength } from 'class-validator';

export class CreateAddressDto {
  @ApiPropertyOptional({ example: 'Home' })
  @IsOptional()
  @IsString()
  label?: string;

  @ApiProperty({ example: 'Aarav Sharma' })
  @IsString()
  @MinLength(2)
  fullName: string;

  @ApiProperty({ example: '9876543210' })
  @Matches(/^[6-9]\d{9}$/)
  phone: string;

  @ApiProperty({ example: '42 Rose Garden Road' })
  @IsString()
  @MinLength(5)
  line1: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  line2?: string;

  @ApiProperty({ example: 'New Delhi' })
  @IsString()
  @MinLength(2)
  city: string;

  @ApiProperty({ example: 'Delhi' })
  @IsString()
  @MinLength(2)
  state: string;

  @ApiProperty({ example: '110001' })
  @Matches(/^\d{6}$/)
  pincode: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

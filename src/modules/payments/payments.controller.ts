import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsString, IsUUID } from 'class-validator';
import type { Request } from 'express';
import { Public, Roles } from '../../common/decorators/auth.decorators.js';
import { PaymentsService } from './payments.service.js';

class CreateRazorpayOrderDto {
  @ApiProperty()
  @IsUUID('4')
  orderId: string;
}

class VerifyRazorpayDto {
  @ApiProperty()
  @IsUUID('4')
  orderId: string;

  @ApiProperty()
  @IsString()
  razorpay_order_id: string;

  @ApiProperty()
  @IsString()
  razorpay_payment_id: string;

  @ApiProperty()
  @IsString()
  razorpay_signature: string;
}

@ApiTags('Payments')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Public()
  @Post('create-order')
  @ApiOperation({ summary: 'Create a server-side Razorpay order' })
  createOrder(@Body() dto: CreateRazorpayOrderDto) {
    return this.paymentsService.createOrder(dto.orderId);
  }

  @Public()
  @Post('verify')
  @ApiOperation({ summary: 'Verify Razorpay payment signature server-side' })
  verify(@Body() dto: VerifyRazorpayDto) {
    return this.paymentsService.verifyPayment(dto);
  }

  @Public()
  @Post('webhook')
  @ApiOperation({ summary: 'Razorpay webhook handler (raw body HMAC verification)' })
  webhook(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('x-razorpay-signature') signature: string,
    @Headers('x-razorpay-event-id') eventId?: string,
  ) {
    const raw = req.rawBody || Buffer.from(JSON.stringify(req.body));
    return this.paymentsService.handleWebhook(raw, signature, eventId);
  }

  @Get(':id')
  @ApiBearerAuth()
  @Roles('SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER')
  @ApiOperation({ summary: 'Get payment details by ID' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.paymentsService.findById(id);
  }
}

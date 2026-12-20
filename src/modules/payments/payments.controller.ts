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
import { IsOptional, IsString, IsUUID } from 'class-validator';
import type { Request } from 'express';
import { Public, Roles } from '../../common/decorators/auth.decorators.js';
import { PaymentsService } from './payments.service.js';

class CreateCashfreeOrderDto {
  @ApiProperty()
  @IsUUID('4')
  orderId: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  returnUrl?: string;
}

class VerifyCashfreeDto {
  @ApiProperty()
  @IsUUID('4')
  orderId: string;
}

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

  @Public()
  @Post('cashfree/create-order')
  @ApiOperation({ summary: 'Create a server-side Cashfree payment order' })
  createCashfreeOrder(@Body() dto: CreateCashfreeOrderDto) {
    return this.paymentsService.createCashfreeOrder(dto.orderId, dto.returnUrl);
  }

  @Public()
  @Post('cashfree/verify')
  @ApiOperation({ summary: 'Verify Cashfree payment status server-side' })
  verifyCashfree(@Body() dto: VerifyCashfreeDto) {
    return this.paymentsService.verifyCashfreePayment(dto.orderId);
  }

  @Public()
  @Post('cashfree/webhook')
  @ApiOperation({ summary: 'Cashfree webhook handler' })
  cashfreeWebhook(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('x-webhook-signature') signature: string,
    @Headers('x-webhook-timestamp') timestamp: string,
  ) {
    const raw = req.rawBody || Buffer.from(JSON.stringify(req.body));
    return this.paymentsService.handleCashfreeWebhook(raw, signature, timestamp);
  }

  @Get(':id')
  @ApiBearerAuth()
  @Roles('SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER')
  @ApiOperation({ summary: 'Get payment details by ID' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.paymentsService.findById(id);
  }
}

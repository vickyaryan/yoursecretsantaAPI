import { Body, Controller, Post } from '@nestjs/common';
import { ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsEmail } from 'class-validator';
import { Public } from '../../common/decorators/auth.decorators.js';
import { PrismaService } from '../../database/prisma.service.js';

class SubscribeDto {
  @ApiProperty({ example: 'subscriber@example.com' })
  @IsEmail()
  email: string;
}

@ApiTags('Newsletter')
@Controller('newsletter')
export class NewsletterController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Post('subscribe')
  @ApiOperation({ summary: 'Subscribe to gifting newsletter' })
  async subscribe(@Body() dto: SubscribeDto) {
    const email = dto.email.toLowerCase().trim();
    await this.prisma.newsletterSubscriber.upsert({
      where: { email },
      update: { isActive: true },
      create: { email },
    });
    return { subscribed: true };
  }
}

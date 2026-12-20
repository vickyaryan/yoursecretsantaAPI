import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../common/decorators/auth.decorators.js';
import { PrismaService } from '../database/prisma.service.js';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Liveness probe' })
  liveness() {
    return { status: 'ok', service: 'YourSecretSantaAPI' };
  }

  @Public()
  @Get('ready')
  @ApiOperation({ summary: 'Readiness probe (MongoDB connectivity)' })
  async readiness() {
    try {
      await Promise.race([
        this.prisma.$runCommandRaw({ ping: 1 }),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('DB ping timeout')), 3000),
        ),
      ]);
      return { status: 'ready', database: 'connected' };
    } catch {
      throw new ServiceUnavailableException('Database not ready');
    }
  }
}

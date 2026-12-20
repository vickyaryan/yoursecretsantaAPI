import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    super({
      log:
        process.env.NODE_ENV === 'development'
          ? ['warn', 'error']
          : ['error'],
    });
  }

  async onModuleInit() {
    if (process.env.SKIP_DB_CONNECT === 'true') return;
    try {
      await this.$connect();
    } catch (err) {
      console.warn('Database connection deferred or unavailable:', err);
    }
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}

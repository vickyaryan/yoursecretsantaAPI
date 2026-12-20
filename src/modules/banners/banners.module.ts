import { Module } from '@nestjs/common';
import { BannersController } from './banners.controller.js';

@Module({
  controllers: [BannersController],
})
export class BannersModule {}

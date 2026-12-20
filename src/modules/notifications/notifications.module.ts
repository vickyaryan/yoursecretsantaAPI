import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import {
  NotificationProcessor,
  NotificationsService,
} from './notifications.service.js';

const useRedis = process.env.REDIS_ENABLED === 'true';

@Module({
  imports: useRedis ? [BullModule.registerQueue({ name: 'notifications' })] : [],
  providers: useRedis
    ? [NotificationsService, NotificationProcessor]
    : [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}

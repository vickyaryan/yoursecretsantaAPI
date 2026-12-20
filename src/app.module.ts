import { BullModule } from '@nestjs/bullmq';
import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard.js';
import { PermissionGuard } from './common/guards/permission.guard.js';
import { RolesGuard } from './common/guards/roles.guard.js';
import { CorrelationIdMiddleware } from './common/middleware/correlation-id.middleware.js';
import configuration from './config/configuration.js';
import { PrismaModule } from './database/prisma.module.js';
import { HealthModule } from './health/health.module.js';
import { AddressesModule } from './modules/addresses/addresses.module.js';
import { AdminModule } from './modules/admin/admin.module.js';
import { AnalyticsModule } from './modules/analytics/analytics.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { BannersModule } from './modules/banners/banners.module.js';
import { CartModule } from './modules/cart/cart.module.js';
import { CategoriesModule } from './modules/categories/categories.module.js';
import { CheckoutModule } from './modules/checkout/checkout.module.js';
import { CollectionsModule } from './modules/collections/collections.module.js';
import { CouponsModule } from './modules/coupons/coupons.module.js';
import { CustomerModule } from './modules/customer/customer.module.js';
import { InventoryModule } from './modules/inventory/inventory.module.js';
import { NewsletterModule } from './modules/newsletter/newsletter.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { OrdersModule } from './modules/orders/orders.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { ProductsModule } from './modules/products/products.module.js';
import { ReviewsModule } from './modules/reviews/reviews.module.js';
import { SeoModule } from './modules/seo/seo.module.js';
import { ShippingModule } from './modules/shipping/shipping.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { WishlistModule } from './modules/wishlist/wishlist.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', 'backend/.env'],
      load: [configuration],
    }),
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
        redact: ['req.headers.authorization', 'req.body.password', 'req.body.newPassword'],
      },
    }),
    ThrottlerModule.forRoot([
      {
        ttl: 60000,
        limit: 100,
      },
    ]),
    ...(process.env.REDIS_ENABLED === 'true'
      ? [
          BullModule.forRootAsync({
            inject: [ConfigService],
            useFactory: (config: ConfigService) => ({
              connection: {
                host: config.get<string>('redis.host') || 'localhost',
                port: config.get<number>('redis.port') || 6379,
                password: config.get<string>('redis.password'),
                maxRetriesPerRequest: null,
              },
            }),
          }),
        ]
      : []),
    PrismaModule,
    HealthModule,
    AuthModule,
    UsersModule,
    AddressesModule,
    ProductsModule,
    CategoriesModule,
    CollectionsModule,
    InventoryModule,
    CartModule,
    WishlistModule,
    CouponsModule,
    CustomerModule,
    CheckoutModule,
    OrdersModule,
    PaymentsModule,
    ShippingModule,
    ReviewsModule,
    NotificationsModule,
    BannersModule,
    NewsletterModule,
    AdminModule,
    AnalyticsModule,
    SeoModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: PermissionGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(CorrelationIdMiddleware).forRoutes('*');
  }
}

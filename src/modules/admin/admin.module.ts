import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { ProductsModule } from '../products/products.module.js';
import { ReviewsModule } from '../reviews/reviews.module.js';
import { AdminController } from './admin.controller.js';

@Module({
  imports: [
    InventoryModule,
    PaymentsModule,
    ProductsModule,
    OrdersModule,
    ReviewsModule,
  ],
  controllers: [AdminController],
})
export class AdminModule {}

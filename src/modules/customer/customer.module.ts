import { Module } from '@nestjs/common';
import { AddressesModule } from '../addresses/addresses.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { ReviewsModule } from '../reviews/reviews.module.js';
import { UsersModule } from '../users/users.module.js';
import { WishlistModule } from '../wishlist/wishlist.module.js';
import { CustomerController } from './customer.controller.js';

@Module({
  imports: [
    UsersModule,
    AddressesModule,
    OrdersModule,
    WishlistModule,
    ReviewsModule,
  ],
  controllers: [CustomerController],
})
export class CustomerModule {}

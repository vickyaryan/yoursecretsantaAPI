import { NOT_DELETED } from '../../common/utils/prisma-filters.js';
import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/decorators/auth.decorators.js';
import { PrismaService } from '../../database/prisma.service.js';

@ApiTags('Analytics')
@ApiBearerAuth()
@Roles('SUPER_ADMIN', 'ADMIN')
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('sales')
  @ApiOperation({ summary: 'Sales summary metrics' })
  async salesReport() {
    const [totalOrders, paidAgg, codOrders, razorpayOrders] = await Promise.all([
      this.prisma.order.count({ where: { status: { not: 'CANCELLED' } } }),
      this.prisma.order.aggregate({
        where: { status: { not: 'CANCELLED' } },
        _sum: { totalAmount: true, discountAmount: true },
        _avg: { totalAmount: true },
      }),
      this.prisma.order.count({ where: { paymentMethod: 'COD' } }),
      this.prisma.order.count({ where: { paymentMethod: 'RAZORPAY' } }),
    ]);

    return {
      totalOrders,
      grossRevenue: Number(paidAgg._sum.totalAmount || 0),
      totalDiscounts: Number(paidAgg._sum.discountAmount || 0),
      averageOrderValue: Number(paidAgg._avg.totalAmount || 0),
      paymentBreakdown: { codOrders, razorpayOrders },
    };
  }

  @Get('top-products')
  @ApiOperation({ summary: 'Top selling products' })
  topProducts() {
    return this.prisma.product.findMany({
      where: { AND: [NOT_DELETED] },
      orderBy: { salesCount: 'desc' },
      take: 10,
      select: {
        id: true,
        name: true,
        slug: true,
        price: true,
        salesCount: true,
      },
    });
  }
}

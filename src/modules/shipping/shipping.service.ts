import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';

export interface ShippingProviderInterface {
  checkServiceability(pincode: string): Promise<{
    serviceable: boolean;
    estimatedDays: number;
    provider: string;
  }>;
  createShipment(orderId: string): Promise<{
    trackingNumber: string;
    trackingUrl: string;
  }>;
}

@Injectable()
export class ShippingService {
  constructor(private readonly prisma: PrismaService) {}

  calculateShippingCost(subtotal: number): number {
    if (subtotal <= 0) return 0;
    return subtotal >= 999 ? 0 : 79;
  }

  checkPincode(pincode: string) {
    if (!/^[1-9]\d{5}$/.test(pincode)) {
      throw new BadRequestException('Invalid 6-digit Indian pincode');
    }
    const isMetro = /^(11|40|56|60|70|50|41|38)/.test(pincode);
    const estimatedDays = isMetro ? 3 : 5;
    const estimatedDeliveryDate = new Date(
      Date.now() + estimatedDays * 24 * 60 * 60 * 1000,
    ).toISOString();

    return {
      pincode,
      serviceable: true,
      estimatedDays,
      estimatedDeliveryDate,
      provider: 'SHIPROCKET_READY',
    };
  }

  async createOrUpdateShipment(
    orderId: string,
    data: {
      trackingNumber?: string;
      trackingUrl?: string;
      status?: 'PENDING' | 'LABEL_CREATED' | 'PICKED_UP' | 'IN_TRANSIT' | 'OUT_FOR_DELIVERY' | 'DELIVERED';
    },
  ) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Order not found');

    return this.prisma.shipment.upsert({
      where: { orderId },
      update: {
        ...(data.trackingNumber ? { trackingNumber: data.trackingNumber } : {}),
        ...(data.trackingUrl ? { trackingUrl: data.trackingUrl } : {}),
        ...(data.status ? { status: data.status } : {}),
      },
      create: {
        orderId,
        trackingNumber: data.trackingNumber || null,
        trackingUrl: data.trackingUrl || null,
        status: data.status || 'LABEL_CREATED',
      },
    });
  }

  async getTracking(orderId: string) {
    const shipment = await this.prisma.shipment.findUnique({ where: { orderId } });
    if (!shipment) throw new NotFoundException('Shipment not created yet');
    return shipment;
  }
}

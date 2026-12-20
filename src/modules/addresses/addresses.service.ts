import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import type { CreateAddressDto } from './dto/address.dto.js';

@Injectable()
export class AddressesService {
  constructor(private readonly prisma: PrismaService) {}

  findAll(userId: string) {
    return this.prisma.userAddress.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async create(userId: string, dto: CreateAddressDto) {
    return this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.userAddress.updateMany({
          where: { userId },
          data: { isDefault: false },
        });
      }
      return tx.userAddress.create({
        data: { ...dto, userId },
      });
    });
  }

  async remove(userId: string, id: string) {
    const addr = await this.prisma.userAddress.findFirst({
      where: { id, userId },
    });
    if (!addr) throw new NotFoundException('Address not found');
    await this.prisma.userAddress.delete({ where: { id } });
    return { deleted: true };
  }
}

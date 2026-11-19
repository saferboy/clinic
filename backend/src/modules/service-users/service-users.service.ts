import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, ServiceUserType } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateServiceUserDto, ServiceUserQueryDto, UpdateServiceUserDto } from './dto/service-user.dto';

const select = {
  id: true,
  service_id: true,
  user_id: true,
  type: true,
  value: true,
  status: true,
  created_at: true,
  updated_at: true,
  service: { select: { id: true, name: true, price: true } },
  user: { select: { id: true, full_name: true, role: { select: { id: true, name: true } } } },
} satisfies Prisma.ServiceUserSelect;

@Injectable()
export class ServiceUsersService {
  constructor(private readonly prisma: PrismaService) {}

  private assertValue(type: ServiceUserType, value: number | Prisma.Decimal) {
    if (type === 'PERCENT' && Number(value) > 100) {
      throw new BadRequestException("Foiz 0–100 oralig'ida bo'lishi kerak");
    }
  }

  async findMany(query: ServiceUserQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.ServiceUserWhereInput = {
      deleted_at: null,
      ...(query.service_id ? { service_id: query.service_id } : {}),
      ...(query.user_id ? { user_id: query.user_id } : {}),
    };
    const [data, total] = await Promise.all([
      this.prisma.serviceUser.findMany({
        where,
        select,
        orderBy: { id: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.serviceUser.count({ where }),
    ]);
    return {
      success: true,
      data,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async create(dto: CreateServiceUserDto, userId: number) {
    this.assertValue(dto.type, dto.value);

    const [service, user] = await Promise.all([
      this.prisma.service.findFirst({ where: { id: dto.service_id, deleted_at: null } }),
      this.prisma.user.findFirst({ where: { id: dto.user_id, deleted_at: null }, include: { role: true } }),
    ]);
    if (!service) throw new NotFoundException('Xizmat topilmadi');
    if (!user) throw new NotFoundException('Foydalanuvchi topilmadi');
    if (!user.role || !['Doctor', 'Nurse'].includes(user.role.name)) {
      throw new BadRequestException('Stavka faqat Doctor yoki Nurse uchun belgilanadi');
    }

    // @@unique([service_id, user_id]) — o'chirilgan yozuv bo'lsa qayta tiklanadi
    const existing = await this.prisma.serviceUser.findFirst({
      where: { service_id: dto.service_id, user_id: dto.user_id },
    });
    if (existing && !existing.deleted_at) {
      throw new BadRequestException('Bu shifokor uchun shu xizmatga stavka allaqachon belgilangan');
    }

    const data = existing
      ? await this.prisma.serviceUser.update({
          where: { id: existing.id },
          data: {
            type: dto.type,
            value: dto.value,
            status: dto.status ?? 'ACTIVE',
            deleted_at: null,
            modified_by: userId,
          },
          select,
        })
      : await this.prisma.serviceUser.create({
          data: {
            service_id: dto.service_id,
            user_id: dto.user_id,
            type: dto.type,
            value: dto.value,
            status: dto.status ?? 'ACTIVE',
            registered_by: userId,
            modified_by: userId,
          },
          select,
        });

    return { success: true, message: 'Stavka saqlandi', data };
  }

  private async findRaw(id: number) {
    const row = await this.prisma.serviceUser.findFirst({ where: { id, deleted_at: null } });
    if (!row) throw new NotFoundException('Stavka topilmadi');
    return row;
  }

  async update(id: number, dto: UpdateServiceUserDto, userId: number) {
    const row = await this.findRaw(id);
    this.assertValue(dto.type ?? row.type, dto.value ?? row.value);
    const data = await this.prisma.serviceUser.update({
      where: { id },
      data: { type: dto.type, value: dto.value, status: dto.status, modified_by: userId },
      select,
    });
    return { success: true, message: 'Stavka yangilandi', data };
  }

  async remove(id: number, userId: number) {
    await this.findRaw(id);
    await this.prisma.serviceUser.update({
      where: { id },
      data: { deleted_at: new Date(), modified_by: userId },
    });
    return { success: true, message: "Stavka o'chirildi", data: null };
  }
}

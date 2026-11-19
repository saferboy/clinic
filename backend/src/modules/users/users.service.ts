import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import * as bcrypt from 'bcrypt';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { buildXlsx } from '../../common/utils/excel.util';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { ICurrentUser } from '../../common/interfaces/current-user.interface';

import { freeUniqueValue } from '../../common/utils/soft-delete.util';
const isSuperRole = (role?: { permissions?: unknown } | null) =>
  (role?.permissions as Record<string, unknown> | null | undefined)?.all === true;

const isSuperActor = (actor: ICurrentUser) => isSuperRole(actor.role ?? { permissions: actor.role_permissions });

const USER_SORT_FIELDS = ['id', 'full_name', 'login', 'status', 'created_at', 'updated_at'] as const;

interface FindManyParams {
  page?: number;
  limit?: number;
  search?: string;
  role_id?: number;
  status?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

const userSelect = {
  id: true,
  role_id: true,
  full_name: true,
  login: true,
  phone: true,
  email: true,
  description: true,
  status: true,
  created_at: true,
  updated_at: true,
  deleted_at: true,
  role: {
    select: {
      id: true,
      name: true,
      permissions: true,
    },
  },
} satisfies Prisma.UserSelect;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Rol mavjud bo'lishi va SuperAdmin rolini faqat SuperAdmin bera olishi kerak
   */
  private async assertAssignableRole(roleId: number, actor: ICurrentUser) {
    const role = await this.prisma.userRole.findFirst({
      where: { id: roleId, deleted_at: null },
    });
    if (!role) {
      throw new NotFoundException('Role topilmadi');
    }
    if (isSuperRole(role) && !isSuperActor(actor)) {
      throw new ForbiddenException('SuperAdmin rolini faqat SuperAdmin bera oladi');
    }
  }

  /**
   * SuperAdmin foydalanuvchini faqat SuperAdmin boshqara oladi
   */
  private async assertCanManage(targetId: number, actor: ICurrentUser) {
    const target = await this.prisma.user.findFirst({
      where: { id: targetId, deleted_at: null },
      include: { role: true },
    });
    if (!target) throw new NotFoundException('User not found');
    if (isSuperRole(target.role) && !isSuperActor(actor)) {
      throw new ForbiddenException('SuperAdmin foydalanuvchini faqat SuperAdmin boshqara oladi');
    }
    return target;
  }

  async create(dto: CreateUserDto, actor: ICurrentUser) {
    if (dto.role_id) {
      await this.assertAssignableRole(dto.role_id, actor);
    }

    const password = await bcrypt.hash(dto.password, 10);
    return this.prisma.user.create({
      data: { ...dto, password },
      select: userSelect,
    });
  }

  async findMany(params: FindManyParams = {}) {
    const {
      page = 1,
      limit = 10,
      search,
      role_id,
      status,
      sortBy = 'created_at',
      sortOrder = 'desc',
    } = params;

    const safePage = Math.max(1, page || 1);
    const safeLimit = Math.min(Math.max(1, limit || 10), 100);
    const skip = (safePage - 1) * safeLimit;

    // Where shartlari
    const where: Prisma.UserWhereInput = { deleted_at: null };

    if (search) {
      where.OR = [
        { full_name: { contains: search, mode: 'insensitive' } },
        { login: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (role_id) {
      where.role_id = role_id;
    }

    if (status) {
      where.status = status as any;
    }

    // Order by
    const sortField = (USER_SORT_FIELDS as readonly string[]).includes(sortBy) ? sortBy : 'created_at';
    const orderBy: Prisma.UserOrderByWithRelationInput = {
      [sortField]: sortOrder === 'asc' ? 'asc' : 'desc',
    };

    // Parallel: data va total count
    const [data, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        orderBy,
        skip,
        take: safeLimit,
        select: userSelect,
      }),
      this.prisma.user.count({ where }),
    ]);

    return {
      data,
      meta: {
        total,
        page: safePage,
        limit: safeLimit,
        totalPages: Math.ceil(total / safeLimit),
      },
    };
  }

  /** Foydalanuvchilarni Excel ga eksport */
  async exportAll(params: { search?: string; role_id?: number; status?: string } = {}): Promise<Buffer> {
    const where: Prisma.UserWhereInput = { deleted_at: null };
    if (params.search) {
      where.OR = [
        { full_name: { contains: params.search, mode: 'insensitive' } },
        { login: { contains: params.search, mode: 'insensitive' } },
        { phone: { contains: params.search } },
      ];
    }
    if (params.role_id) where.role_id = params.role_id;
    if (params.status) where.status = params.status as any;
    const users = await this.prisma.user.findMany({ where, select: userSelect, orderBy: { full_name: 'asc' } });
    return buildXlsx(
      'Foydalanuvchilar',
      [
        { header: 'ID', key: 'id', width: 8 },
        { header: 'F.I.Sh', key: 'full_name', width: 28 },
        { header: 'Login', key: 'login', width: 18 },
        { header: 'Telefon', key: 'phone', width: 16 },
        { header: 'Email', key: 'email', width: 24 },
        { header: 'Rol', key: 'role', width: 16 },
        { header: 'Status', key: 'status', width: 12 },
      ],
      users.map((u) => ({
        id: u.id,
        full_name: u.full_name,
        login: u.login,
        phone: u.phone ?? '',
        email: u.email ?? '',
        role: u.role?.name ?? '',
        status: u.status,
      })),
    );
  }

  async getStats() {
    const grouped = await this.prisma.user.groupBy({
      by: ['role_id'],
      where: { deleted_at: null },
      _count: { _all: true },
    });

    const roleIds = grouped.map(g => g.role_id).filter((id): id is number => id !== null);
    const roles = await this.prisma.userRole.findMany({
      where: { id: { in: roleIds } },
      select: { id: true, name: true },
    });

    const total = grouped.reduce((sum, g) => sum + g._count._all, 0);

    return {
      total,
      byRole: grouped.map(g => ({
        role_id: g.role_id,
        role_name: roles.find(r => r.id === g.role_id)?.name ?? null,
        count: g._count._all,
      })),
    };
  }

  async findOne(id: number) {
    const row = await this.prisma.user.findFirst({
      where: { id, deleted_at: null },
      select: userSelect,
    });
    if (!row) throw new NotFoundException('User not found');
    return row;
  }


  async update(id: number, dto: UpdateUserDto, actor: ICurrentUser) {
    const target = await this.assertCanManage(id, actor);

    if (id === actor.id) {
      if (dto.role_id !== undefined && dto.role_id !== target.role_id) {
        throw new ForbiddenException("O'z rolingizni o'zgartira olmaysiz");
      }
      if (dto.status !== undefined && dto.status !== target.status) {
        throw new ForbiddenException("O'z statusingizni o'zgartira olmaysiz");
      }
    }

    if (dto.role_id && dto.role_id !== target.role_id) {
      await this.assertAssignableRole(dto.role_id, actor);
    }

    const data: Prisma.UserUpdateInput = { ...dto } as Prisma.UserUpdateInput;
    if (dto.password) {
      data.password = await bcrypt.hash(dto.password, 10);
    }

    return this.prisma.user.update({
      where: { id },
      data,
      select: userSelect,
    });
  }

  async remove(id: number, actor: ICurrentUser) {
    if (id === actor.id) {
      throw new BadRequestException("O'zingizni o'chira olmaysiz");
    }
    const target = await this.assertCanManage(id, actor);
    return this.prisma.user.update({
      where: { id },
      data: {
        deleted_at: new Date(),
        // login/email bo'shatiladi — shu login bilan yangi foydalanuvchi yaratish mumkin bo'lsin
        login: freeUniqueValue(target.login, id, 50),
        email: target.email ? freeUniqueValue(target.email, id, 100) : null,
        token_version: { increment: 1 },
      },
      select: userSelect,
    });
  }

  /**
   * Admin tomonidan foydalanuvchi parolini tiklash
   */
  async resetPassword(id: number, actor: ICurrentUser, customPassword?: string) {
    await this.assertCanManage(id, actor);

    // Parol berilmagan bo'lsa — tasodifiy vaqtinchalik parol (faqat shu javobda qaytariladi)
    const password = customPassword || randomBytes(6).toString('base64url');
    const hashedPassword = await bcrypt.hash(password, 10);

    const updatedUser = await this.prisma.user.update({
      where: { id },
      // token_version oshiriladi — foydalanuvchining eski sessiyalari bekor bo'ladi
      data: { password: hashedPassword, token_version: { increment: 1 } },
      select: userSelect,
    });

    return {
      ...updatedUser,
      tempPassword: password,
    };
  }
}


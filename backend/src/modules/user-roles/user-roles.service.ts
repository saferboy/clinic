import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateUserRoleDto } from './dto/create-user-role.dto';
import { UpdateUserRoleDto } from './dto/update-user-role.dto';
import { GetUserRolesQueryDto } from './dto/get-user-roles-query.dto';
import { ICurrentUser } from '../../common/interfaces/current-user.interface';
import { isSuperPermissions, normalizePermissions } from '../../common/utils/permissions.util';

import { freeUniqueValue } from '../../common/utils/soft-delete.util';
const actorIsSuper = (user: ICurrentUser) =>
  isSuperPermissions(user.role?.permissions ?? user.role_permissions);

const select = {
  id: true,
  name: true,
  description: true,
  permissions: true,
  status: true,
  created_at: true,
  updated_at: true,
  registered_by: true,
  modified_by: true,
};

@Injectable()
export class UserRolesService {
  private readonly logger = new Logger(UserRolesService.name);

  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateUserRoleDto, user: ICurrentUser) {
    // Unikal nomni tekshirish @IsUnique decorator orqali avtomatik bajariladi

    this.logger.log(`Rol yaratmoqda: ${user.login} (${user.role_name})`);

    return this.prisma.userRole.create({
      data: {
        name: dto.name,
        description: dto.description,
        permissions: normalizePermissions(dto.permissions ?? {}, actorIsSuper(user)) as any,
        status: dto.status || 'ACTIVE',
        registered_by: user.id,
        modified_by: user.id,
      },
      select,
    });
  }

  async findMany(query: GetUserRolesQueryDto) {
    const where: any = { deleted_at: null };

    if (query.status) {
      where.status = query.status;
    }

    if (query.search) {
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { description: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const skip = (query.page! - 1) * query.limit!;
    const take = Math.min(query.limit!, 100);
    const orderBy = { [query.sortBy!]: query.sortOrder! };

    const [data, total] = await Promise.all([
      this.prisma.userRole.findMany({ where, skip, take, orderBy, select }),
      this.prisma.userRole.count({ where }),
    ]);

    return {
      data,
      pagination: {
        page: query.page,
        limit: take,
        total,
        totalPages: Math.ceil(total / take),
        hasNextPage: skip + take < total,
        hasPrevPage: query.page! > 1,
      },
    };
  }

  async findAll() {
    return this.prisma.userRole.findMany({
      where: { deleted_at: null, status: 'ACTIVE' },
      orderBy: { name: 'asc' },
      select,
    });
  }

  async findOne(id: number) {
    const row = await this.prisma.userRole.findFirst({
      where: { id, deleted_at: null },
      select,
    });
    if (!row) throw new NotFoundException('Rol topilmadi');
    return row;
  }

  private async findRaw(id: number) {
    const row = await this.prisma.userRole.findFirst({
      where: { id, deleted_at: null },
    });
    if (!row) throw new NotFoundException('Rol topilmadi');
    return row;
  }

  async update(id: number, dto: UpdateUserRoleDto, user: ICurrentUser) {
    const role = await this.findRaw(id);

    // SuperAdmin roli (all) ni faqat SuperAdmin o'zgartira oladi, uni ham nofaol qilib bo'lmaydi
    if (isSuperPermissions(role.permissions)) {
      if (!actorIsSuper(user)) {
        throw new ForbiddenException("SuperAdmin rolini o'zgartirib bo'lmaydi");
      }
      if (dto.permissions !== undefined && !isSuperPermissions(dto.permissions)) {
        throw new BadRequestException("SuperAdmin rolining ruxsatlarini kamaytirib bo'lmaydi");
      }
      if (dto.status !== undefined && dto.status !== 'ACTIVE') {
        throw new BadRequestException("SuperAdmin rolini nofaol qilib bo'lmaydi");
      }
    }

    // O'z rolini o'zgartirish orqali huquqni oshirishni oldini olish
    if (user.role_id === id && !actorIsSuper(user) && dto.permissions !== undefined) {
      throw new ForbiddenException("O'z rolingiz ruxsatlarini o'zgartira olmaysiz");
    }

    const permissions =
      dto.permissions !== undefined ? normalizePermissions(dto.permissions, actorIsSuper(user)) : undefined;


    return this.prisma.userRole.update({
      where: { id },
      data: {
        name: dto.name,
        description: dto.description,
        permissions: permissions as any,
        status: dto.status,
        modified_by: user.id,
      },
      select,
    });
  }

  async remove(id: number, user?: ICurrentUser) {
    const role = await this.findRaw(id);

    if (isSuperPermissions(role.permissions)) {
      throw new BadRequestException("SuperAdmin rolini o'chirib bo'lmaydi");
    }
    if (user && user.role_id === id) {
      throw new BadRequestException("O'z rolingizni o'chira olmaysiz");
    }
    const usersCount = await this.prisma.user.count({ where: { role_id: id, deleted_at: null } });
    if (usersCount > 0) {
      throw new BadRequestException(`Bu rolda ${usersCount} ta foydalanuvchi bor. Avval ularni boshqa rolga o'tkazing`);
    }
    return this.prisma.userRole.update({
      where: { id },
      data: { deleted_at: new Date(), name: freeUniqueValue(role.name, id, 50) },
      select,
    });
  }
}


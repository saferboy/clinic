import { Injectable, Logger } from '@nestjs/common';
import { ValidationArguments, ValidatorConstraint, ValidatorConstraintInterface } from 'class-validator';
import { PrismaService } from '../../prisma/prisma.service';
import { requestContext } from '../context/request-context';

/** DB jadval nomi → Prisma client delegate nomi */
const TABLE_TO_MODEL: Record<string, string> = {
  users: 'user',
  user_roles: 'userRole',
  sources: 'source',
  loc_regions: 'locRegion',

  departments: 'department',
  client_groups: 'clientGroup',
};

/**
 * Unique Validator - Database'da unikal ekanligini tekshiradi.
 * Update paytida joriy yozuv (`:id` route param) hisobga olinmaydi.
 *
 * Usage: @IsUnique('users', 'login')
 */
@ValidatorConstraint({ name: 'IsUnique', async: true })
@Injectable()
export class IsUniqueConstraint implements ValidatorConstraintInterface {
  private readonly logger = new Logger(IsUniqueConstraint.name);

  constructor(private prisma: PrismaService) {}

  async validate(value: any, args: ValidationArguments): Promise<boolean> {
    if (value === undefined || value === null || value === '') {
      return true; // Optional fields uchun
    }

    const [tableName, fieldName] = args.constraints;
    if (!tableName || !fieldName) {
      return false;
    }

    const modelName = TABLE_TO_MODEL[tableName] ?? tableName;
    const model = (this.prisma as any)[modelName];
    if (!model?.findFirst) {
      this.logger.warn(`IsUnique: noma'lum model "${tableName}"`);
      return true; // DB unique constraint baribir ushlaydi
    }

    const excludeId = (args.object as any).id ?? requestContext.getStore()?.paramId;

    try {
      const existing = await model.findFirst({
        where: {
          [fieldName]: value,
          ...(excludeId ? { NOT: { id: excludeId } } : {}),
          deleted_at: null,
        },
        select: { id: true },
      });
      return !existing;
    } catch (error) {
      this.logger.error(`IsUniqueConstraint error: ${(error as Error).message}`);
      return true; // DB unique constraint baribir ushlaydi
    }
  }

  defaultMessage(args: ValidationArguments): string {
    const [, fieldName] = args.constraints;
    return `${fieldName} already exists`;
  }
}

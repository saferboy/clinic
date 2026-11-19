import { ApiProperty, ApiPropertyOptional, PartialType, PickType } from '@nestjs/swagger';
import { RecordStatus, ServiceUserType } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsNumber, IsOptional, Max, Min } from 'class-validator';

/** Shifokorning xizmat bo'yicha stavkasi: FIXED — har xizmat uchun so'm, PERCENT — xizmat summasidan % */
export class CreateServiceUserDto {
  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  service_id: number;

  @ApiProperty({ example: 3, description: 'Shifokor/hamshira (user) ID' })
  @IsInt()
  @Min(1)
  user_id: number;

  @ApiProperty({ enum: ServiceUserType, example: ServiceUserType.PERCENT })
  @IsEnum(ServiceUserType)
  type: ServiceUserType;

  @ApiProperty({ example: 20, description: "PERCENT uchun 0–100, FIXED uchun so'm" })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  value: number;

  @ApiPropertyOptional({ enum: RecordStatus })
  @IsOptional()
  @IsEnum(RecordStatus)
  status?: RecordStatus;
}

export class UpdateServiceUserDto extends PartialType(
  PickType(CreateServiceUserDto, ['type', 'value', 'status'] as const),
) {}

export class ServiceUserQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  service_id?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  user_id?: number;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;
}

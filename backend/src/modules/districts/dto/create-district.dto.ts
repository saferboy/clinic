import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { RecordStatus } from '@prisma/client';
import { IsEnum, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { IsSanitized } from '../../../common/decorators/is-sanitized.decorator';

export class CreateDistrictDto {
  @ApiProperty({ example: 'Yunusobod' })
  @IsString()
  @MaxLength(100)
  @IsSanitized({ message: 'Name contains dangerous content' })
  name!: string;

  @ApiProperty({ example: 1, description: 'Region ID' })
  @IsInt()
  @Min(1)
  region_id!: number;

  @ApiPropertyOptional({ enum: RecordStatus, default: RecordStatus.ACTIVE })
  @IsOptional()
  @IsEnum(RecordStatus)
  status?: RecordStatus = RecordStatus.ACTIVE;
}


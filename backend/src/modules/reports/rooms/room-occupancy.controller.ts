import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsDateString, IsOptional } from 'class-validator';
import { Permissions } from '../../../common/decorators';
import { PrismaService } from '../../../prisma/prisma.service';
import { endOfDay, startOfDay, toLocalDateString } from '../../../common/utils/date.util';
import { computeRoomUsage } from '../common/report-helpers';

export class GetRoomOccupancyDto {
  @ApiPropertyOptional({ description: 'Boshlanish sanasi (YYYY-MM-DD), standart — bugun', example: '2026-11-01' })
  @IsOptional()
  @IsDateString()
  start_date?: string;

  @ApiPropertyOptional({ description: 'Tugash sanasi (YYYY-MM-DD), standart — start_date', example: '2026-11-19' })
  @IsOptional()
  @IsDateString()
  end_date?: string;
}

/**
 * Xona bandligi hisoboti.
 * Bandlik VisitRoom.started_at/ended_at (ended_at null → hozir) bo'yicha, davr chegarasiga qirqib hisoblanadi.
 * occupancyRate (har xona) = band daqiqalar / davr daqiqalari × 100.
 *
 * Alohida modul talab qilmaslik uchun DailyReportModule ichida ro'yxatdan o'tgan.
 */
@ApiTags('Reports - Rooms')
@ApiBearerAuth('bearer')
@Controller('reports/rooms')
export class RoomOccupancyController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('occupancy')
  @Permissions('report:read')
  @ApiOperation({ summary: 'Xonalar bandligi (daqiqa va foiz)' })
  async getOccupancy(@Query() dto: GetRoomOccupancyDto) {
    const startStr = dto.start_date || toLocalDateString();
    const endStr = dto.end_date || startStr;
    const from = startOfDay(startStr);
    const to = endOfDay(endStr);

    if (from > to) {
      throw new BadRequestException('RPT_001');
    }

    const usage = await computeRoomUsage(this.prisma, from, to, true);

    return {
      success: true,
      data: {
        period: { from, to },
        ...usage,
      },
    };
  }
}

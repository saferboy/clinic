import {
  Controller,
  Get,
  Post,
  Body,
  Query,
  Param,
  ParseIntPipe,
  Request,
  Res,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { Response } from 'express';
import { DailyReportService } from './daily-report.service';
import { GetDailyReportDto } from './dto/get-daily-report.dto';
import { ExportDailyReportDto } from './dto/export-daily-report.dto';
import { GetDoctorReportDto } from './dto/get-doctor-report.dto';
import { GetDailyTrendDto } from './dto/get-daily-trend.dto';
import { Permissions } from '../../../common/decorators';
import { ICurrentUser } from '../../../common/interfaces/current-user.interface';

import { toLocalDateString } from '../../../common/utils/date.util';
@ApiTags('Reports - Daily')
@ApiBearerAuth('bearer')
@Controller('reports/daily')
export class DailyReportController {
  constructor(private readonly dailyReportService: DailyReportService) {}

  @Get()
  @Permissions('report:read')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Kunlik hisobotni olish' })
  async getDailyReport(@Query() dto: GetDailyReportDto) {
    return {
      success: true,
      data: await this.dailyReportService.getDailyReport(dto),
    };
  }

  @Post('export')
  @Permissions('report:read')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Kunlik hisobot export (Excel/PDF)' })
  async exportDailyReport(
    @Body() dto: ExportDailyReportDto,
    @Res() res: Response,
  ) {
    const buffer = await this.dailyReportService.exportDailyReport(dto);

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="daily-report-${dto.date}.xlsx"`,
    );
    res.send(buffer);
  }

  @Get('trend')
  @Permissions('report:read')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Kunlik trend (solishtirma)' })
  async getDailyTrend(@Query() dto: GetDailyTrendDto) {
    return {
      success: true,
      data: await this.dailyReportService.getDailyTrend(
        dto.date,
        dto.compare_days,
      ),
    };
  }

  @Get('doctor/:doctorId')
  @Permissions('report:read')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Shifokor kunlik hisoboti' })
  async getDoctorDailyReport(
    @Param('doctorId', ParseIntPipe) doctorId: number,
    @Query('date') date: string = toLocalDateString(),
    @Request() req: { user: ICurrentUser },
  ) {
    return {
      success: true,
      data: await this.dailyReportService.getDoctorDailyReport(
        doctorId,
        date,
        req.user.id,
        req.user.role_name,
      ),
    };
  }
}

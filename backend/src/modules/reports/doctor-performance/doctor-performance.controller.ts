import {
  Controller,
  Get,
  Post,
  Query,
  Res,
  Request,
  Param,
  ParseIntPipe,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { Response } from 'express';
import { DoctorPerformanceService } from './doctor-performance.service';
import { Permissions } from '../../../common/decorators';
import { ICurrentUser } from '../../../common/interfaces/current-user.interface';

@ApiTags('Reports - Doctor Performance')
@ApiBearerAuth('bearer')
@Controller('reports/doctor-performance')
export class DoctorPerformanceController {
  constructor(private readonly doctorPerformanceService: DoctorPerformanceService) {}

  @Get('ranking')
  @Permissions('report:read')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Shifokorlar reytingi' })
  async getRanking(
    @Query('start_date') startDate: string,
    @Query('end_date') endDate: string,
    @Query('limit') limit: string = '10',
  ) {
    return {
      success: true,
      data: await this.doctorPerformanceService.getDoctorRanking(
        new Date(startDate + 'T00:00:00'),
        new Date(endDate + 'T23:59:59.999'),
        parseInt(limit) || 10,
      ),
    };
  }

  @Get(':doctorId')
  @Permissions('report:read')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Shifokor ko\'rsatkichlari' })
  async getPerformance(
    @Param('doctorId', ParseIntPipe) doctorId: number,
    @Query('start_date') startDate: string,
    @Query('end_date') endDate: string,
    @Request() req: { user: ICurrentUser },
  ) {
    return {
      success: true,
      data: await this.doctorPerformanceService.getDoctorPerformance(
        doctorId,
        new Date(startDate + 'T00:00:00'),
        new Date(endDate + 'T23:59:59.999'),
        req.user.id,
        req.user.role_name,
      ),
    };
  }

  @Post('export')
  @Permissions('report:read')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Shifokor hisoboti export' })
  async export(
    @Query('doctor_id', ParseIntPipe) doctorId: number,
    @Query('start_date') startDate: string,
    @Query('end_date') endDate: string,
    @Query('format') format: string,
    @Request() req: { user: ICurrentUser },
    @Res() res: Response,
  ) {
    const buffer = await this.doctorPerformanceService.exportDoctorPerformance(
      { doctorId, start_date: startDate, end_date: endDate, format },
      req.user.id,
      req.user.role_name,
    );
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="doctor-performance.xlsx"`);
    res.send(buffer);
  }
}

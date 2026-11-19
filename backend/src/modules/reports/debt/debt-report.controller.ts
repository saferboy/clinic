import {
  Controller,
  Get,
  Post,
  Body,
  Query,
  Param,
  ParseIntPipe,
  Res,
  Request,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { Response } from 'express';
import { DebtReportService } from './debt-report.service';
import { GetDebtReportDto, GetDebtClientsDto, CreateFollowupDto, ExportDebtReportDto, GetFollowupsDto } from './dto/get-debt-report.dto';
import { Permissions } from '../../../common/decorators';
import { ICurrentUser } from '../../../common/interfaces/current-user.interface';

@ApiTags('Reports - Debt')
@ApiBearerAuth('bearer')
@Controller('reports/debt')
export class DebtReportController {
  constructor(private readonly debtReportService: DebtReportService) {}

  @Get()
  @Permissions('report:read')
  @ApiOperation({ summary: 'Qarzdorlik hisobotini olish' })
  async getDebtReport(@Query() dto: GetDebtReportDto) {
    return {
      success: true,
      data: await this.debtReportService.getDebtReport(dto),
    };
  }

  @Get('clients')
  @Permissions('report:read')
  @ApiOperation({ summary: "Qarzdor mijozlar ro'yxati" })
  async getDebtClientList(@Query() dto: GetDebtClientsDto) {
    return {
      success: true,
      data: await this.debtReportService.getDebtClientList(dto),
    };
  }

  @Post(':clientId/followup')
  @Permissions('report:create')
  @ApiOperation({ summary: 'Follow-up yaratish' })
  async createFollowup(
    @Param('clientId', ParseIntPipe) clientId: number,
    @Body() dto: CreateFollowupDto,
    @Request() req: { user: ICurrentUser },
  ) {
    return {
      success: true,
      data: await this.debtReportService.createFollowup(clientId, dto, req.user.id),
    };
  }

  @Get(':clientId/followups')
  @Permissions('report:read')
  @ApiOperation({ summary: "Mijoz follow-up'lari ro'yxati" })
  async getFollowups(
    @Param('clientId', ParseIntPipe) clientId: number,
    @Query() dto: GetFollowupsDto,
  ) {
    return {
      success: true,
      data: await this.debtReportService.getFollowups(clientId, dto),
    };
  }

  @Post('export')
  @Permissions('report:read')
  @ApiOperation({ summary: 'Qarzdorlik hisoboti export' })
  async exportDebtReport(
    @Body() dto: ExportDebtReportDto,
    @Res() res: Response,
  ) {
    const buffer = await this.debtReportService.exportDebtReport(dto);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="debt-report-${dto.start_date}.xlsx"`);
    res.send(buffer);
  }
}

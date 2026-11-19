import {
  Controller,
  Get,
  Post,
  Query,
  Param,
  ParseIntPipe,
  Res,
  Request,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { Response } from 'express';
import { ClientReportService } from './client-report.service';
import { GetClientReportDto } from './dto/get-client-report.dto';
import { Permissions } from '../../../common/decorators';
import { ICurrentUser } from '../../../common/interfaces/current-user.interface';

@ApiTags('Reports - Client')
@ApiBearerAuth('bearer')
@Controller('reports/clients')
export class ClientReportController {
  constructor(private readonly clientReportService: ClientReportService) {}

  @Get(':clientId')
  @Permissions('report:read')
  @ApiOperation({ summary: 'Bitta mijoz hisoboti' })
  async getClientReport(
    @Param('clientId', ParseIntPipe) clientId: number,
    @Request() req: { user: ICurrentUser },
  ) {
    return {
      success: true,
      data: await this.clientReportService.getClientReport(
        clientId,
        req.user.id,
        req.user.role_name,
      ),
    };
  }

  @Get()
  @Permissions('report:read')
  @ApiOperation({ summary: "Mijozlar ro'yxati" })
  async getClientList(@Query() dto: GetClientReportDto) {
    return {
      success: true,
      data: await this.clientReportService.getClientListReport(dto),
    };
  }

  @Get('segmentation')
  @Permissions('report:read')
  @ApiOperation({ summary: 'Mijoz segmentatsiyasi' })
  async getSegmentation() {
    return {
      success: true,
      data: await this.clientReportService.getClientSegmentation(),
    };
  }

  @Post('export')
  @Permissions('report:read')
  @ApiOperation({ summary: 'Mijoz hisoboti export' })
  async exportClientReport(
    @Query('clientId') clientId: number | null,
    @Query() dto: GetClientReportDto,
    @Res() res: Response,
  ) {
    const buffer = await this.clientReportService.exportClientReport(clientId, dto);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="client-report.xlsx"`);
    res.send(buffer);
  }
}

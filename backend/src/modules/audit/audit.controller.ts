import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/decorators';
import { endOfDay, startOfDay } from '../../common/utils/date.util';
import { AuditService } from './audit.service';

@ApiTags('audit-logs')
@ApiBearerAuth('bearer')
@Controller('audit-logs')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  /** Faqat SuperAdmin va Admin (SuperAdmin `all` orqali ham o'tadi) */
  @Get()
  @Roles('SuperAdmin', 'Admin')
  @ApiOperation({ summary: 'Audit jurnali (xavfsizlik hodisalari)' })
  @ApiQuery({ name: 'action', required: false, type: String })
  @ApiQuery({ name: 'user_id', required: false, type: Number })
  @ApiQuery({ name: 'date_from', required: false, type: String })
  @ApiQuery({ name: 'date_to', required: false, type: String })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  findMany(
    @Query('action') action?: string,
    @Query('user_id') userId?: string,
    @Query('date_from') dateFrom?: string,
    @Query('date_to') dateTo?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.auditService.findMany({
      action: action || undefined,
      user_id: userId ? parseInt(userId, 10) || undefined : undefined,
      date_from: dateFrom ? startOfDay(dateFrom) : undefined,
      date_to: dateTo ? endOfDay(dateTo) : undefined,
      page: page ? parseInt(page, 10) || 1 : 1,
      limit: limit ? parseInt(limit, 10) || 50 : 50,
    });
  }
}

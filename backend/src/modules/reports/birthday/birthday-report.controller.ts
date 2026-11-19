import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { BirthdayReportService } from './birthday-report.service';
import { GetBirthdayReportDto } from './dto/get-birthday-report.dto';
import { Permissions } from '../../../common/decorators';

@ApiTags('Reports - Birthday')
@ApiBearerAuth('bearer')
@Controller('reports/birthdays')
export class BirthdayReportController {
  constructor(private readonly birthdayReportService: BirthdayReportService) {}

  @Get()
  @Permissions('report:read')
  @ApiBearerAuth()
  @ApiOperation({ summary: "Kelayotgan tug'ilgan kunlar" })
  async getBirthdayReport(@Query() dto: GetBirthdayReportDto) {
    return {
      success: true,
      data: await this.birthdayReportService.getBirthdayReport(dto),
    };
  }
}

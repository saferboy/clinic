import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { ClinicSettingsService } from './clinic-settings.service';
import { UpdateClinicSettingsDto } from './dto/update-clinic-settings.dto';
import { AuthenticatedOnly, Permissions } from '../../common/decorators';

@ApiTags('clinic-settings')
@ApiBearerAuth('bearer')
@Controller('clinic-settings')
export class ClinicSettingsController {
  constructor(private readonly clinicSettingsService: ClinicSettingsService) {}

  @Get()
  @AuthenticatedOnly()
  get() {
    return this.clinicSettingsService.get();
  }

  @Patch()
  @Permissions('settings:update')
  update(@Body() dto: UpdateClinicSettingsDto) {
    return this.clinicSettingsService.update(dto);
  }
}

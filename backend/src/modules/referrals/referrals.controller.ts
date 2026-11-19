import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Request,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { CreateReferralDto, CreateVisitReferralDto } from './dto/create-referral.dto';
import { UpdateReferralDto } from './dto/update-referral.dto';
import { ReferralsService } from './referrals.service';
import { Permissions } from '../../common/decorators';
import { ICurrentUser } from '../../common/interfaces/current-user.interface';

@ApiTags('referrals')
@ApiBearerAuth('bearer')
@Controller('referrals')
export class ReferralsController {
  constructor(private readonly referralsService: ReferralsService) {}

  @Post()
  @Permissions('referral:create')
  create(@Request() req: { user: ICurrentUser }, @Body() dto: CreateReferralDto) {
    return this.referralsService.create(dto, req.user.id);
  }

  @Get()
  @Permissions('referral:read')
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 20 })
  @ApiQuery({ name: 'phone', required: false, type: String })
  @ApiQuery({ name: 'full_name', required: false, type: String })
  @ApiQuery({ name: 'status', required: false, type: String })
  findMany(@Query() query: any) {
    return this.referralsService.findMany(query);
  }

  @Get('statistics')
  @Permissions('referral:read')
  getStatistics() {
    return this.referralsService.getStatistics();
  }

  @Get(':id')
  @Permissions('referral:read')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.referralsService.findOne(id);
  }

  @Patch(':id')
  @Permissions('referral:update')
  update(@Request() req: { user: ICurrentUser }, @Param('id', ParseIntPipe) id: number, @Body() dto: UpdateReferralDto) {
    return this.referralsService.update(id, dto, req.user.id);
  }

  @Delete(':id')
  @Permissions('referral:delete')
  remove(@Request() req: { user: ICurrentUser }, @Param('id', ParseIntPipe) id: number) {
    return this.referralsService.remove(id, req.user.id);
  }

  @Post('visits/:visitId')
  @Permissions('referral:create')
  linkToVisit(@Request() req: { user: ICurrentUser }, @Param('visitId', ParseIntPipe) visitId: number, @Body() dto: CreateVisitReferralDto) {
    return this.referralsService.linkToVisit(visitId, dto, req.user.id);
  }
}

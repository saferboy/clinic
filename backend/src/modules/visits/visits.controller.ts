import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Request,
  Res,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiQuery, ApiBody } from '@nestjs/swagger';
import {
  CreateVisitDto,
} from './dto/create-visit.dto';
import {
  UpdateVisitDto,
  UpdateVisitStatusDto,
  AddVisitServiceDto,
  AssignVisitRoomDto,
  LinkVisitReferralDto,
  CreateVisitPaymentDto,
  UpdateVisitServiceDto,
} from './dto/update-visit.dto';
import { VisitsService } from './visits.service';
import { sendXlsx } from '../../common/utils/excel.util';
import { Permissions } from '../../common/decorators';
import { ICurrentUser } from '../../common/interfaces/current-user.interface';

@ApiTags('visits')
@ApiBearerAuth('bearer')
@Controller('visits')
export class VisitsController {
  constructor(private readonly visitsService: VisitsService) {}

  @Post()
  @Permissions('visit:create')
  create(@Request() req: { user: ICurrentUser }, @Body() dto: CreateVisitDto) {
    return this.visitsService.create(dto, req.user.id);
  }

  @Get()
  @Permissions('visit:read')
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 20 })
  @ApiQuery({ name: 'client_id', required: false, type: Number })
  @ApiQuery({ name: 'doctor_id', required: false, type: Number })
  @ApiQuery({ name: 'status', required: false, type: String })
  @ApiQuery({ name: 'date_from', required: false, type: String })
  @ApiQuery({ name: 'date_to', required: false, type: String })
  @ApiQuery({ name: 'search', required: false, type: String, description: 'Mijoz ismi yoki telefoni' })
  findMany(@Query() query: any) {
    return this.visitsService.findMany(query);
  }

  @Get('export')
  @Permissions('visit:read')
  @ApiQuery({ name: 'status', required: false, type: String })
  @ApiQuery({ name: 'date_from', required: false, type: String })
  @ApiQuery({ name: 'date_to', required: false, type: String })
  @ApiQuery({ name: 'search', required: false, type: String })
  async export(@Query() query: any, @Res() res: any) {
    sendXlsx(res, await this.visitsService.exportAll(query), 'tashriflar.xlsx');
  }

  @Get(':id')
  @Permissions('visit:read')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.visitsService.findOne(id);
  }

  @Patch(':id')
  @Permissions('visit:update')
  update(@Request() req: { user: ICurrentUser }, @Param('id', ParseIntPipe) id: number, @Body() dto: UpdateVisitDto) {
    return this.visitsService.update(id, dto, req.user.id);
  }

  @Patch(':id/status')
  @Permissions('visit:update')
  @ApiBody({ type: UpdateVisitStatusDto })
  updateStatus(@Request() req: { user: ICurrentUser }, @Param('id', ParseIntPipe) id: number, @Body() dto: UpdateVisitStatusDto) {
    return this.visitsService.updateStatus(id, dto, req.user.id);
  }

  @Post(':id/services')
  @Permissions('visit:update')
  @ApiBody({ type: AddVisitServiceDto })
  addService(@Request() req: { user: ICurrentUser }, @Param('id', ParseIntPipe) id: number, @Body() dto: AddVisitServiceDto) {
    return this.visitsService.addService(id, dto, req.user.id);
  }

  @Post(':id/rooms')
  @Permissions('visit:update')
  @ApiBody({ type: AssignVisitRoomDto })
  assignRoom(@Request() req: { user: ICurrentUser }, @Param('id', ParseIntPipe) id: number, @Body() dto: AssignVisitRoomDto) {
    return this.visitsService.assignRoom(id, dto, req.user.id);
  }

  @Post(':id/referrals')
  @Permissions('visit:update')
  @ApiBody({ type: LinkVisitReferralDto })
  linkReferral(@Request() req: { user: ICurrentUser }, @Param('id', ParseIntPipe) id: number, @Body() dto: LinkVisitReferralDto) {
    return this.visitsService.linkReferral(id, dto, req.user.id);
  }

  @Patch(':id/services/:visitServiceId')
  @Permissions('visit:update')
  @ApiBody({ type: UpdateVisitServiceDto })
  updateService(
    @Request() req: { user: ICurrentUser },
    @Param('id', ParseIntPipe) id: number,
    @Param('visitServiceId', ParseIntPipe) visitServiceId: number,
    @Body() dto: UpdateVisitServiceDto,
  ) {
    return this.visitsService.updateService(id, visitServiceId, dto, req.user.id);
  }

  @Delete(':id/services/:visitServiceId')
  @Permissions('visit:update')
  removeService(
    @Request() req: { user: ICurrentUser },
    @Param('id', ParseIntPipe) id: number,
    @Param('visitServiceId', ParseIntPipe) visitServiceId: number,
  ) {
    return this.visitsService.removeService(id, visitServiceId, req.user.id);
  }

  @Patch(':id/rooms/:visitRoomId/release')
  @Permissions('visit:update')
  releaseRoom(
    @Request() req: { user: ICurrentUser },
    @Param('id', ParseIntPipe) id: number,
    @Param('visitRoomId', ParseIntPipe) visitRoomId: number,
  ) {
    return this.visitsService.releaseRoom(id, visitRoomId, req.user.id);
  }

  @Delete(':id/referrals/:visitReferralId')
  @Permissions('visit:update')
  unlinkReferral(
    @Request() req: { user: ICurrentUser },
    @Param('id', ParseIntPipe) id: number,
    @Param('visitReferralId', ParseIntPipe) visitReferralId: number,
  ) {
    return this.visitsService.unlinkReferral(id, visitReferralId, req.user.id);
  }

  @Put(':id/complete')
  @Permissions('visit:update')
  complete(@Request() req: { user: ICurrentUser }, @Param('id', ParseIntPipe) id: number) {
    return this.visitsService.complete(id, req.user.id);
  }

  @Post(':id/payments')
  @Permissions('payment:create')
  @ApiBody({ type: CreateVisitPaymentDto })
  createPayment(@Request() req: { user: ICurrentUser }, @Param('id', ParseIntPipe) id: number, @Body() dto: CreateVisitPaymentDto) {
    return this.visitsService.createPayment(id, dto, req.user.id);
  }

  @Delete(':id')
  @Permissions('visit:delete')
  remove(@Request() req: { user: ICurrentUser }, @Param('id', ParseIntPipe) id: number) {
    return this.visitsService.remove(id, req.user.id);
  }

  @Get(':id/services')
  @Permissions('visit:read')
  getServices(@Param('id', ParseIntPipe) id: number) {
    return this.visitsService.getServices(id);
  }

  @Get(':id/rooms')
  @Permissions('visit:read')
  getRooms(@Param('id', ParseIntPipe) id: number) {
    return this.visitsService.getRooms(id);
  }

  @Get(':id/payments')
  @Permissions('payment:read', 'visit:read')
  getPayments(@Param('id', ParseIntPipe) id: number) {
    return this.visitsService.getPayments(id);
  }
}

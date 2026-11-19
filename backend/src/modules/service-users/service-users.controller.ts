import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, Request } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permissions } from '../../common/decorators';
import { ICurrentUser } from '../../common/interfaces/current-user.interface';
import { CreateServiceUserDto, ServiceUserQueryDto, UpdateServiceUserDto } from './dto/service-user.dto';
import { ServiceUsersService } from './service-users.service';

/** Shifokor stavkalari (xizmat bo'yicha FIXED / PERCENT) — komissiya hisobotlari shunga tayanadi */
@ApiTags('service-users')
@ApiBearerAuth('bearer')
@Controller('service-users')
export class ServiceUsersController {
  constructor(private readonly serviceUsersService: ServiceUsersService) {}

  @Get()
  @Permissions('service:read')
  @ApiOperation({ summary: "Shifokor stavkalari ro'yxati" })
  findMany(@Query() query: ServiceUserQueryDto) {
    return this.serviceUsersService.findMany(query);
  }

  @Post()
  @Permissions('service:update')
  @ApiOperation({ summary: 'Shifokorga xizmat stavkasini belgilash' })
  create(@Request() req: { user: ICurrentUser }, @Body() dto: CreateServiceUserDto) {
    return this.serviceUsersService.create(dto, req.user.id);
  }

  @Patch(':id')
  @Permissions('service:update')
  update(
    @Request() req: { user: ICurrentUser },
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateServiceUserDto,
  ) {
    return this.serviceUsersService.update(id, dto, req.user.id);
  }

  @Delete(':id')
  @Permissions('service:update')
  remove(@Request() req: { user: ICurrentUser }, @Param('id', ParseIntPipe) id: number) {
    return this.serviceUsersService.remove(id, req.user.id);
  }
}

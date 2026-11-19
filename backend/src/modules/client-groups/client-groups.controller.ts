import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, Request } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { CreateClientGroupDto } from './dto/create-client-group.dto';
import { UpdateClientGroupDto } from './dto/update-client-group.dto';
import { GetClientGroupsQueryDto } from './dto/get-client-groups-query.dto';
import { ClientGroupsService } from './client-groups.service';
import { ICurrentUser } from '../../common/interfaces/current-user.interface';
import { Permissions } from '../../common/decorators';

@ApiTags('client-groups')
@ApiBearerAuth('bearer')
@Controller('client-groups')
export class ClientGroupsController {
  constructor(private readonly clientGroupsService: ClientGroupsService) {}

  @Post()
  @Permissions('client-group:create')
  async create(@Request() req: { user: ICurrentUser }, @Body() dto: CreateClientGroupDto) {
    const clientGroup = await this.clientGroupsService.create(dto, req.user);
    return {
      message: 'Mijoz guruhi muvaffaqiyatli yaratildi',
      data: clientGroup,
    };
  }

  @Get()
  @Permissions('client-group:read', 'client:read') // mijoz formasi va filtrlari uchun
  async findMany(@Query() query: GetClientGroupsQueryDto) {
    const result = await this.clientGroupsService.findMany(query);
    return {
      message: 'Mijoz guruhlari ro\'yxati',
      data: result,
    };
  }

  @Get(':id')
  @Permissions('client-group:read')
  async findOne(@Param('id', ParseIntPipe) id: number) {
    const result = await this.clientGroupsService.findOne(id);
    return {
      message: 'Client group topildi',
      data: result,
    };
  }

  @Patch(':id')
  @Permissions('client-group:update')
  async update(@Param('id', ParseIntPipe) id: number, @Request() req: { user: ICurrentUser }, @Body() dto: UpdateClientGroupDto) {
    const clientGroup = await this.clientGroupsService.update(id, dto, req.user);
    return {
      message: 'Client group yangilandi',
      data: clientGroup,
    };
  }

  @Delete(':id')
  @Permissions('client-group:delete')
  async remove(@Param('id', ParseIntPipe) id: number) {
    await this.clientGroupsService.remove(id);
    return {
      message: 'Client group o\'chirildi',
    };
  }
}


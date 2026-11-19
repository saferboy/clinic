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
import { ApiTags, ApiBearerAuth, ApiQuery, ApiBody } from '@nestjs/swagger';
import { CreateRoomDto } from './dto/create-room.dto';
import { UpdateRoomDto, UpdateRoomStatusDto } from './dto/update-room.dto';
import { RoomsService } from './rooms.service';
import { ICurrentUser } from '../../common/interfaces/current-user.interface';
import { Permissions } from '../../common/decorators';

@ApiTags('rooms')
@ApiBearerAuth('bearer')
@Controller('rooms')
export class RoomsController {
  constructor(private readonly roomsService: RoomsService) {}

  @Post()
  @Permissions('room:create')
  create(@Request() req: { user: ICurrentUser }, @Body() dto: CreateRoomDto) {
    return this.roomsService.create(dto, req.user.id);
  }

  @Get()
  @Permissions('room:read')
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 20 })
  @ApiQuery({ name: 'department_id', required: false, type: Number })
  @ApiQuery({ name: 'status', required: false, type: String })
  @ApiQuery({ name: 'record_status', required: false, type: String })
  @ApiQuery({ name: 'search', required: false, type: String })
  findMany(@Query() query: any) {
    return this.roomsService.findMany(query);
  }

  @Get('available')
  @Permissions('room:read')
  @ApiQuery({ name: 'department_id', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 10 })
  findAvailable(@Query() query: { department_id?: number; limit?: number }) {
    return this.roomsService.findAvailable(query);
  }

  @Get('stats')
  @Permissions('room:read')
  @ApiQuery({ name: 'department_id', required: false, type: Number })
  getStats(@Query() query: { department_id?: number }) {
    return this.roomsService.getStats(query.department_id);
  }

  @Get(':id')
  @Permissions('room:read')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.roomsService.findOne(id);
  }

  @Patch(':id')
  @Permissions('room:update')
  update(@Request() req: { user: ICurrentUser }, @Param('id', ParseIntPipe) id: number, @Body() dto: UpdateRoomDto) {
    return this.roomsService.update(id, dto, req.user.id);
  }

  @Patch(':id/status')
  @Permissions('room:update')
  @ApiBody({
    type: UpdateRoomStatusDto,
    description: 'Xona statusini o\'zgartirish',
    examples: {
      occupied: {
        summary: 'Xonani band qilish',
        value: { status: 'OCCUPIED', reason: 'Visit boshlandi' },
      },
      available: {
        summary: 'Xonani bo\'shatish',
        value: { status: 'AVAILABLE', reason: 'Visit yakunlandi' },
      },
      maintenance: {
        summary: 'Ta\'mirlashga qo\'yish',
        value: { status: 'MAINTENANCE', reason: 'Jihoz buzildi' },
      },
    },
  })
  updateStatus(@Request() req: { user: ICurrentUser }, @Param('id', ParseIntPipe) id: number, @Body() dto: UpdateRoomStatusDto) {
    return this.roomsService.updateStatus(id, dto, req.user.id);
  }

  @Delete(':id')
  @Permissions('room:delete')
  remove(@Request() req: { user: ICurrentUser }, @Param('id', ParseIntPipe) id: number) {
    return this.roomsService.remove(id, req.user.id);
  }
}

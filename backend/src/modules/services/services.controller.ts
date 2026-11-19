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
import { CreateServiceDto } from './dto/create-service.dto';
import { UpdateServiceDto, UpdateServicePriceDto } from './dto/update-service.dto';
import { ServicesService } from './services.service';
import { Permissions } from '../../common/decorators';
import { ICurrentUser } from '../../common/interfaces/current-user.interface';

@ApiTags('services')
@ApiBearerAuth('bearer')
@Controller('services')
export class ServicesController {
  constructor(private readonly servicesService: ServicesService) {}

  @Post()
  @Permissions('service:create')
  create(@Request() req: { user: ICurrentUser }, @Body() dto: CreateServiceDto) {
    return this.servicesService.create(dto, req.user.id);
  }

  @Get()
  @Permissions('service:read')
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 20 })
  @ApiQuery({ name: 'department_id', required: false, type: Number })
  @ApiQuery({ name: 'status', required: false, type: String })
  @ApiQuery({ name: 'search', required: false, type: String })
  @ApiQuery({ name: 'min_price', required: false, type: Number })
  @ApiQuery({ name: 'max_price', required: false, type: Number })
  findMany(@Query() query: any) {
    return this.servicesService.findMany(query);
  }

  @Get('departments/:departmentId')
  @Permissions('service:read')
  findByDepartment(@Param('departmentId', ParseIntPipe) departmentId: number, @Query() query: any) {
    return this.servicesService.findByDepartment(departmentId, query);
  }

  @Get(':id')
  @Permissions('service:read')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.servicesService.findOne(id);
  }

  @Patch(':id')
  @Permissions('service:update')
  update(@Request() req: { user: ICurrentUser }, @Param('id', ParseIntPipe) id: number, @Body() dto: UpdateServiceDto) {
    return this.servicesService.update(id, dto, req.user.id);
  }

  @Patch(':id/price')
  @Permissions('service:update')
  @ApiBody({
    type: UpdateServicePriceDto,
    description: 'Xizmat narxini yangilash',
    examples: {
      default: {
        summary: 'Narx yangilash',
        value: { price: 120000, reason: 'Narxlar indeksatsiyasi' },
      },
    },
  })
  updatePrice(@Request() req: { user: ICurrentUser }, @Param('id', ParseIntPipe) id: number, @Body() dto: UpdateServicePriceDto) {
    return this.servicesService.updatePrice(id, dto, req.user.id);
  }

  @Delete(':id')
  @Permissions('service:delete')
  remove(@Request() req: { user: ICurrentUser }, @Param('id', ParseIntPipe) id: number) {
    return this.servicesService.remove(id, req.user.id);
  }
}

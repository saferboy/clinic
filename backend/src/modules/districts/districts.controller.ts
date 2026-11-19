import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, Request } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { RecordStatus } from '@prisma/client';
import { CreateDistrictDto } from './dto/create-district.dto';
import { UpdateDistrictDto } from './dto/update-district.dto';
import { FilterDistrictQueryDto } from './dto/filter-district-query.dto';
import { DistrictsService } from './districts.service';
import { ICurrentUser } from '../../common/interfaces/current-user.interface';
import { AuthenticatedOnly, Permissions } from '../../common/decorators';

@ApiTags('districts')
@ApiBearerAuth('bearer')
@Controller('districts')
export class DistrictsController {
  constructor(private readonly districtsService: DistrictsService) {}

  @Post()
  @Permissions('location:create')
  create(@Request() req: { user: ICurrentUser }, @Body() dto: CreateDistrictDto) {
    return this.districtsService.create(dto, req.user);
  }

  @Get()
  @AuthenticatedOnly()
  @ApiQuery({ name: 'search', required: false, type: String, description: 'Nom bo\'yicha qidiruv' })
  @ApiQuery({ name: 'region_id', required: false, type: Number, description: 'Viloyat ID bo\'yicha filter' })
  @ApiQuery({ name: 'status', required: false, enum: RecordStatus, description: 'Status bo\'yicha filter' })
  @ApiQuery({ name: 'page', required: false, type: Number, description: 'Sahifa raqami' })
  @ApiQuery({ name: 'limit', required: false, type: Number, description: 'Bir sahifadagi elementlar soni' })
  @ApiQuery({ name: 'sortBy', required: false, type: String, description: 'Saralash maydoni' })
  @ApiQuery({ name: 'order', required: false, type: String, enum: ['asc', 'desc'], description: 'Saralash tartibi' })
  findMany(@Query() query: FilterDistrictQueryDto) {
    return this.districtsService.findMany(query);
  }

  @Get(':id')
  @AuthenticatedOnly()
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.districtsService.findOne(id);
  }

  @Patch(':id')
  @Permissions('location:update')
  update(@Param('id', ParseIntPipe) id: number, @Request() req: { user: ICurrentUser }, @Body() dto: UpdateDistrictDto) {
    return this.districtsService.update(id, dto, req.user);
  }

  @Delete(':id')
  @Permissions('location:delete')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.districtsService.remove(id);
  }
}


import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, Request, Res } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiQuery, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { ICurrentUser } from '../../common/interfaces/current-user.interface';
import { UsersService } from './users.service';
import { sendXlsx } from '../../common/utils/excel.util';
import { Permissions } from '../../common/decorators';

import { Audit } from '../audit/audit.interceptor';
@ApiTags('users')
@ApiBearerAuth('bearer')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Post()
  @Permissions('user:create')
  @Audit('USER_CREATED', { entity: 'user' })
  create(@Request() req: { user: ICurrentUser }, @Body() dto: CreateUserDto) {
    return this.usersService.create(dto, req.user);
  }

  @Get()
  @Permissions('user:read')
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'search', required: false, type: String })
  @ApiQuery({ name: 'role_id', required: false, type: Number })
  @ApiQuery({ name: 'status', required: false, type: String })
  @ApiQuery({ name: 'sortBy', required: false, type: String })
  @ApiQuery({ name: 'sortOrder', required: false, type: String })
  findMany(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('role_id') role_id?: string,
    @Query('status') status?: string,
    @Query('sortBy') sortBy?: string,
    @Query('sortOrder') sortOrder?: string,
  ) {
    return this.usersService.findMany({
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
      search: search || undefined,
      role_id: role_id ? parseInt(role_id, 10) : undefined,
      status: status || undefined,
      sortBy: sortBy || undefined,
      sortOrder: (sortOrder as 'asc' | 'desc') || undefined,
    });
  }

  @Get('export')
  @Permissions('user:read')
  async export(
    @Res() res: any,
    @Query('search') search?: string,
    @Query('role_id') role_id?: string,
    @Query('status') status?: string,
  ) {
    const buffer = await this.usersService.exportAll({
      search: search || undefined,
      role_id: role_id ? parseInt(role_id, 10) : undefined,
      status: status || undefined,
    });
    sendXlsx(res, buffer, 'foydalanuvchilar.xlsx');
  }

  @Get('stats')
  @Permissions('user:read')
  @ApiOperation({ summary: 'Foydalanuvchilar statistikasi (rollar bo\'yicha jami sonlar)' })
  getStats() {
    return this.usersService.getStats();
  }

  @Get(':id')
  @Permissions('user:read')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.usersService.findOne(id);
  }

  @Patch(':id')
  @Permissions('user:update')
  @Audit('USER_UPDATED', { entity: 'user', failureAction: 'USER_UPDATED' })
  update(@Request() req: { user: ICurrentUser }, @Param('id', ParseIntPipe) id: number, @Body() dto: UpdateUserDto) {
    return this.usersService.update(id, dto, req.user);
  }

  @Delete(':id')
  @Permissions('user:delete')
  @Audit('USER_DELETED', { entity: 'user', failureAction: 'USER_DELETED' })
  remove(@Request() req: { user: ICurrentUser }, @Param('id', ParseIntPipe) id: number) {
    return this.usersService.remove(id, req.user);
  }

  @Post(':id/reset-password')
  @Permissions('user:update')
  @Audit('PASSWORD_RESET', { entity: 'user', failureAction: 'PASSWORD_RESET' })
  @ApiOperation({ summary: 'Reset Password - Foydalanuvchi parolini tiklash (admin)' })
  @ApiResponse({ status: 200, description: 'Parol tiklandi' })
  @ApiResponse({ status: 404, description: 'Foydalanuvchi topilmadi' })
  async resetPassword(
    @Request() req: { user: ICurrentUser },
    @Param('id', ParseIntPipe) id: number,
    @Body() body: ResetPasswordDto,
  ) {
    return this.usersService.resetPassword(id, req.user, body?.newPassword);
  }
}


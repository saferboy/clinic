import { Controller, Post, Get, Put, Body, Request, HttpCode, HttpStatus, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { ICurrentUser } from '../../common/interfaces/current-user.interface';
import { AuthenticatedOnly, Public } from '../../common/decorators';

import { Audit } from '../audit/audit.interceptor';
interface RequestWithUser {
  user: ICurrentUser;
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  @Public()
  @Audit('LOGIN_SUCCESS', { failureAction: 'LOGIN_FAILED' })
  @UseGuards(ThrottlerGuard) // 1 daqiqada IP dan 10 ta urinish
  @ApiOperation({ summary: 'Login - Autentifikatsiya' })
  @ApiResponse({ status: 200, description: 'Muvaffaqiyatli kirish' })
  @ApiResponse({ status: 401, description: 'Login yoki parol noto\'g\'ri!' })
  @ApiResponse({ status: 403, description: 'Account blokirovka qilingan' })
  async login(@Body() loginDto: LoginDto) {
    return this.authService.login(loginDto);
  }

  @Post('refresh')
  @Public()
  @UseGuards(ThrottlerGuard)
  @ApiOperation({ summary: 'Refresh Token - Access token yangilash' })
  @ApiResponse({ status: 200, description: 'Token yangilandi' })
  @ApiResponse({ status: 401, description: 'Token amal qilmaydi' })
  async refreshToken(@Body() refreshTokenDto: RefreshTokenDto) {
    return this.authService.refreshToken(refreshTokenDto);
  }

  @Post('logout')
  @AuthenticatedOnly()
  @Audit('LOGOUT')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Logout - Chiqish' })
  @ApiResponse({ status: 200, description: 'Muvaffaqiyatli chiqish' })
  @HttpCode(HttpStatus.OK)
  async logout(@Request() req: RequestWithUser) {
    return this.authService.logout(req.user.id);
  }

  @Post('change-password')
  @AuthenticatedOnly()
  @Audit('PASSWORD_CHANGED', { failureAction: 'PASSWORD_CHANGED' })
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Change Password - Parolni o\'zgartirish' })
  @ApiResponse({ status: 200, description: 'Parol o\'zgartirildi' })
  @ApiResponse({ status: 400, description: 'Eski parol noto\'g\'ri yoki yangi parol zaif' })
  async changePassword(@Request() req: RequestWithUser, @Body() changePasswordDto: ChangePasswordDto) {
    return this.authService.changePassword(req.user.id, changePasswordDto);
  }

  @Get('me')
  @AuthenticatedOnly()
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get Current User - O\'z profilini olish' })
  @ApiResponse({ status: 200, description: 'Profil ma\'lumotlari' })
  @ApiResponse({ status: 404, description: 'Foydalanuvchi topilmadi' })
  async getProfile(@Request() req: RequestWithUser) {
    return this.authService.getProfile(req.user.id);
  }

  @Put('profile')
  @AuthenticatedOnly()
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update Profile - Profil ma\'lumotlarini yangilash' })
  @ApiResponse({ status: 200, description: 'Profil yangilandi' })
  @ApiResponse({ status: 400, description: 'Noto\'g\'ri ma\'lumotlar' })
  async updateProfile(@Request() req: RequestWithUser, @Body() updateProfileDto: UpdateProfileDto) {
    return this.authService.updateProfile(req.user.id, updateProfileDto);
  }
}

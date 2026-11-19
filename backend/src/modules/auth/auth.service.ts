import { Injectable, UnauthorizedException, ForbiddenException, BadRequestException, NotFoundException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import * as bcrypt from 'bcrypt';

export interface JwtPayload {
  sub: number;
  login: string;
  role_id?: number;
  role_name?: string;
  type: 'access' | 'refresh';
  /** users.token_version — mos kelmasa token bekor qilingan */
  ver?: number;
  iat: number;
  exp: number;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  /**
   * Login - Autentifikatsiya
   */
  async login(loginDto: LoginDto) {
    // 1. User topish (login yoki email orqali)
    const user = await this.prisma.user.findFirst({
      where: {
        OR: [
          { login: loginDto.login },
          { email: loginDto.login },
        ],
        deleted_at: null,
      },
      include: {
        role: {
          select: { id: true, name: true, permissions: true },
        },
      },
    });

    // Xavfsizlik: Login yoki parol noto'g'ri bo'lsa, bir xil xabar beramiz
    if (!user) {
      throw new UnauthorizedException({
        code: 'AUTH_001',
        message: 'Login yoki parol noto\'g\'ri',
      });
    }

    // 2. Password tekshirish (status'dan oldin — bloklangan akkauntni parolsiz aniqlab bo'lmasin)
    const isValid = await bcrypt.compare(loginDto.password, user.password);
    if (!isValid) {
      throw new UnauthorizedException({
        code: 'AUTH_001',
        message: 'Login yoki parol noto\'g\'ri',
      });
    }

    // 3. Status tekshirish
    if (user.status !== 'ACTIVE') {
      throw new ForbiddenException({
        code: 'AUTH_002',
        message: 'Foydalanuvchi bloklangan yoki faol emas',
      });
    }

    // 4. JWT Access Token yaratish
    const accessSecret = this.configService.getOrThrow<string>('JWT_ACCESS_SECRET');
    const accessToken = this.jwtService.sign(
      {
        sub: user.id,
        login: user.login,
        role_id: user.role_id,
        role_name: user.role?.name,
        type: 'access',
        ver: user.token_version,
      },
      { secret: accessSecret, expiresIn: this.configService.get('JWT_ACCESS_EXPIRES') || '15m' },
    );

    // 5. JWT Refresh Token yaratish
    const refreshSecret = this.configService.getOrThrow<string>('JWT_REFRESH_SECRET');
    const refreshToken = this.jwtService.sign(
      {
        sub: user.id,
        type: 'refresh',
        ver: user.token_version,
      },
      { secret: refreshSecret, expiresIn: this.configService.get('JWT_REFRESH_EXPIRES') || '7d' },
    );

    // 6. Password response dan olib tashlash
    const { password, ...userWithoutPassword } = user;

    return {
      success: true,
      message: 'Muvaffaqiyatli kirish',
      data: {
        user: {
          id: userWithoutPassword.id,
          full_name: userWithoutPassword.full_name,
          login: userWithoutPassword.login,
          email: userWithoutPassword.email,
          phone: userWithoutPassword.phone,
          role: userWithoutPassword.role,
        },
        accessToken,
        refreshToken,
        expiresIn: this.configService.get('JWT_ACCESS_EXPIRES') || '15m',
        tokenType: 'Bearer',
      },
    };
  }

  /**
   * Refresh Token - Access token yangilash
   */
  async refreshToken(refreshTokenDto: RefreshTokenDto) {
    // 1. Refresh token validate qilish
    const refreshSecret = this.configService.getOrThrow<string>('JWT_REFRESH_SECRET');

    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(refreshTokenDto.refreshToken, {
        secret: refreshSecret,
      });
    } catch (error) {
      if (error.name === 'TokenExpiredError') {
        throw new UnauthorizedException({
          code: 'AUTH_004',
          message: 'Token amal qilish muddati tugagan',
        });
      }
      throw new UnauthorizedException({
        code: 'AUTH_008',
        message: 'Token noto\'g\'ri yoki amal qilmaydi',
      });
    }

    // 2. Token type tekshirish
    if (payload.type !== 'refresh') {
      throw new UnauthorizedException({
        code: 'AUTH_003',
        message: 'Noto\'g\'ri token turi',
      });
    }

    // 3. User mavjudligini va active ekanligini tekshirish
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      include: { role: true },
    });

    if (!user || user.deleted_at || user.status !== 'ACTIVE') {
      throw new ForbiddenException({
        code: 'AUTH_002',
        message: 'Foydalanuvchi bloklangan yoki faol emas',
      });
    }

    // Logout / parol o'zgarishidan keyin eski refresh token ishlamasin
    if ((payload.ver ?? 0) !== user.token_version) {
      throw new UnauthorizedException({
        code: 'AUTH_009',
        message: 'Sessiya bekor qilingan. Qaytadan kiring',
      });
    }

    // 4. Yangi access token yaratish
    const accessSecret = this.configService.getOrThrow<string>('JWT_ACCESS_SECRET');
    const accessToken = this.jwtService.sign(
      {
        sub: user.id,
        login: user.login,
        role_id: user.role_id,
        role_name: user.role?.name,
        type: 'access',
        ver: user.token_version,
      },
      { secret: accessSecret, expiresIn: this.configService.get('JWT_ACCESS_EXPIRES') || '15m' },
    );

    // 5. Yangi refresh token yaratish
    const newRefreshToken = this.jwtService.sign(
      {
        sub: user.id,
        type: 'refresh',
        ver: user.token_version,
      },
      { secret: refreshSecret, expiresIn: this.configService.get('JWT_REFRESH_EXPIRES') || '7d' },
    );

    return {
      success: true,
      data: {
        accessToken,
        refreshToken: newRefreshToken,
        expiresIn: this.configService.get('JWT_ACCESS_EXPIRES') || '15m',
        tokenType: 'Bearer',
      },
    };
  }

  /**
   * Logout - Tokenlarni bekor qilish
   */
  async logout(userId: number) {
    // token_version ni oshirish — foydalanuvchining barcha access/refresh tokenlari bekor bo'ladi
    await this.prisma.user.update({
      where: { id: userId },
      data: { token_version: { increment: 1 } },
    });
    return {
      success: true,
      message: 'Muvaffaqiyatli chiqish',
    };
  }

  /**
   * Change Password - Parolni o'zgartirish
   */
  async changePassword(userId: number, changePasswordDto: ChangePasswordDto) {
    // 1. User topish
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user || user.deleted_at) {
      throw new NotFoundException({
        code: 'AUTH_005',
        message: 'Foydalanuvchi topilmadi',
      });
    }

    // 2. Eski password tekshirish
    const isValid = await bcrypt.compare(changePasswordDto.old_password, user.password);
    if (!isValid) {
      throw new BadRequestException({
        code: 'AUTH_006',
        message: 'Eski parol noto\'g\'ri',
      });
    }

    // 3. Yangi password strength tekshirish
    const strength = this.validatePasswordStrength(changePasswordDto.new_password);
    if (!strength.valid) {
      throw new BadRequestException({
        code: 'AUTH_007',
        message: 'Yangi parol juda zaif',
        errors: strength.errors,
      });
    }

    // 4. Yangi password hash va saqlash
    const hashedPassword = await bcrypt.hash(changePasswordDto.new_password, 10);

    // token_version oshiriladi — boshqa qurilmalardagi sessiyalar bekor bo'ladi
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        password: hashedPassword,
        token_version: { increment: 1 },
        updated_at: new Date(),
      },
      include: { role: true },
    });

    // Joriy sessiya davom etishi uchun yangi tokenlar
    const accessToken = this.jwtService.sign(
      {
        sub: updated.id,
        login: updated.login,
        role_id: updated.role_id,
        role_name: updated.role?.name,
        type: 'access',
        ver: updated.token_version,
      },
      {
        secret: this.configService.getOrThrow<string>('JWT_ACCESS_SECRET'),
        expiresIn: this.configService.get('JWT_ACCESS_EXPIRES') || '15m',
      },
    );
    const refreshToken = this.jwtService.sign(
      { sub: updated.id, type: 'refresh', ver: updated.token_version },
      {
        secret: this.configService.getOrThrow<string>('JWT_REFRESH_SECRET'),
        expiresIn: this.configService.get('JWT_REFRESH_EXPIRES') || '7d',
      },
    );

    return {
      success: true,
      message: 'Parol muvaffaqiyatli o\'zgartirildi',
      data: { accessToken, refreshToken },
    };
  }

  /**
   * Get Current User (Me)
   */
  async getProfile(userId: number) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        role: {
          select: { id: true, name: true, permissions: true },
        },
      },
    });

    if (!user || user.deleted_at) {
      throw new NotFoundException({
        code: 'AUTH_005',
        message: 'Foydalanuvchi topilmadi',
      });
    }

    const { password, ...userWithoutPassword } = user;

    return {
      success: true,
      data: userWithoutPassword,
    };
  }

  /**
   * Update Profile - Profil ma'lumotlarini yangilash
   */
  async updateProfile(userId: number, updateProfileDto: UpdateProfileDto) {
    // 1. User topish
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user || user.deleted_at) {
      throw new NotFoundException({
        code: 'AUTH_005',
        message: 'Foydalanuvchi topilmadi',
      });
    }

    // 2. Email unique ekanligini tekshirish (agar o'zgartirilayotgan bo'lsa)
    if (updateProfileDto.email && updateProfileDto.email !== user.email) {
      const existingUser = await this.prisma.user.findFirst({
        where: {
          email: updateProfileDto.email,
          id: { not: userId },
          deleted_at: null,
        },
      });

      if (existingUser) {
        throw new BadRequestException({
          code: 'AUTH_009',
          message: 'Bu email allaqachon band',
        });
      }
    }

    // 3. Profilni yangilash
    const updatedUser = await this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(updateProfileDto.full_name && { full_name: updateProfileDto.full_name }),
        ...(updateProfileDto.email && { email: updateProfileDto.email }),
        ...(updateProfileDto.phone !== undefined && { phone: updateProfileDto.phone }),
        updated_at: new Date(),
      },
      include: {
        role: {
          select: { id: true, name: true, permissions: true },
        },
      },
    });

    const { password, ...userWithoutPassword } = updatedUser;

    return {
      success: true,
      message: 'Profil muvaffaqiyatli yangilandi',
      data: userWithoutPassword,
    };
  }

  /**
   * Password strength validator
   */
  private validatePasswordStrength(password: string): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    if (password.length < 8) {
      errors.push("Parol kamida 8 belgi bo'lishi kerak");
    }
    if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      errors.push("Parolda kamida bitta harf va bitta raqam bo'lishi kerak");
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }

  /**
   * Validate user for JWT strategy
   */
  async validateUser(payload: JwtPayload): Promise<any> {
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      include: { role: true },
    });

    if (!user || user.deleted_at || user.status !== 'ACTIVE') {
      throw new ForbiddenException({
        code: 'AUTH_002',
        message: 'Foydalanuvchi bloklangan yoki faol emas',
      });
    }

    if ((payload.ver ?? 0) !== user.token_version) {
      throw new UnauthorizedException({
        code: 'AUTH_009',
        message: 'Sessiya bekor qilingan. Qaytadan kiring',
      });
    }

    const { password, ...result } = user;
    return result;
  }
}

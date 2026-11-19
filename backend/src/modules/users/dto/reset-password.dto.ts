import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class ResetPasswordDto {
  @ApiPropertyOptional({ description: "Yangi parol. Berilmasa tasodifiy vaqtinchalik parol yaratiladi" })
  @IsOptional()
  @IsString()
  @MinLength(8, { message: "Parol kamida 8 belgi bo'lishi kerak" })
  @Matches(/^(?=.*[A-Za-z])(?=.*[0-9]).+$/, { message: "Parolda kamida bitta harf va bitta raqam bo'lishi kerak" })
  @MaxLength(255)
  newPassword?: string;
}

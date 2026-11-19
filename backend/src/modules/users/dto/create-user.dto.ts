import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { RecordStatus } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEmail, IsEnum, IsInt, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { IsPhoneUz } from '../../../common/decorators/is-phone-uz.decorator';
import { IsUnique } from '../../../common/decorators/is-unique.decorator';

export class CreateUserDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  role_id?: number;

  @ApiProperty({ example: 'John Doe' })
  @IsString()
  @MaxLength(100)
  full_name!: string;

  @ApiProperty({ example: 'jdoe' })
  @IsString()
  @MaxLength(50)
  @IsUnique('users', 'login', { message: 'Login already exists' })
  login!: string;

  @ApiProperty({ minLength: 8, example: 'Parol123' })
  @IsString()
  @MinLength(8, { message: "Parol kamida 8 belgi bo'lishi kerak" })
  @Matches(/^(?=.*[A-Za-z])(?=.*[0-9]).+$/, { message: "Parolda kamida bitta harf va bitta raqam bo'lishi kerak" })
  @MaxLength(255)
  password!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (value === '' ? undefined : value))
  @IsString()
  @MaxLength(20)
  @IsPhoneUz({ message: 'Invalid phone number. Expected: +998901234567 or 901234567' })
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  @MaxLength(100)
  @IsUnique('users', 'email', { message: 'Email already exists' })
  email?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ enum: RecordStatus, default: RecordStatus.ACTIVE })
  @IsOptional()
  @IsEnum(RecordStatus)
  status?: RecordStatus = RecordStatus.ACTIVE;
}

// Debug: log decorators


import { IsString, IsNotEmpty, Matches, MaxLength, MinLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class ChangePasswordDto {
  @ApiProperty({
    description: 'Eski parol',
    example: '12345',
  })
  @IsString()
  @IsNotEmpty()
  old_password: string;

  @ApiProperty({
    description: 'Yangi parol',
    example: 'Parol123',
    minLength: 8,
    maxLength: 255,
  })
  @IsString()
  @IsNotEmpty()
  @MinLength(8, { message: "Parol kamida 8 belgi bo'lishi kerak" })
  @Matches(/^(?=.*[A-Za-z])(?=.*[0-9]).+$/, { message: "Parolda kamida bitta harf va bitta raqam bo'lishi kerak" })
  @MaxLength(255)
  new_password: string;
}

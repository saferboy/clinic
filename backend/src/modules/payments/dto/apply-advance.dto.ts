import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, Min } from 'class-validator';

export class ApplyAdvanceDto {
  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  client_id: number;

  @ApiProperty({ example: 10 })
  @IsInt()
  @Min(1)
  visit_id: number;

  @ApiPropertyOptional({ description: "Summa (berilmasa: min(avans, qarz))", example: 50000 })
  @IsOptional()
  @IsInt()
  @Min(1)
  amount?: number;
}

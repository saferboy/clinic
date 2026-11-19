import { Module } from '@nestjs/common';
import { DailyReportService } from './daily-report.service';
import { DailyReportController } from './daily-report.controller';
import { PrismaModule } from '../../../prisma/prisma.module';
import { RoomOccupancyController } from '../rooms/room-occupancy.controller';

@Module({
  imports: [PrismaModule],
  controllers: [DailyReportController, RoomOccupancyController],
  providers: [DailyReportService],
  exports: [DailyReportService],
})
export class DailyReportModule {}

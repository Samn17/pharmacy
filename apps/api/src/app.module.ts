import { Controller, Get, Module, UseGuards } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule, PrismaService } from './prisma/prisma.module';
import { MailModule } from './modules/mail/mail.module';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { MedicinesModule } from './modules/medicines/medicines.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { SalesModule } from './modules/sales/sales.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { OperationsModule } from './modules/operations/operations.module';
import { JwtAuthGuard } from './common/auth-helpers';

@Controller('health')
class HealthController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async check() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return {
        status: 'ok',
        database: 'connected',
        service: 'pharmacy-management-api',
        version: 'v1',
        timestamp: new Date().toISOString(),
      };
    } catch {
      return {
        status: 'degraded',
        database: 'disconnected',
        service: 'pharmacy-management-api',
        version: 'v1',
        timestamp: new Date().toISOString(),
      };
    }
  }
}

@Controller('settings')
class SettingsReadController {
  constructor(private prisma: PrismaService) {}

  @Get('store')
  @UseGuards(JwtAuthGuard)
  async getStoreProfile() {
    const setting = await this.prisma.storeSetting.findUnique({ where: { id: 'default' } });
    return (
      setting ?? {
        id: 'default',
        storeName: '[Your Medical Store Name]',
        currency: 'PKR',
        timezone: 'Asia/Karachi',
      }
    );
  }
}

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['../../.env', '.env'],
    }),
    PrismaModule,
    MailModule,
    AuditModule,
    AuthModule,
    UsersModule,
    MedicinesModule,
    InventoryModule,
    SalesModule,
    DashboardModule,
    OperationsModule,
  ],
  controllers: [HealthController, SettingsReadController],
})
export class AppModule {}

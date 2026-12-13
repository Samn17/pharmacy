import { Controller, Get, Global, Injectable, Module, Query, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PERMISSIONS } from '@pharmacy/shared';
import { PrismaService } from '../../prisma/prisma.module';
import { JwtAuthGuard, PermissionsGuard, RequirePermissions } from '../../common/auth-helpers';

export interface AuditEntryInput {
  actorUserId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  reason?: string | null;
  beforeValue?: Prisma.InputJsonValue;
  afterValue?: Prisma.InputJsonValue;
  ipAddress?: string | null;
}

@Injectable()
export class AuditService {
  constructor(private prisma: PrismaService) {}

  async log(entry: AuditEntryInput) {
    return this.prisma.auditLog.create({
      data: {
        actorUserId: entry.actorUserId ?? null,
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId ?? null,
        reason: entry.reason ?? null,
        beforeValue: entry.beforeValue,
        afterValue: entry.afterValue,
        ipAddress: entry.ipAddress ?? null,
      },
    });
  }

  async findRecent(page = 1, limit = 25) {
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const skip = (Math.max(page, 1) - 1) * safeLimit;
    const [items, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        skip,
        take: safeLimit,
        include: {
          actorUser: { select: { id: true, username: true, fullName: true } },
        },
      }),
      this.prisma.auditLog.count(),
    ]);
    return {
      items,
      meta: { total, page, limit: safeLimit, totalPages: Math.max(1, Math.ceil(total / safeLimit)) },
    };
  }
}

@Controller('audit-logs')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AuditController {
  constructor(private auditService: AuditService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.AUDIT_VIEW)
  list(@Query('page') page?: string, @Query('limit') limit?: string) {
    return this.auditService.findRecent(Number(page) || 1, Number(limit) || 25);
  }
}

@Global()
@Module({
  controllers: [AuditController],
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}

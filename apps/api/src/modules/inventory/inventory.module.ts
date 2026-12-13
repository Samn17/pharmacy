import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { BatchStatus } from '@prisma/client';
import {
  PERMISSIONS,
  receiveBatchSchema,
  ReceiveBatchInput,
  stockAdjustmentSchema,
  StockAdjustmentInput,
} from '@pharmacy/shared';
import { PrismaService } from '../../prisma/prisma.module';
import { AuditService } from '../audit/audit.module';
import {
  AuthenticatedUser,
  CurrentUser,
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
} from '../../common/auth-helpers';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';

@Injectable()
export class InventoryService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  async listBatches(params: {
    search?: string;
    expiryFilter?: string;
    page?: number;
    limit?: number;
  }) {
    const setting = await this.prisma.storeSetting.findUnique({ where: { id: 'default' } });
    const alertDays = setting?.nearExpiryAlertDays ?? 90;
    const now = new Date();
    const nearCutoff = new Date(now.getTime() + alertDays * 24 * 60 * 60 * 1000);

    const medicines = await this.prisma.medicine.findMany({
      where: {
        isActive: true,
        ...(params.search?.trim()
          ? {
              OR: [
                { name: { contains: params.search.trim(), mode: 'insensitive' } },
                { sku: { contains: params.search.trim(), mode: 'insensitive' } },
                { genericName: { contains: params.search.trim(), mode: 'insensitive' } },
                {
                  batches: {
                    some: { batchNumber: { contains: params.search.trim(), mode: 'insensitive' } },
                  },
                },
              ],
            }
          : {}),
      },
      orderBy: { name: 'asc' },
      include: {
        category: { select: { name: true } },
        batches: {
          orderBy: { expiryDate: 'asc' },
          include: { supplier: { select: { id: true, name: true } } },
        },
      },
    });

    const mapped = medicines
      .map((med) => {
        const batches = med.batches
          .map((b) => {
            const isExpired = b.expiryDate <= now || b.status === 'EXPIRED';
            const isNearExpiry = !isExpired && b.expiryDate <= nearCutoff && b.qtyAvailable > 0;
            const computedStatus = isExpired
              ? 'EXPIRED'
              : b.qtyAvailable <= 0
                ? 'DEPLETED'
                : isNearExpiry
                  ? 'NEAR_EXPIRY'
                  : 'ACTIVE';

            return {
              id: b.id,
              batchNumber: b.batchNumber,
              rackNo: b.rackNo,
              manufactureDate: b.manufactureDate,
              expiryDate: b.expiryDate,
              createdAt: b.createdAt,
              purchaseCost: b.purchaseCost.toFixed(2),
              sellingPrice: b.sellingPrice.toFixed(2),
              qtyReceived: b.qtyReceived,
              qtySold: b.qtySold,
              qtyAvailable: b.qtyAvailable,
              supplier: b.supplier,
              computedStatus,
            };
          })
          .filter((b) => {
            if (params.expiryFilter === 'expired') return b.computedStatus === 'EXPIRED';
            if (params.expiryFilter === 'near_expiry') return b.computedStatus === 'NEAR_EXPIRY';
            if (params.expiryFilter === 'active') return b.computedStatus === 'ACTIVE';
            return true;
          });

        const totalAvailable = batches
          .filter((b) => b.computedStatus !== 'EXPIRED')
          .reduce((sum, b) => sum + b.qtyAvailable, 0);

        return {
          medicineId: med.id,
          sku: med.sku,
          name: med.name,
          genericName: med.genericName,
          categoryName: med.category.name,
          totalAvailable,
          batches,
        };
      })
      .filter((m) => (params.expiryFilter && params.expiryFilter !== 'all' ? m.batches.length > 0 : true));

    const page = Math.max(params.page ?? 1, 1);
    const limit = Math.min(Math.max(params.limit ?? 15, 1), 100);
    const total = mapped.length;
    const items = mapped.slice((page - 1) * limit, page * limit);

    return {
      items,
      meta: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  async receiveBatch(input: ReceiveBatchInput, actorId: string) {
    const medicine = await this.prisma.medicine.findUnique({ where: { id: input.medicineId } });
    if (!medicine) throw new NotFoundException('Medicine not found');

    const expiryDate = new Date(input.expiryDate);
    if (Number.isNaN(expiryDate.getTime())) {
      throw new BadRequestException('Invalid expiry date');
    }
    if (expiryDate <= new Date()) {
      throw new BadRequestException('Cannot receive an already expired batch into active stock');
    }

    const existingBatch = await this.prisma.medicineBatch.findUnique({
      where: {
        medicineId_batchNumber: {
          medicineId: input.medicineId,
          batchNumber: input.batchNumber.trim(),
        },
      },
    });
    if (existingBatch) {
      throw new ConflictException('This batch number already exists for this medicine');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const batch = await tx.medicineBatch.create({
        data: {
          medicineId: input.medicineId,
          batchNumber: input.batchNumber.trim(),
          rackNo: input.rackNo?.trim() || null,
          manufactureDate: input.manufactureDate ? new Date(input.manufactureDate) : null,
          expiryDate,
          purchaseCost: input.purchaseCost,
          sellingPrice: input.sellingPrice,
          qtyReceived: input.qtyReceived,
          qtyAvailable: input.qtyReceived,
          status: BatchStatus.ACTIVE,
          supplierId: input.supplierId || null,
        },
      });

      await tx.stockMovement.create({
        data: {
          medicineId: input.medicineId,
          batchId: batch.id,
          type: 'PURCHASE_RECEIVE',
          quantityDelta: input.qtyReceived,
          referenceType: 'DIRECT_RECEIVE',
          referenceId: batch.id,
          reason: input.reason || 'Direct batch receiving',
          actorUserId: actorId,
        },
      });

      return batch;
    });

    await this.audit.log({
      actorUserId: actorId,
      action: 'BATCH_RECEIVED',
      entity: 'MedicineBatch',
      entityId: result.id,
      afterValue: {
        medicineId: input.medicineId,
        batchNumber: result.batchNumber,
        qtyReceived: result.qtyReceived,
      },
    });

    return {
      ...result,
      purchaseCost: result.purchaseCost.toFixed(2),
      sellingPrice: result.sellingPrice.toFixed(2),
    };
  }

  async adjustStock(input: StockAdjustmentInput, actorId: string) {
    const batch = await this.prisma.medicineBatch.findUnique({ where: { id: input.batchId } });
    if (!batch) throw new NotFoundException('Batch not found');

    const delta =
      input.type === 'ADJUSTMENT_IN' ? input.quantity : -Math.abs(input.quantity);
    const nextQty = batch.qtyAvailable + delta;

    if (nextQty < 0) {
      throw new BadRequestException(
        `Insufficient batch stock: only ${batch.qtyAvailable} available`,
      );
    }

    const nextStatus: BatchStatus =
      input.type === 'EXPIRED_WRITE_OFF'
        ? BatchStatus.EXPIRED
        : nextQty === 0
          ? BatchStatus.DEPLETED
          : BatchStatus.ACTIVE;

    const updated = await this.prisma.$transaction(async (tx) => {
      const b = await tx.medicineBatch.update({
        where: { id: batch.id },
        data: {
          qtyAvailable: nextQty,
          status: nextStatus,
        },
      });

      await tx.stockMovement.create({
        data: {
          medicineId: batch.medicineId,
          batchId: batch.id,
          type: input.type,
          quantityDelta: delta,
          referenceType: 'STOCK_ADJUSTMENT',
          referenceId: batch.id,
          reason: input.reason,
          actorUserId: actorId,
        },
      });

      return b;
    });

    await this.audit.log({
      actorUserId: actorId,
      action: 'STOCK_ADJUSTED',
      entity: 'MedicineBatch',
      entityId: batch.id,
      reason: input.reason,
      beforeValue: { qtyAvailable: batch.qtyAvailable, status: batch.status },
      afterValue: { qtyAvailable: updated.qtyAvailable, status: updated.status },
    });

    return {
      ...updated,
      purchaseCost: updated.purchaseCost.toFixed(2),
      sellingPrice: updated.sellingPrice.toFixed(2),
    };
  }

  async listMovements(page = 1, limit = 25) {
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const skip = (Math.max(page, 1) - 1) * safeLimit;

    const [items, total] = await Promise.all([
      this.prisma.stockMovement.findMany({
        orderBy: { createdAt: 'desc' },
        skip,
        take: safeLimit,
        include: {
          medicine: { select: { sku: true, name: true } },
          batch: { select: { batchNumber: true } },
          actorUser: { select: { username: true, fullName: true } },
        },
      }),
      this.prisma.stockMovement.count(),
    ]);

    return {
      items,
      meta: { total, page, limit: safeLimit, totalPages: Math.max(1, Math.ceil(total / safeLimit)) },
    };
  }
}

@Controller('inventory')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class InventoryController {
  constructor(private inventory: InventoryService) {}

  @Get('batches')
  @RequirePermissions(PERMISSIONS.INVENTORY_VIEW)
  listBatches(
    @Query('search') search?: string,
    @Query('expiryFilter') expiryFilter?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.inventory.listBatches({
      search,
      expiryFilter,
      page: Number(page) || 1,
      limit: Number(limit) || 15,
    });
  }

  @Post('batches/receive')
  @RequirePermissions(PERMISSIONS.INVENTORY_RECEIVE)
  receiveBatch(
    @Body(new ZodValidationPipe(receiveBatchSchema)) body: ReceiveBatchInput,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.inventory.receiveBatch(body, actor.id);
  }

  @Post('adjustments')
  @RequirePermissions(PERMISSIONS.INVENTORY_ADJUST)
  adjustStock(
    @Body(new ZodValidationPipe(stockAdjustmentSchema)) body: StockAdjustmentInput,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.inventory.adjustStock(body, actor.id);
  }

  @Get('movements')
  @RequirePermissions(PERMISSIONS.INVENTORY_VIEW)
  listMovements(@Query('page') page?: string, @Query('limit') limit?: string) {
    return this.inventory.listMovements(Number(page) || 1, Number(limit) || 25);
  }
}

@Module({
  controllers: [InventoryController],
  providers: [InventoryService],
})
export class InventoryModule {}

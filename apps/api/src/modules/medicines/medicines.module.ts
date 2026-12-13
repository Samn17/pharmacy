import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { BatchStatus, Prisma } from '@prisma/client';
import {
  createMedicineSchema,
  CreateMedicineInput,
  PERMISSIONS,
  updateMedicineSchema,
  UpdateMedicineInput,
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
export class MedicinesService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  async getSummary() {
    const setting = await this.prisma.storeSetting.findUnique({ where: { id: 'default' } });
    const alertDays = setting?.nearExpiryAlertDays ?? 90;
    const now = new Date();
    const nearCutoff = new Date(now.getTime() + alertDays * 24 * 60 * 60 * 1000);

    const [medicines, categories, nearExpiryCount, expiredCount] = await Promise.all([
      this.prisma.medicine.findMany({
        where: { isActive: true },
        select: {
          id: true,
          lowStockThreshold: true,
          categoryId: true,
          batches: {
            where: { status: 'ACTIVE', expiryDate: { gt: now } },
            select: { qtyAvailable: true },
          },
        },
      }),
      this.prisma.category.findMany({
        where: { isActive: true },
        orderBy: { name: 'asc' },
        include: { _count: { select: { medicines: { where: { isActive: true } } } } },
      }),
      this.prisma.medicineBatch.count({
        where: {
          qtyAvailable: { gt: 0 },
          expiryDate: { gt: now, lte: nearCutoff },
          status: 'ACTIVE',
        },
      }),
      this.prisma.medicineBatch.count({
        where: {
          qtyAvailable: { gt: 0 },
          OR: [{ expiryDate: { lte: now } }, { status: 'EXPIRED' }],
        },
      }),
    ]);

    let lowStockCount = 0;
    let outOfStockCount = 0;

    for (const m of medicines) {
      const available = m.batches.reduce((sum, b) => sum + b.qtyAvailable, 0);
      if (available <= 0) outOfStockCount++;
      else if (available <= m.lowStockThreshold) lowStockCount++;
    }

    return {
      totalMedicines: medicines.length,
      lowStockCount,
      outOfStockCount,
      nearExpiryBatchCount: nearExpiryCount,
      expiredBatchCount: expiredCount,
      nearExpiryAlertDays: alertDays,
      categories,
    };
  }

  async list(params: {
    search?: string;
    categoryId?: string;
    stockStatus?: string;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(params.page ?? 1, 1);
    const limit = Math.min(Math.max(params.limit ?? 15, 1), 100);
    const now = new Date();

    const where: Record<string, unknown> = {};
    if (params.categoryId && params.categoryId !== 'all') {
      where.categoryId = params.categoryId;
    }
    if (params.search?.trim()) {
      const q = params.search.trim();
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { genericName: { contains: q, mode: 'insensitive' } },
        { sku: { contains: q, mode: 'insensitive' } },
        { barcode: { contains: q, mode: 'insensitive' } },
      ];
    }

    const all = await this.prisma.medicine.findMany({
      where,
      orderBy: { name: 'asc' },
      include: {
        category: { select: { id: true, name: true } },
        brand: { select: { id: true, name: true } },
        batches: {
          orderBy: { expiryDate: 'asc' },
          select: {
            id: true,
            batchNumber: true,
            rackNo: true,
            qtyAvailable: true,
            purchaseCost: true,
            sellingPrice: true,
            expiryDate: true,
            status: true,
          },
        },
      },
    });

    const mapped = all.map((m) => {
      const activeBatches = m.batches.filter((b) => b.status === 'ACTIVE' && b.expiryDate > now);
      const totalAvailable = activeBatches.reduce((sum, b) => sum + b.qtyAvailable, 0);
      const nearestBatch = activeBatches.find((b) => b.qtyAvailable > 0) ?? m.batches[0] ?? null;

      let stockStatus = 'IN_STOCK';
      if (totalAvailable <= 0) stockStatus = 'OUT_OF_STOCK';
      else if (totalAvailable <= m.lowStockThreshold) stockStatus = 'LOW_STOCK';

      return {
        id: m.id,
        sku: m.sku,
        barcode: m.barcode,
        name: m.name,
        genericName: m.genericName,
        strength: m.strength,
        dosageForm: m.dosageForm,
        packSize: m.packSize,
        unitLabel: m.unitLabel,
        lowStockThreshold: m.lowStockThreshold,
        requiresPrescription: m.requiresPrescription,
        description: m.description,
        isActive: m.isActive,
        category: m.category,
        brand: m.brand,
        totalAvailable,
        stockStatus,
        purchaseCost: nearestBatch ? nearestBatch.purchaseCost.toFixed(2) : null,
        sellingPrice: nearestBatch ? nearestBatch.sellingPrice.toFixed(2) : null,
        nearestExpiry: nearestBatch ? nearestBatch.expiryDate : null,
        nearestBatchNumber: nearestBatch ? nearestBatch.batchNumber : null,
        nearestRackNo: nearestBatch ? nearestBatch.rackNo : null,
        batchCount: m.batches.length,
      };
    });

    const filtered =
      params.stockStatus && params.stockStatus !== 'all'
        ? mapped.filter((m) => m.stockStatus === params.stockStatus)
        : mapped;

    const total = filtered.length;
    const start = (page - 1) * limit;
    const items = filtered.slice(start, start + limit);

    return {
      items,
      meta: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  private parseFutureExpiry(expiryStr?: string): Date {
    if (!expiryStr) {
      throw new BadRequestException('Expiry date is required when adding initial stock');
    }
    const d = new Date(expiryStr);
    if (Number.isNaN(d.getTime()) || d <= new Date()) {
      throw new BadRequestException('Expiry date must be a valid future date');
    }
    return d;
  }

  async create(input: CreateMedicineInput, actorId: string) {
    const skuUpper = input.sku.trim().toUpperCase();
    const existing = await this.prisma.medicine.findFirst({
      where: {
        OR: [
          { sku: skuUpper },
          ...(input.barcode?.trim() ? [{ barcode: input.barcode.trim() }] : []),
        ],
      },
    });
    if (existing) {
      throw new ConflictException('A medicine with this SKU or barcode already exists');
    }

    const hasInitialBatch =
      (input.initialQuantity !== undefined && input.initialQuantity > 0) ||
      Boolean(input.sellingPrice?.trim()) ||
      Boolean(input.expiryDate?.trim());

    if (hasInitialBatch) {
      if (!input.sellingPrice?.trim()) {
        throw new BadRequestException('Selling price is required when adding initial stock');
      }
      this.parseFutureExpiry(input.expiryDate);
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const med = await tx.medicine.create({
        data: {
          sku: skuUpper,
          barcode: input.barcode?.trim() || null,
          name: input.name.trim(),
          genericName: input.genericName?.trim() || null,
          strength: input.strength?.trim() || null,
          dosageForm: input.dosageForm?.trim() || null,
          packSize: input.packSize?.trim() || null,
          unitLabel: input.unitLabel.trim(),
          lowStockThreshold: input.lowStockThreshold,
          requiresPrescription: input.requiresPrescription,
          isActive: input.isActive ?? true,
          categoryId: input.categoryId,
          brandId: input.brandId || null,
          description: input.description?.trim() || null,
        },
        include: { category: true, brand: true },
      });

      if (hasInitialBatch) {
        const qty = input.initialQuantity ?? 0;
        const expiryDate = this.parseFutureExpiry(input.expiryDate);
        const batchNo = input.batchNumber?.trim() || `BT-${skuUpper}-${Date.now().toString().slice(-4)}`;
        const costDec = new Prisma.Decimal(input.purchaseCost?.trim() || input.sellingPrice!.trim());
        const sellDec = new Prisma.Decimal(input.sellingPrice!.trim());

        const batch = await tx.medicineBatch.create({
          data: {
            medicineId: med.id,
            batchNumber: batchNo,
            rackNo: input.rackNo?.trim() || null,
            expiryDate,
            purchaseCost: costDec,
            sellingPrice: sellDec,
            qtyReceived: qty,
            qtyAvailable: qty,
            status: qty > 0 ? BatchStatus.ACTIVE : BatchStatus.DEPLETED,
          },
        });

        if (qty > 0) {
          await tx.stockMovement.create({
            data: {
              medicineId: med.id,
              batchId: batch.id,
              type: 'PURCHASE_RECEIVE',
              quantityDelta: qty,
              referenceType: 'INITIAL_STOCK',
              referenceId: batch.id,
              reason: 'Initial stock on medicine creation',
              actorUserId: actorId,
            },
          });
        }
      }

      return med;
    });

    await this.audit.log({
      actorUserId: actorId,
      action: 'MEDICINE_CREATED',
      entity: 'Medicine',
      entityId: created.id,
      afterValue: { sku: created.sku, name: created.name, isActive: created.isActive },
    });

    return created;
  }

  async update(id: string, input: UpdateMedicineInput, actorId: string) {
    const existing = await this.prisma.medicine.findUnique({
      where: { id },
      include: { batches: { orderBy: { expiryDate: 'asc' } } },
    });
    if (!existing) throw new NotFoundException('Medicine not found');

    const updated = await this.prisma.$transaction(async (tx) => {
      const med = await tx.medicine.update({
        where: { id },
        data: {
          ...(input.sku !== undefined ? { sku: input.sku.trim().toUpperCase() } : {}),
          ...(input.barcode !== undefined ? { barcode: input.barcode?.trim() || null } : {}),
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.genericName !== undefined
            ? { genericName: input.genericName?.trim() || null }
            : {}),
          ...(input.strength !== undefined ? { strength: input.strength?.trim() || null } : {}),
          ...(input.dosageForm !== undefined
            ? { dosageForm: input.dosageForm?.trim() || null }
            : {}),
          ...(input.packSize !== undefined ? { packSize: input.packSize?.trim() || null } : {}),
          ...(input.unitLabel !== undefined ? { unitLabel: input.unitLabel.trim() } : {}),
          ...(input.lowStockThreshold !== undefined
            ? { lowStockThreshold: input.lowStockThreshold }
            : {}),
          ...(input.requiresPrescription !== undefined
            ? { requiresPrescription: input.requiresPrescription }
            : {}),
          ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
          ...(input.brandId !== undefined ? { brandId: input.brandId || null } : {}),
          ...(input.description !== undefined
            ? { description: input.description?.trim() || null }
            : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        },
      });

      const hasBatchEdit =
        Boolean(input.sellingPrice?.trim()) ||
        Boolean(input.purchaseCost?.trim()) ||
        Boolean(input.expiryDate?.trim()) ||
        input.initialQuantity !== undefined;

      if (hasBatchEdit) {
        const targetBatch = existing.batches[0];
        if (targetBatch) {
          const nextQty =
            input.initialQuantity !== undefined ? input.initialQuantity : targetBatch.qtyAvailable;
          const delta = nextQty - targetBatch.qtyAvailable;
          const nextExpiry = input.expiryDate?.trim()
            ? this.parseFutureExpiry(input.expiryDate)
            : targetBatch.expiryDate;

          await tx.medicineBatch.update({
            where: { id: targetBatch.id },
            data: {
              ...(input.sellingPrice?.trim()
                ? { sellingPrice: new Prisma.Decimal(input.sellingPrice.trim()) }
                : {}),
              ...(input.purchaseCost?.trim()
                ? { purchaseCost: new Prisma.Decimal(input.purchaseCost.trim()) }
                : {}),
              ...(input.rackNo !== undefined ? { rackNo: input.rackNo?.trim() || null } : {}),
              expiryDate: nextExpiry,
              qtyAvailable: nextQty,
              status: nextQty > 0 ? BatchStatus.ACTIVE : BatchStatus.DEPLETED,
            },
          });

          if (delta !== 0) {
            await tx.stockMovement.create({
              data: {
                medicineId: med.id,
                batchId: targetBatch.id,
                type: delta > 0 ? 'ADJUSTMENT_IN' : 'ADJUSTMENT_OUT',
                quantityDelta: delta,
                referenceType: 'MEDICINE_EDIT',
                referenceId: med.id,
                reason: 'Updated via Edit Medicine',
                actorUserId: actorId,
              },
            });
          }
        } else if (input.sellingPrice?.trim() && input.expiryDate?.trim()) {
          const qty = input.initialQuantity ?? 0;
          const expiryDate = this.parseFutureExpiry(input.expiryDate);
          const batchNo =
            input.batchNumber?.trim() || `BT-${med.sku}-${Date.now().toString().slice(-4)}`;
          const batch = await tx.medicineBatch.create({
            data: {
              medicineId: med.id,
              batchNumber: batchNo,
              rackNo: input.rackNo?.trim() || null,
              expiryDate,
              purchaseCost: new Prisma.Decimal(
                input.purchaseCost?.trim() || input.sellingPrice.trim(),
              ),
              sellingPrice: new Prisma.Decimal(input.sellingPrice.trim()),
              qtyReceived: qty,
              qtyAvailable: qty,
              status: qty > 0 ? BatchStatus.ACTIVE : BatchStatus.DEPLETED,
            },
          });
          if (qty > 0) {
            await tx.stockMovement.create({
              data: {
                medicineId: med.id,
                batchId: batch.id,
                type: 'PURCHASE_RECEIVE',
                quantityDelta: qty,
                referenceType: 'MEDICINE_EDIT',
                referenceId: batch.id,
                reason: 'Initial batch added via Edit Medicine',
                actorUserId: actorId,
              },
            });
          }
        }
      }

      return med;
    });

    await this.audit.log({
      actorUserId: actorId,
      action: 'MEDICINE_UPDATED',
      entity: 'Medicine',
      entityId: id,
      beforeValue: { name: existing.name, isActive: existing.isActive },
      afterValue: { name: updated.name, isActive: updated.isActive },
    });

    return updated;
  }

  listCategories() {
    return this.prisma.category.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } });
  }

  listBrands() {
    return this.prisma.brand.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } });
  }

  async createCategory(name: string) {
    if (!name?.trim()) throw new BadRequestException('Category name is required');
    const slug = name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-');
    return this.prisma.category.upsert({
      where: { slug },
      update: { name: name.trim(), isActive: true },
      create: { name: name.trim(), slug },
    });
  }
}

@Controller()
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class MedicinesController {
  constructor(private medicines: MedicinesService) {}

  @Get('medicines/summary')
  @RequirePermissions(PERMISSIONS.MEDICINES_VIEW)
  getSummary() {
    return this.medicines.getSummary();
  }

  @Get('medicines')
  @RequirePermissions(PERMISSIONS.MEDICINES_VIEW)
  list(
    @Query('search') search?: string,
    @Query('categoryId') categoryId?: string,
    @Query('stockStatus') stockStatus?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.medicines.list({
      search,
      categoryId,
      stockStatus,
      page: Number(page) || 1,
      limit: Number(limit) || 15,
    });
  }

  @Post('medicines')
  @RequirePermissions(PERMISSIONS.MEDICINES_MANAGE)
  create(
    @Body(new ZodValidationPipe(createMedicineSchema)) body: CreateMedicineInput,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.medicines.create(body, actor.id);
  }

  @Patch('medicines/:id')
  @RequirePermissions(PERMISSIONS.MEDICINES_MANAGE)
  update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateMedicineSchema)) body: UpdateMedicineInput,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.medicines.update(id, body, actor.id);
  }

  @Get('categories')
  @RequirePermissions(PERMISSIONS.MEDICINES_VIEW)
  categories() {
    return this.medicines.listCategories();
  }

  @Post('categories')
  @RequirePermissions(PERMISSIONS.MEDICINES_MANAGE)
  createCategory(@Body('name') name: string) {
    return this.medicines.createCategory(name);
  }

  @Get('brands')
  @RequirePermissions(PERMISSIONS.MEDICINES_VIEW)
  brands() {
    return this.medicines.listBrands();
  }
}

@Module({
  controllers: [MedicinesController],
  providers: [MedicinesService],
  exports: [MedicinesService],
})
export class MedicinesModule {}

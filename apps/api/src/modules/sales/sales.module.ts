import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { BatchStatus, Prisma } from '@prisma/client';
import { createSaleSchema, CreateSaleInput, PERMISSIONS } from '@pharmacy/shared';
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
export class SalesService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  private serializeSale(sale: {
    id: string;
    invoiceNumber: string;
    status: string;
    subtotal: Prisma.Decimal;
    discountAmount: Prisma.Decimal;
    taxAmount: Prisma.Decimal;
    totalAmount: Prisma.Decimal;
    amountTendered: Prisma.Decimal;
    changeDue: Prisma.Decimal;
    paymentMethod: string;
    notes: string | null;
    soldAt: Date;
    cashier?: { fullName: string; username: string };
    customer?: { id: string; name: string; phone: string | null } | null;
    items?: {
      id: string;
      medicineId: string;
      medicineName: string;
      quantity: number;
      unitPrice: Prisma.Decimal;
      discountPercent: Prisma.Decimal;
      lineTotal: Prisma.Decimal;
    }[];
  }) {
    return {
      ...sale,
      subtotal: sale.subtotal.toFixed(2),
      discountAmount: sale.discountAmount.toFixed(2),
      taxAmount: sale.taxAmount.toFixed(2),
      totalAmount: sale.totalAmount.toFixed(2),
      amountTendered: sale.amountTendered.toFixed(2),
      changeDue: sale.changeDue.toFixed(2),
      items: sale.items?.map((i) => ({
        ...i,
        unitPrice: i.unitPrice.toFixed(2),
        discountPercent: i.discountPercent.toFixed(2),
        lineTotal: i.lineTotal.toFixed(2),
      })),
    };
  }

  async posSearch(q?: string) {
    const now = new Date();
    const trimmed = q?.trim() || '';

    const medicines = await this.prisma.medicine.findMany({
      where: {
        isActive: true,
        ...(trimmed
          ? {
              OR: [
                { name: { contains: trimmed, mode: 'insensitive' } },
                { genericName: { contains: trimmed, mode: 'insensitive' } },
                { sku: { contains: trimmed, mode: 'insensitive' } },
                { barcode: { contains: trimmed, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      take: 20,
      orderBy: { name: 'asc' },
      include: {
        category: { select: { id: true, name: true } },
        batches: {
          where: {
            status: BatchStatus.ACTIVE,
            qtyAvailable: { gt: 0 },
            expiryDate: { gt: now },
          },
          orderBy: { expiryDate: 'asc' },
        },
      },
    });

    return medicines.map((m) => {
      const totalAvailable = m.batches.reduce((s, b) => s + b.qtyAvailable, 0);
      const firstBatch = m.batches[0] ?? null;
      return {
        id: m.id,
        sku: m.sku,
        barcode: m.barcode,
        name: m.name,
        genericName: m.genericName,
        unitLabel: m.unitLabel,
        categoryId: m.category.id,
        categoryName: m.category.name,
        requiresPrescription: m.requiresPrescription,
        totalAvailable,
        sellingPrice: firstBatch ? firstBatch.sellingPrice.toFixed(2) : null,
        batches: m.batches.map((b) => ({
          id: b.id,
          batchNumber: b.batchNumber,
          expiryDate: b.expiryDate,
          qtyAvailable: b.qtyAvailable,
          sellingPrice: b.sellingPrice.toFixed(2),
        })),
      };
    });
  }

  async searchCustomers(q?: string) {
    const trimmed = q?.trim() || '';
    return this.prisma.customer.findMany({
      where: {
        isActive: true,
        ...(trimmed
          ? {
              OR: [
                { name: { contains: trimmed, mode: 'insensitive' } },
                { phone: { contains: trimmed, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      take: 15,
      orderBy: { name: 'asc' },
      select: { id: true, name: true, phone: true },
    });
  }

  async createSale(input: CreateSaleInput, actor: AuthenticatedUser) {
    // 1. Idempotency check
    if (input.idempotencyKey) {
      const existing = await this.prisma.sale.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: {
          cashier: { select: { fullName: true, username: true } },
          customer: { select: { id: true, name: true, phone: true } },
          items: true,
        },
      });
      if (existing) {
        return this.serializeSale(existing);
      }
    }

    // 2. Permission check for discounts
    const billDiscountDec = new Prisma.Decimal(input.billDiscount || '0.00');
    const hasLineDiscount = input.items.some((i) => (i.discountPercent ?? 0) > 0);
    if (
      (billDiscountDec.gt(0) || hasLineDiscount) &&
      !actor.permissions.includes(PERMISSIONS.SALES_DISCOUNT)
    ) {
      throw new ForbiddenException('Your role is not permitted to apply discounts');
    }

    const now = new Date();

    const created = await this.prisma.$transaction(async (tx) => {
      // Lock/read store setting for sequential invoice numbering
      const setting = await tx.storeSetting.upsert({
        where: { id: 'default' },
        update: { nextInvoiceNumber: { increment: 1 } },
        create: { id: 'default', nextInvoiceNumber: 1002 },
      });
      const seqNum = setting.nextInvoiceNumber - 1;
      const invoiceNumber = `${setting.invoicePrefix}-${seqNum}`;

      let subtotal = new Prisma.Decimal(0);
      const preparedItems: {
        medicineId: string;
        medicineName: string;
        quantity: number;
        unitPrice: Prisma.Decimal;
        discountPercent: Prisma.Decimal;
        lineTotal: Prisma.Decimal;
        allocations: {
          batchId: string;
          quantity: number;
          unitCost: Prisma.Decimal;
          unitPrice: Prisma.Decimal;
        }[];
      }[] = [];

      for (const line of input.items) {
        const medicine = await tx.medicine.findUnique({ where: { id: line.medicineId } });
        if (!medicine || !medicine.isActive) {
          throw new NotFoundException(`Medicine not found: ${line.medicineId}`);
        }

        // Fetch eligible active, non-expired batches in FEFO order
        const eligibleBatches = await tx.medicineBatch.findMany({
          where: {
            medicineId: line.medicineId,
            ...(line.batchId ? { id: line.batchId } : {}),
            status: BatchStatus.ACTIVE,
            qtyAvailable: { gt: 0 },
            expiryDate: { gt: now },
          },
          orderBy: { expiryDate: 'asc' },
        });

        if (line.batchId && eligibleBatches.length === 0) {
          throw new BadRequestException(
            `Selected batch for ${medicine.name} is expired, depleted, or unavailable`,
          );
        }

        const totalAvail = eligibleBatches.reduce((s, b) => s + b.qtyAvailable, 0);
        if (totalAvail < line.quantity) {
          throw new BadRequestException(
            `Insufficient active non-expired stock for ${medicine.name} (${totalAvail} available)`,
          );
        }

        let remainingToAllocate = line.quantity;
        let lineTotal = new Prisma.Decimal(0);
        const unitPrice = eligibleBatches[0].sellingPrice;
        const discPct = new Prisma.Decimal(line.discountPercent ?? 0);
        const discMultiplier = new Prisma.Decimal(1).minus(discPct.div(100));
        const allocations: {
          batchId: string;
          quantity: number;
          unitCost: Prisma.Decimal;
          unitPrice: Prisma.Decimal;
        }[] = [];

        for (const batch of eligibleBatches) {
          if (remainingToAllocate <= 0) break;
          const takeQty = Math.min(batch.qtyAvailable, remainingToAllocate);
          remainingToAllocate -= takeQty;

          const nextAvail = batch.qtyAvailable - takeQty;
          await tx.medicineBatch.update({
            where: { id: batch.id },
            data: {
              qtyAvailable: nextAvail,
              qtySold: { increment: takeQty },
              status: nextAvail === 0 ? BatchStatus.DEPLETED : BatchStatus.ACTIVE,
            },
          });

          await tx.stockMovement.create({
            data: {
              medicineId: medicine.id,
              batchId: batch.id,
              type: 'SALE_DEDUCTION',
              quantityDelta: -takeQty,
              referenceType: 'SALE',
              referenceId: invoiceNumber,
              reason: `POS Sale ${invoiceNumber}`,
              actorUserId: actor.id,
            },
          });

          const batchLine = batch.sellingPrice.mul(takeQty).mul(discMultiplier);
          lineTotal = lineTotal.plus(batchLine);

          allocations.push({
            batchId: batch.id,
            quantity: takeQty,
            unitCost: batch.purchaseCost,
            unitPrice: batch.sellingPrice,
          });
        }

        lineTotal = lineTotal.toDecimalPlaces(2);
        subtotal = subtotal.plus(lineTotal);

        preparedItems.push({
          medicineId: medicine.id,
          medicineName: medicine.name,
          quantity: line.quantity,
          unitPrice,
          discountPercent: discPct,
          lineTotal,
          allocations,
        });
      }

      if (billDiscountDec.gt(subtotal)) {
        throw new BadRequestException('Bill discount cannot exceed subtotal');
      }

      const taxAmount = new Prisma.Decimal(0);
      const totalAmount = subtotal.minus(billDiscountDec).plus(taxAmount).toDecimalPlaces(2);
      const amountTendered = new Prisma.Decimal(input.amountTendered).toDecimalPlaces(2);

      if (amountTendered.lt(totalAmount)) {
        throw new BadRequestException(
          `Amount tendered (Rs. ${amountTendered.toFixed(2)}) is less than total (Rs. ${totalAmount.toFixed(2)})`,
        );
      }

      const changeDue = amountTendered.minus(totalAmount).toDecimalPlaces(2);

      const sale = await tx.sale.create({
        data: {
          invoiceNumber,
          idempotencyKey: input.idempotencyKey || null,
          customerId: input.customerId || null,
          cashierId: actor.id,
          status: 'COMPLETED',
          subtotal,
          discountAmount: billDiscountDec,
          taxAmount,
          totalAmount,
          amountTendered,
          changeDue,
          paymentMethod: input.paymentMethod,
          notes: input.notes?.trim() || null,
          items: {
            create: preparedItems.map((pi) => ({
              medicineId: pi.medicineId,
              medicineName: pi.medicineName,
              quantity: pi.quantity,
              unitPrice: pi.unitPrice,
              discountPercent: pi.discountPercent,
              lineTotal: pi.lineTotal,
              allocations: { create: pi.allocations },
            })),
          },
          payments: {
            create: {
              method: input.paymentMethod,
              amount: totalAmount,
            },
          },
        },
        include: {
          cashier: { select: { fullName: true, username: true } },
          customer: { select: { id: true, name: true, phone: true } },
          items: true,
        },
      });

      return sale;
    });

    await this.audit.log({
      actorUserId: actor.id,
      action: 'SALE_COMPLETED',
      entity: 'Sale',
      entityId: created.id,
      afterValue: {
        invoiceNumber: created.invoiceNumber,
        totalAmount: created.totalAmount.toFixed(2),
        paymentMethod: created.paymentMethod,
      },
    });

    return this.serializeSale(created);
  }

  async listSales(params: { search?: string; paymentMethod?: string; page?: number; limit?: number }) {
    const page = Math.max(params.page ?? 1, 1);
    const limit = Math.min(Math.max(params.limit ?? 20, 1), 100);
    const skip = (page - 1) * limit;

    const where: Prisma.SaleWhereInput = {};
    if (params.paymentMethod && params.paymentMethod !== 'all') {
      where.paymentMethod = params.paymentMethod as Prisma.EnumPaymentMethodFilter<'Sale'>;
    }
    if (params.search?.trim()) {
      const q = params.search.trim();
      where.OR = [
        { invoiceNumber: { contains: q, mode: 'insensitive' } },
        { customer: { name: { contains: q, mode: 'insensitive' } } },
        { cashier: { fullName: { contains: q, mode: 'insensitive' } } },
      ];
    }

    const [items, total] = await Promise.all([
      this.prisma.sale.findMany({
        where,
        orderBy: { soldAt: 'desc' },
        skip,
        take: limit,
        include: {
          cashier: { select: { fullName: true, username: true } },
          customer: { select: { id: true, name: true, phone: true } },
          items: true,
        },
      }),
      this.prisma.sale.count({ where }),
    ]);

    return {
      items: items.map((s) => this.serializeSale(s)),
      meta: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  async getSaleById(id: string) {
    const sale = await this.prisma.sale.findUnique({
      where: { id },
      include: {
        cashier: { select: { fullName: true, username: true } },
        customer: { select: { id: true, name: true, phone: true } },
        items: true,
      },
    });
    if (!sale) throw new NotFoundException('Sale invoice not found');
    const store = await this.prisma.storeSetting.findUnique({ where: { id: 'default' } });
    return {
      sale: this.serializeSale(sale),
      store,
    };
  }
}

@Controller('sales')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SalesController {
  constructor(private sales: SalesService) {}

  @Get('pos-search')
  @RequirePermissions(PERMISSIONS.POS_ACCESS)
  posSearch(@Query('q') q?: string) {
    return this.sales.posSearch(q);
  }

  @Get('customers/search')
  @RequirePermissions(PERMISSIONS.POS_ACCESS)
  customerSearch(@Query('q') q?: string) {
    return this.sales.searchCustomers(q);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.POS_ACCESS)
  createSale(
    @Body(new ZodValidationPipe(createSaleSchema)) body: CreateSaleInput,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.sales.createSale(body, actor);
  }

  @Get()
  @RequirePermissions(PERMISSIONS.SALES_VIEW)
  listSales(
    @Query('search') search?: string,
    @Query('paymentMethod') paymentMethod?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.sales.listSales({
      search,
      paymentMethod,
      page: Number(page) || 1,
      limit: Number(limit) || 20,
    });
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.SALES_VIEW)
  getSale(@Param('id') id: string) {
    return this.sales.getSaleById(id);
  }
}

@Module({
  controllers: [SalesController],
  providers: [SalesService],
})
export class SalesModule {}

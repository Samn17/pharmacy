import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { BatchStatus, PaymentMethod, Prisma, PurchaseStatus, SaleStatus } from '@prisma/client';
import { PERMISSIONS } from '@pharmacy/shared';
import { PrismaService } from '../../prisma/prisma.module';
import { AuditService } from '../audit/audit.module';
import {
  AuthenticatedUser,
  CurrentUser,
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
} from '../../common/auth-helpers';

@Injectable()
export class OperationsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  listSuppliers() {
    return this.prisma.supplier.findMany({
      orderBy: { name: 'asc' },
      include: { _count: { select: { purchases: true } } },
    });
  }

  async createSupplier(body: {
    name: string;
    contactPerson?: string;
    phone: string;
    email?: string;
    address?: string;
  }) {
    if (!body.name?.trim() || !body.phone?.trim()) {
      throw new BadRequestException('Supplier name and phone are required');
    }
    return this.prisma.supplier.create({
      data: {
        name: body.name.trim(),
        contactPerson: body.contactPerson?.trim() || null,
        phone: body.phone.trim(),
        email: body.email?.trim() || null,
        address: body.address?.trim() || null,
      },
    });
  }

  listCustomers() {
    return this.prisma.customer.findMany({
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { sales: true } } },
    });
  }

  async createCustomer(body: { name: string; phone?: string; address?: string; notes?: string }) {
    if (!body.name?.trim()) throw new BadRequestException('Customer name is required');
    return this.prisma.customer.create({
      data: {
        name: body.name.trim(),
        phone: body.phone?.trim() || null,
        address: body.address?.trim() || null,
        notes: body.notes?.trim() || null,
      },
    });
  }

  listExpenseCategories() {
    return this.prisma.expenseCategory.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
    });
  }

  async listExpenses() {
    const items = await this.prisma.expense.findMany({
      where: { isVoided: false },
      orderBy: { expenseDate: 'desc' },
      take: 50,
      include: {
        category: { select: { name: true } },
        createdBy: { select: { fullName: true } },
      },
    });
    return items.map((e) => ({ ...e, amount: e.amount.toFixed(2) }));
  }

  async createExpense(
    body: { categoryId: string; description: string; amount: string; paymentMethod?: PaymentMethod },
    actorId: string,
  ) {
    if (!body.categoryId || !body.description?.trim() || !body.amount) {
      throw new BadRequestException('Category, description, and amount are required');
    }
    const created = await this.prisma.expense.create({
      data: {
        categoryId: body.categoryId,
        description: body.description.trim(),
        amount: new Prisma.Decimal(body.amount),
        paymentMethod: body.paymentMethod || 'CASH',
        createdById: actorId,
      },
      include: { category: { select: { name: true } } },
    });
    await this.audit.log({
      actorUserId: actorId,
      action: 'EXPENSE_RECORDED',
      entity: 'Expense',
      entityId: created.id,
      afterValue: { amount: created.amount.toFixed(2), description: created.description },
    });
    return { ...created, amount: created.amount.toFixed(2) };
  }

  // ==========================================
  // PURCHASES & GOODS RECEIVING (PHASE 3)
  // ==========================================
  async listPurchases() {
    const items = await this.prisma.purchase.findMany({
      orderBy: { purchaseDate: 'desc' },
      take: 40,
      include: {
        supplier: { select: { id: true, name: true } },
        items: {
          include: { medicine: { select: { id: true, name: true, sku: true } } },
        },
      },
    });
    return items.map((p) => ({
      ...p,
      subtotal: p.subtotal.toFixed(2),
      discount: p.discount.toFixed(2),
      totalAmount: p.totalAmount.toFixed(2),
      items: p.items.map((i) => ({
        ...i,
        unitPurchaseCost: i.unitPurchaseCost.toFixed(2),
        lineTotal: i.lineTotal.toFixed(2),
      })),
    }));
  }

  async createPurchase(
    body: {
      supplierId: string;
      invoiceRef?: string;
      notes?: string;
      items: { medicineId: string; orderedQty: number; unitPurchaseCost: string }[];
    },
    actorId: string,
  ) {
    if (!body.supplierId || !body.items || body.items.length === 0) {
      throw new BadRequestException('Supplier and at least one line item are required');
    }

    let subtotal = new Prisma.Decimal(0);
    const prepared = body.items.map((i) => {
      if (i.orderedQty < 1) throw new BadRequestException('Ordered quantity must be at least 1');
      const cost = new Prisma.Decimal(i.unitPurchaseCost);
      const lineTotal = cost.mul(i.orderedQty).toDecimalPlaces(2);
      subtotal = subtotal.plus(lineTotal);
      return {
        medicineId: i.medicineId,
        orderedQty: i.orderedQty,
        unitPurchaseCost: cost,
        lineTotal,
      };
    });

    const purchaseNumber = `PO-${Date.now().toString().slice(-6)}`;
    const created = await this.prisma.purchase.create({
      data: {
        purchaseNumber,
        supplierId: body.supplierId,
        invoiceRef: body.invoiceRef?.trim() || null,
        notes: body.notes?.trim() || null,
        status: PurchaseStatus.DRAFT,
        subtotal,
        discount: new Prisma.Decimal(0),
        totalAmount: subtotal,
        createdById: actorId,
        items: { create: prepared },
      },
      include: {
        supplier: { select: { name: true } },
        items: { include: { medicine: { select: { name: true } } } },
      },
    });

    await this.audit.log({
      actorUserId: actorId,
      action: 'PURCHASE_CREATED',
      entity: 'Purchase',
      entityId: created.id,
      afterValue: { purchaseNumber, totalAmount: created.totalAmount.toFixed(2) },
    });

    return {
      ...created,
      subtotal: created.subtotal.toFixed(2),
      discount: created.discount.toFixed(2),
      totalAmount: created.totalAmount.toFixed(2),
    };
  }

  async receivePurchaseGoods(
    purchaseId: string,
    body: {
      notes?: string;
      items: {
        purchaseItemId: string;
        receiveQty: number;
        batchNumber: string;
        rackNo?: string;
        expiryDate: string;
        sellingPrice: string;
      }[];
    },
    actorId: string,
  ) {
    if (!body.items || body.items.length === 0) {
      throw new BadRequestException('Provide at least one item to receive');
    }

    const purchase = await this.prisma.purchase.findUnique({
      where: { id: purchaseId },
      include: { items: true },
    });
    if (!purchase) throw new NotFoundException('Purchase order not found');
    if (purchase.status === PurchaseStatus.RECEIVED || purchase.status === PurchaseStatus.CANCELLED) {
      throw new BadRequestException(`Purchase ${purchase.purchaseNumber} is already ${purchase.status}`);
    }

    const now = new Date();
    const receiptNo = `GRN-${Date.now().toString().slice(-6)}`;

    const updated = await this.prisma.$transaction(async (tx) => {
      const receipt = await tx.goodsReceipt.create({
        data: {
          receiptNo,
          purchaseId,
          receivedById: actorId,
          notes: body.notes?.trim() || null,
        },
      });

      for (const line of body.items) {
        if (line.receiveQty < 1) continue;
        const pItem = purchase.items.find((pi) => pi.id === line.purchaseItemId);
        if (!pItem) throw new NotFoundException(`Purchase item not found: ${line.purchaseItemId}`);

        const remaining = pItem.orderedQty - pItem.receivedQty;
        if (line.receiveQty > remaining) {
          throw new BadRequestException(
            `Cannot receive ${line.receiveQty}; only ${remaining} remaining on order`,
          );
        }

        const expiryDate = new Date(line.expiryDate);
        if (Number.isNaN(expiryDate.getTime()) || expiryDate <= now) {
          throw new BadRequestException('Expiry date must be a valid future date');
        }

        const batch = await tx.medicineBatch.create({
          data: {
            medicineId: pItem.medicineId,
            batchNumber: line.batchNumber.trim(),
            rackNo: line.rackNo?.trim() || null,
            expiryDate,
            purchaseCost: pItem.unitPurchaseCost,
            sellingPrice: new Prisma.Decimal(line.sellingPrice),
            qtyReceived: line.receiveQty,
            qtyAvailable: line.receiveQty,
            status: BatchStatus.ACTIVE,
            supplierId: purchase.supplierId,
            goodsReceiptId: receipt.id,
          },
        });

        await tx.stockMovement.create({
          data: {
            medicineId: pItem.medicineId,
            batchId: batch.id,
            type: 'PURCHASE_RECEIVE',
            quantityDelta: line.receiveQty,
            referenceType: 'GOODS_RECEIPT',
            referenceId: receiptNo,
            reason: `Received against ${purchase.purchaseNumber}`,
            actorUserId: actorId,
          },
        });

        await tx.purchaseItem.update({
          where: { id: pItem.id },
          data: { receivedQty: { increment: line.receiveQty } },
        });
      }

      const refreshedItems = await tx.purchaseItem.findMany({ where: { purchaseId } });
      const allReceived = refreshedItems.every((i) => i.receivedQty >= i.orderedQty);
      const anyReceived = refreshedItems.some((i) => i.receivedQty > 0);
      const nextStatus = allReceived
        ? PurchaseStatus.RECEIVED
        : anyReceived
          ? PurchaseStatus.PARTIAL_RECEIVED
          : PurchaseStatus.DRAFT;

      return tx.purchase.update({
        where: { id: purchaseId },
        data: { status: nextStatus },
        include: { supplier: { select: { name: true } } },
      });
    });

    await this.audit.log({
      actorUserId: actorId,
      action: 'GOODS_RECEIVED',
      entity: 'Purchase',
      entityId: purchaseId,
      afterValue: { receiptNo, status: updated.status },
    });

    return { receiptNo, purchaseNumber: updated.purchaseNumber, status: updated.status };
  }

  // ==========================================
  // SALES RETURNS & REFUNDS (PHASE 5)
  // ==========================================
  async listReturns() {
    const items = await this.prisma.saleReturn.findMany({
      orderBy: { createdAt: 'desc' },
      take: 40,
      include: {
        sale: { select: { invoiceNumber: true } },
        authorizedBy: { select: { fullName: true } },
      },
    });
    return items.map((r) => ({ ...r, totalRefund: r.totalRefund.toFixed(2) }));
  }

  async getEligibleSaleForReturn(invoiceNumber: string) {
    const sale = await this.prisma.sale.findUnique({
      where: { invoiceNumber: invoiceNumber.trim() },
      include: {
        items: {
          include: {
            returnItems: true,
            allocations: { include: { batch: true } },
          },
        },
        returns: true,
      },
    });
    if (!sale) throw new NotFoundException(`Invoice ${invoiceNumber} not found`);

    const alreadyRefunded = sale.returns.reduce(
      (s, r) => s.plus(r.totalRefund),
      new Prisma.Decimal(0),
    );
    const maxRefundable = sale.totalAmount.minus(alreadyRefunded);

    return {
      saleId: sale.id,
      invoiceNumber: sale.invoiceNumber,
      totalAmount: sale.totalAmount.toFixed(2),
      maxRefundable: maxRefundable.toFixed(2),
      items: sale.items.map((item) => {
        const returnedQty = item.returnItems.reduce((s, ri) => s + ri.quantity, 0);
        const eligibleQty = Math.max(0, item.quantity - returnedQty);
        const unitRefund = item.lineTotal.div(item.quantity).toDecimalPlaces(2);
        return {
          saleItemId: item.id,
          medicineId: item.medicineId,
          medicineName: item.medicineName,
          soldQty: item.quantity,
          returnedQty,
          eligibleQty,
          unitRefund: unitRefund.toFixed(2),
        };
      }),
    };
  }

  async createSaleReturn(
    body: {
      saleId: string;
      reason: string;
      method?: PaymentMethod;
      items: { saleItemId: string; quantity: number; isSaleable: boolean }[];
    },
    actorId: string,
  ) {
    if (!body.saleId || !body.reason?.trim() || !body.items?.length) {
      throw new BadRequestException('Sale, reason, and at least one return item are required');
    }

    const sale = await this.prisma.sale.findUnique({
      where: { id: body.saleId },
      include: {
        items: {
          include: {
            returnItems: true,
            allocations: { include: { batch: true } },
          },
        },
        returns: true,
      },
    });
    if (!sale) throw new NotFoundException('Original sale not found');

    const alreadyRefunded = sale.returns.reduce(
      (s, r) => s.plus(r.totalRefund),
      new Prisma.Decimal(0),
    );
    const maxRefundable = sale.totalAmount.minus(alreadyRefunded);

    let totalRefund = new Prisma.Decimal(0);
    const preparedLines: {
      saleItemId: string;
      medicineId: string;
      batchId: string | null;
      batchExpired: boolean;
      quantity: number;
      isSaleable: boolean;
      restocked: boolean;
      refundAmount: Prisma.Decimal;
    }[] = [];

    const now = new Date();

    for (const line of body.items) {
      if (line.quantity < 1) continue;
      const saleItem = sale.items.find((si) => si.id === line.saleItemId);
      if (!saleItem) throw new NotFoundException(`Sale item not found: ${line.saleItemId}`);

      const alreadyReturned = saleItem.returnItems.reduce((s, ri) => s + ri.quantity, 0);
      const eligible = saleItem.quantity - alreadyReturned;
      if (line.quantity > eligible) {
        throw new BadRequestException(
          `Cannot return ${line.quantity} of ${saleItem.medicineName}; only ${eligible} eligible`,
        );
      }

      const unitPrice = saleItem.lineTotal.div(saleItem.quantity);
      const lineRefund = unitPrice.mul(line.quantity).toDecimalPlaces(2);
      totalRefund = totalRefund.plus(lineRefund);

      const alloc = saleItem.allocations[0];
      const batchExpired = alloc ? alloc.batch.expiryDate <= now : true;
      const canRestock = Boolean(line.isSaleable && alloc && !batchExpired);

      preparedLines.push({
        saleItemId: saleItem.id,
        medicineId: saleItem.medicineId,
        batchId: alloc?.batchId ?? null,
        batchExpired,
        quantity: line.quantity,
        isSaleable: line.isSaleable,
        restocked: canRestock,
        refundAmount: lineRefund,
      });
    }

    if (preparedLines.length === 0) {
      throw new BadRequestException('Select at least one item quantity to return');
    }
    if (totalRefund.gt(maxRefundable)) {
      throw new BadRequestException(
        `Refund Rs. ${totalRefund.toFixed(2)} exceeds maximum refundable Rs. ${maxRefundable.toFixed(2)}`,
      );
    }

    const returnNumber = `RET-${Date.now().toString().slice(-6)}`;

    const created = await this.prisma.$transaction(async (tx) => {
      const sr = await tx.saleReturn.create({
        data: {
          returnNumber,
          saleId: sale.id,
          reason: body.reason.trim(),
          totalRefund,
          authorizedById: actorId,
          items: {
            create: preparedLines.map((pl) => ({
              saleItemId: pl.saleItemId,
              quantity: pl.quantity,
              isSaleable: pl.isSaleable,
              restocked: pl.restocked,
              refundAmount: pl.refundAmount,
            })),
          },
          refunds: {
            create: {
              method: body.method || PaymentMethod.CASH,
              amount: totalRefund,
              authorizedById: actorId,
            },
          },
        },
      });

      for (const pl of preparedLines) {
        if (pl.restocked && pl.batchId) {
          await tx.medicineBatch.update({
            where: { id: pl.batchId },
            data: {
              qtyAvailable: { increment: pl.quantity },
              status: BatchStatus.ACTIVE,
            },
          });
        }
        await tx.stockMovement.create({
          data: {
            medicineId: pl.medicineId,
            batchId: pl.batchId,
            type: pl.restocked ? 'CUSTOMER_RETURN_RESTOCK' : 'CUSTOMER_RETURN_DAMAGED',
            quantityDelta: pl.restocked ? pl.quantity : 0,
            referenceType: 'SALE_RETURN',
            referenceId: returnNumber,
            reason: body.reason.trim(),
            actorUserId: actorId,
          },
        });
      }

      const nextSaleStatus = totalRefund.eq(maxRefundable)
        ? SaleStatus.RETURNED
        : SaleStatus.PARTIAL_RETURNED;

      await tx.sale.update({
        where: { id: sale.id },
        data: { status: nextSaleStatus },
      });

      return sr;
    });

    await this.audit.log({
      actorUserId: actorId,
      action: 'SALE_RETURN_PROCESSED',
      entity: 'SaleReturn',
      entityId: created.id,
      reason: body.reason.trim(),
      afterValue: {
        returnNumber,
        invoiceNumber: sale.invoiceNumber,
        totalRefund: totalRefund.toFixed(2),
      },
    });

    return { ...created, totalRefund: created.totalRefund.toFixed(2) };
  }

  async updateStoreSettings(
    body: {
      storeName?: string;
      phone?: string;
      email?: string;
      address?: string;
      nearExpiryAlertDays?: number;
      receiptFooter?: string;
    },
    actorId: string,
  ) {
    const updated = await this.prisma.storeSetting.upsert({
      where: { id: 'default' },
      update: {
        ...(body.storeName !== undefined ? { storeName: body.storeName.trim() } : {}),
        ...(body.phone !== undefined ? { phone: body.phone.trim() } : {}),
        ...(body.email !== undefined ? { email: body.email.trim() } : {}),
        ...(body.address !== undefined ? { address: body.address.trim() } : {}),
        ...(body.nearExpiryAlertDays !== undefined
          ? { nearExpiryAlertDays: Number(body.nearExpiryAlertDays) }
          : {}),
        ...(body.receiptFooter !== undefined ? { receiptFooter: body.receiptFooter.trim() } : {}),
      },
      create: {
        id: 'default',
        storeName: body.storeName?.trim() || '[Your Medical Store Name]',
      },
    });

    await this.audit.log({
      actorUserId: actorId,
      action: 'SETTINGS_UPDATED',
      entity: 'StoreSetting',
      entityId: 'default',
    });

    return updated;
  }
}

@Controller()
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class OperationsController {
  constructor(private ops: OperationsService) {}

  @Get('suppliers')
  @RequirePermissions(PERMISSIONS.SUPPLIERS_MANAGE)
  suppliers() {
    return this.ops.listSuppliers();
  }

  @Post('suppliers')
  @RequirePermissions(PERMISSIONS.SUPPLIERS_MANAGE)
  createSupplier(
    @Body()
    body: {
      name: string;
      contactPerson?: string;
      phone: string;
      email?: string;
      address?: string;
    },
  ) {
    return this.ops.createSupplier(body);
  }

  @Get('customers')
  @RequirePermissions(PERMISSIONS.CUSTOMERS_VIEW)
  customers() {
    return this.ops.listCustomers();
  }

  @Post('customers')
  @RequirePermissions(PERMISSIONS.CUSTOMERS_MANAGE)
  createCustomer(
    @Body() body: { name: string; phone?: string; address?: string; notes?: string },
  ) {
    return this.ops.createCustomer(body);
  }

  @Get('expense-categories')
  @RequirePermissions(PERMISSIONS.EXPENSES_VIEW)
  expenseCategories() {
    return this.ops.listExpenseCategories();
  }

  @Get('expenses')
  @RequirePermissions(PERMISSIONS.EXPENSES_VIEW)
  expenses() {
    return this.ops.listExpenses();
  }

  @Post('expenses')
  @RequirePermissions(PERMISSIONS.EXPENSES_MANAGE)
  createExpense(
    @Body()
    body: {
      categoryId: string;
      description: string;
      amount: string;
      paymentMethod?: PaymentMethod;
    },
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.ops.createExpense(body, actor.id);
  }

  @Get('purchases')
  @RequirePermissions(PERMISSIONS.PURCHASES_VIEW)
  purchases() {
    return this.ops.listPurchases();
  }

  @Post('purchases')
  @RequirePermissions(PERMISSIONS.PURCHASES_MANAGE)
  createPurchase(
    @Body()
    body: {
      supplierId: string;
      invoiceRef?: string;
      notes?: string;
      items: { medicineId: string; orderedQty: number; unitPurchaseCost: string }[];
    },
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.ops.createPurchase(body, actor.id);
  }

  @Post('purchases/:id/receive')
  @RequirePermissions(PERMISSIONS.INVENTORY_RECEIVE)
  receiveGoods(
    @Param('id') id: string,
    @Body()
    body: {
      notes?: string;
      items: {
        purchaseItemId: string;
        receiveQty: number;
        batchNumber: string;
        rackNo?: string;
        expiryDate: string;
        sellingPrice: string;
      }[];
    },
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.ops.receivePurchaseGoods(id, body, actor.id);
  }

  @Get('returns')
  @RequirePermissions(PERMISSIONS.SALES_RETURN)
  returns() {
    return this.ops.listReturns();
  }

  @Get('returns/eligible/:invoiceNumber')
  @RequirePermissions(PERMISSIONS.SALES_RETURN)
  eligible(@Param('invoiceNumber') invoiceNumber: string) {
    return this.ops.getEligibleSaleForReturn(invoiceNumber);
  }

  @Post('returns')
  @RequirePermissions(PERMISSIONS.SALES_RETURN)
  createReturn(
    @Body()
    body: {
      saleId: string;
      reason: string;
      method?: PaymentMethod;
      items: { saleItemId: string; quantity: number; isSaleable: boolean }[];
    },
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.ops.createSaleReturn(body, actor.id);
  }

  @Patch('settings/store')
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  updateSettings(
    @Body()
    body: {
      storeName?: string;
      phone?: string;
      email?: string;
      address?: string;
      nearExpiryAlertDays?: number;
      receiptFooter?: string;
    },
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.ops.updateStoreSettings(body, actor.id);
  }
}

@Module({
  controllers: [OperationsController],
  providers: [OperationsService],
})
export class OperationsModule {}

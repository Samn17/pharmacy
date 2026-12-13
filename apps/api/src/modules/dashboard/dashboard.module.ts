import { BadRequestException, Controller, Get, Injectable, Module, Query, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PERMISSIONS } from '@pharmacy/shared';
import { PrismaService } from '../../prisma/prisma.module';
import { JwtAuthGuard, PermissionsGuard, RequirePermissions } from '../../common/auth-helpers';

@Injectable()
export class DashboardService {
  constructor(private prisma: PrismaService) {}

  private pctTrend(current: Prisma.Decimal, previous: Prisma.Decimal): number | null {
    if (previous.lte(0)) return null;
    return Number(current.minus(previous).div(previous).mul(100).toFixed(1));
  }

  async getSummary() {
    const now = new Date();
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);

    const startOfYesterday = new Date(startOfToday);
    startOfYesterday.setDate(startOfYesterday.getDate() - 1);

    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfPrevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);

    const [
      todaySalesAgg,
      yesterdaySalesAgg,
      monthSalesAgg,
      prevMonthSalesAgg,
      todayExpensesAgg,
      monthExpensesAgg,
      todayReturnsAgg,
      todayAllocations,
      allAllocations,
      recentSales,
      topItems,
    ] = await Promise.all([
      this.prisma.sale.aggregate({
        where: { status: { not: 'VOIDED' }, soldAt: { gte: startOfToday } },
        _sum: { totalAmount: true },
        _count: true,
      }),
      this.prisma.sale.aggregate({
        where: { status: { not: 'VOIDED' }, soldAt: { gte: startOfYesterday, lt: startOfToday } },
        _sum: { totalAmount: true },
      }),
      this.prisma.sale.aggregate({
        where: { status: { not: 'VOIDED' }, soldAt: { gte: startOfMonth } },
        _sum: { totalAmount: true },
      }),
      this.prisma.sale.aggregate({
        where: { status: { not: 'VOIDED' }, soldAt: { gte: startOfPrevMonth, lt: startOfMonth } },
        _sum: { totalAmount: true },
      }),
      this.prisma.expense.aggregate({
        where: { isVoided: false, expenseDate: { gte: startOfToday } },
        _sum: { amount: true },
      }),
      this.prisma.expense.aggregate({
        where: { isVoided: false, expenseDate: { gte: startOfMonth } },
        _sum: { amount: true },
      }),
      this.prisma.saleReturn.aggregate({
        where: { createdAt: { gte: startOfToday } },
        _sum: { totalRefund: true },
      }),
      this.prisma.saleBatchAllocation.findMany({
        where: { saleItem: { sale: { soldAt: { gte: startOfToday }, status: { not: 'VOIDED' } } } },
        select: { quantity: true, unitCost: true },
      }),
      this.prisma.saleBatchAllocation.findMany({
        where: { saleItem: { sale: { soldAt: { gte: startOfMonth }, status: { not: 'VOIDED' } } } },
        select: { quantity: true, unitCost: true },
      }),
      this.prisma.sale.findMany({
        orderBy: { soldAt: 'desc' },
        take: 5,
        include: {
          customer: { select: { name: true } },
          cashier: { select: { fullName: true } },
          items: true,
          _count: { select: { items: true } },
        },
      }),
      this.prisma.saleItem.groupBy({
        by: ['medicineId', 'medicineName'],
        _sum: { quantity: true, lineTotal: true },
        orderBy: { _sum: { quantity: 'desc' } },
        take: 5,
      }),
    ]);

    const todayGross = todaySalesAgg._sum.totalAmount ?? new Prisma.Decimal(0);
    const todayRefunds = todayReturnsAgg._sum.totalRefund ?? new Prisma.Decimal(0);
    const todaySalesNet = todayGross.minus(todayRefunds);
    const yesterdaySales = yesterdaySalesAgg._sum.totalAmount ?? new Prisma.Decimal(0);

    const monthRevenue = monthSalesAgg._sum.totalAmount ?? new Prisma.Decimal(0);
    const prevMonthRevenue = prevMonthSalesAgg._sum.totalAmount ?? new Prisma.Decimal(0);

    let todayCogs = new Prisma.Decimal(0);
    for (const a of todayAllocations) {
      todayCogs = todayCogs.plus(a.unitCost.mul(a.quantity));
    }
    const todayProfit = todaySalesNet.minus(todayCogs);

    let monthCogs = new Prisma.Decimal(0);
    for (const a of allAllocations) {
      monthCogs = monthCogs.plus(a.unitCost.mul(a.quantity));
    }
    const monthExpenses = monthExpensesAgg._sum.amount ?? new Prisma.Decimal(0);
    const todayExpenses = todayExpensesAgg._sum.amount ?? new Prisma.Decimal(0);

    return {
      todaySales: todaySalesNet.toFixed(2),
      todaySalesTrend: this.pctTrend(todaySalesNet, yesterdaySales),
      todayInvoiceCount: todaySalesAgg._count,
      totalRevenue: monthRevenue.toFixed(2),
      totalRevenueTrend: this.pctTrend(monthRevenue, prevMonthRevenue),
      todayProfit: todayProfit.toFixed(2),
      monthGrossProfit: monthRevenue.minus(monthCogs).toFixed(2),
      totalExpenses: monthExpenses.toFixed(2),
      todayExpenses: todayExpenses.toFixed(2),
      recentSales: recentSales.map((s) => ({
        id: s.id,
        invoiceNumber: s.invoiceNumber,
        customerName: s.customer?.name || 'Walk-in',
        itemCount: s._count.items,
        totalAmount: s.totalAmount.toFixed(2),
        subtotal: s.subtotal.toFixed(2),
        discountAmount: s.discountAmount.toFixed(2),
        taxAmount: s.taxAmount.toFixed(2),
        amountTendered: s.amountTendered.toFixed(2),
        changeDue: s.changeDue.toFixed(2),
        paymentMethod: s.paymentMethod,
        soldAt: s.soldAt,
        cashier: s.cashier,
        customer: s.customer,
        items: s.items.map((i) => ({
          id: i.id,
          medicineName: i.medicineName,
          quantity: i.quantity,
          unitPrice: i.unitPrice.toFixed(2),
          lineTotal: i.lineTotal.toFixed(2),
        })),
      })),
      topSelling: topItems.map((t) => ({
        medicineId: t.medicineId,
        medicineName: t.medicineName,
        qtySold: t._sum.quantity ?? 0,
        revenue: (t._sum.lineTotal ?? new Prisma.Decimal(0)).toFixed(2),
      })),
    };
  }

  async getSalesSeries(range = '7d', startDateStr?: string, endDateStr?: string) {
    let start: Date;
    let end: Date = new Date();
    end.setHours(23, 59, 59, 999);

    if (range === 'custom' && startDateStr && endDateStr) {
      start = new Date(`${startDateStr}T00:00:00`);
      end = new Date(`${endDateStr}T23:59:59.999`);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
        throw new BadRequestException('Invalid custom date range');
      }
    } else {
      const days = range === '30d' ? 30 : 7;
      start = new Date();
      start.setDate(start.getDate() - (days - 1));
      start.setHours(0, 0, 0, 0);
    }

    const sales = await this.prisma.sale.findMany({
      where: { status: { not: 'VOIDED' }, soldAt: { gte: start, lte: end } },
      select: { soldAt: true, totalAmount: true },
    });

    const buckets = new Map<string, Prisma.Decimal>();
    const cursor = new Date(start);
    while (cursor <= end) {
      const key = cursor.toISOString().slice(0, 10);
      buckets.set(key, new Prisma.Decimal(0));
      cursor.setDate(cursor.getDate() + 1);
      if (buckets.size > 90) break;
    }

    for (const s of sales) {
      const key = s.soldAt.toISOString().slice(0, 10);
      if (buckets.has(key)) {
        buckets.set(key, buckets.get(key)!.plus(s.totalAmount));
      }
    }

    const useWeekday = buckets.size <= 7;
    return Array.from(buckets.entries()).map(([date, amount]) => ({
      date,
      label: new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
        weekday: useWeekday ? 'short' : undefined,
        month: !useWeekday ? 'short' : undefined,
        day: !useWeekday ? 'numeric' : undefined,
      }),
      amount: Number(amount.toFixed(2)),
    }));
  }

  async getAlerts() {
    const setting = await this.prisma.storeSetting.findUnique({ where: { id: 'default' } });
    const alertDays = setting?.nearExpiryAlertDays ?? 90;
    const now = new Date();
    const nearCutoff = new Date(now.getTime() + alertDays * 24 * 60 * 60 * 1000);

    const [medicines, nearBatches, recentPurchases] = await Promise.all([
      this.prisma.medicine.findMany({
        where: { isActive: true },
        select: {
          id: true,
          name: true,
          lowStockThreshold: true,
          batches: {
            where: { status: 'ACTIVE', expiryDate: { gt: now } },
            select: { qtyAvailable: true },
          },
        },
      }),
      this.prisma.medicineBatch.findMany({
        where: {
          qtyAvailable: { gt: 0 },
          expiryDate: { gt: now, lte: nearCutoff },
          status: 'ACTIVE',
        },
        orderBy: { expiryDate: 'asc' },
        take: 4,
        include: { medicine: { select: { name: true } } },
      }),
      this.prisma.purchase.findMany({
        orderBy: { createdAt: 'desc' },
        take: 2,
        include: { supplier: { select: { name: true } } },
      }),
    ]);

    const lowStock = medicines
      .map((m) => ({
        id: m.id,
        name: m.name,
        available: m.batches.reduce((s, b) => s + b.qtyAvailable, 0),
        threshold: m.lowStockThreshold,
      }))
      .filter((m) => m.available <= m.threshold)
      .slice(0, 4);

    const expiringSoon = nearBatches.map((b) => {
      const daysLeft = Math.max(
        0,
        Math.ceil((b.expiryDate.getTime() - now.getTime()) / (24 * 60 * 60 * 1000)),
      );
      return {
        id: b.id,
        medicineName: b.medicine.name,
        batchNumber: b.batchNumber,
        daysLeft,
      };
    });

    return {
      lowStock,
      expiringSoon,
      recentPurchases: recentPurchases.map((p) => ({
        id: p.id,
        purchaseNumber: p.purchaseNumber,
        supplierName: p.supplier.name,
        createdAt: p.createdAt,
      })),
    };
  }

  async globalSearch(q: string) {
    const trimmed = q?.trim() || '';
    if (!trimmed) return { medicines: [], customers: [], invoices: [] };

    const [medicines, customers, invoices] = await Promise.all([
      this.prisma.medicine.findMany({
        where: {
          isActive: true,
          OR: [
            { name: { contains: trimmed, mode: 'insensitive' } },
            { genericName: { contains: trimmed, mode: 'insensitive' } },
            { sku: { contains: trimmed, mode: 'insensitive' } },
            { barcode: { contains: trimmed, mode: 'insensitive' } },
          ],
        },
        take: 5,
        select: { id: true, sku: true, name: true, genericName: true },
      }),
      this.prisma.customer.findMany({
        where: {
          OR: [
            { name: { contains: trimmed, mode: 'insensitive' } },
            { phone: { contains: trimmed, mode: 'insensitive' } },
          ],
        },
        take: 5,
        select: { id: true, name: true, phone: true },
      }),
      this.prisma.sale.findMany({
        where: {
          OR: [
            { invoiceNumber: { contains: trimmed, mode: 'insensitive' } },
            { customer: { name: { contains: trimmed, mode: 'insensitive' } } },
          ],
        },
        take: 5,
        orderBy: { soldAt: 'desc' },
        select: { id: true, invoiceNumber: true, totalAmount: true, soldAt: true },
      }),
    ]);

    return {
      medicines,
      customers,
      invoices: invoices.map((i) => ({ ...i, totalAmount: i.totalAmount.toFixed(2) })),
    };
  }

  async getInventoryReport() {
    const now = new Date();
    const batches = await this.prisma.medicineBatch.findMany({
      where: { qtyAvailable: { gt: 0 } },
      orderBy: { expiryDate: 'asc' },
      include: { medicine: { select: { name: true, sku: true, unitLabel: true } } },
    });

    let totalCostValuation = new Prisma.Decimal(0);
    let totalRetailValuation = new Prisma.Decimal(0);

    const rows = batches.map((b) => {
      const costVal = b.purchaseCost.mul(b.qtyAvailable);
      const retailVal = b.sellingPrice.mul(b.qtyAvailable);
      totalCostValuation = totalCostValuation.plus(costVal);
      totalRetailValuation = totalRetailValuation.plus(retailVal);
      return {
        id: b.id,
        sku: b.medicine.sku,
        medicineName: b.medicine.name,
        batchNumber: b.batchNumber,
        expiryDate: b.expiryDate,
        isExpired: b.expiryDate <= now || b.status === 'EXPIRED',
        qtyAvailable: b.qtyAvailable,
        unitCost: b.purchaseCost.toFixed(2),
        costValue: costVal.toFixed(2),
        retailValue: retailVal.toFixed(2),
      };
    });

    return {
      valuationMethod: 'Recorded Batch Purchase Cost',
      totalCostValuation: totalCostValuation.toFixed(2),
      totalRetailValuation: totalRetailValuation.toFixed(2),
      rows,
    };
  }

  async getProfitLossReport(startDateStr?: string, endDateStr?: string) {
    const start = startDateStr
      ? new Date(`${startDateStr}T00:00:00`)
      : new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    const end = endDateStr ? new Date(`${endDateStr}T23:59:59.999`) : new Date();

    const [salesAgg, returnsAgg, expensesAgg, allocations] = await Promise.all([
      this.prisma.sale.aggregate({
        where: { status: { not: 'VOIDED' }, soldAt: { gte: start, lte: end } },
        _sum: { subtotal: true, discountAmount: true, totalAmount: true },
        _count: true,
      }),
      this.prisma.saleReturn.aggregate({
        where: { createdAt: { gte: start, lte: end } },
        _sum: { totalRefund: true },
      }),
      this.prisma.expense.aggregate({
        where: { isVoided: false, expenseDate: { gte: start, lte: end } },
        _sum: { amount: true },
      }),
      this.prisma.saleBatchAllocation.findMany({
        where: { saleItem: { sale: { soldAt: { gte: start, lte: end }, status: { not: 'VOIDED' } } } },
        select: { quantity: true, unitCost: true },
      }),
    ]);

    const grossSales = salesAgg._sum.subtotal ?? new Prisma.Decimal(0);
    const discounts = salesAgg._sum.discountAmount ?? new Prisma.Decimal(0);
    const returns = returnsAgg._sum.totalRefund ?? new Prisma.Decimal(0);
    const netSales = (salesAgg._sum.totalAmount ?? new Prisma.Decimal(0)).minus(returns);

    let cogs = new Prisma.Decimal(0);
    for (const a of allocations) {
      cogs = cogs.plus(a.unitCost.mul(a.quantity));
    }

    const grossProfit = netSales.minus(cogs);
    const operatingExpenses = expensesAgg._sum.amount ?? new Prisma.Decimal(0);
    const netProfit = grossProfit.minus(operatingExpenses);

    return {
      periodStart: start.toISOString(),
      periodEnd: end.toISOString(),
      invoiceCount: salesAgg._count,
      grossSales: grossSales.toFixed(2),
      discounts: discounts.toFixed(2),
      returns: returns.toFixed(2),
      netSales: netSales.toFixed(2),
      cogs: cogs.toFixed(2),
      grossProfit: grossProfit.toFixed(2),
      operatingExpenses: operatingExpenses.toFixed(2),
      netProfit: netProfit.toFixed(2),
    };
  }
}

@Controller()
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class DashboardController {
  constructor(private dashboard: DashboardService) {}

  @Get('dashboard/summary')
  @RequirePermissions(PERMISSIONS.DASHBOARD_VIEW)
  summary() {
    return this.dashboard.getSummary();
  }

  @Get('dashboard/sales-series')
  @RequirePermissions(PERMISSIONS.DASHBOARD_VIEW)
  series(
    @Query('range') range?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.dashboard.getSalesSeries(range, startDate, endDate);
  }

  @Get('dashboard/alerts')
  @RequirePermissions(PERMISSIONS.DASHBOARD_VIEW)
  alerts() {
    return this.dashboard.getAlerts();
  }

  @Get('search')
  @RequirePermissions(PERMISSIONS.DASHBOARD_VIEW)
  search(@Query('q') q: string) {
    return this.dashboard.globalSearch(q);
  }

  @Get('reports/inventory')
  @RequirePermissions(PERMISSIONS.REPORTS_VIEW)
  inventoryReport() {
    return this.dashboard.getInventoryReport();
  }

  @Get('reports/profit-loss')
  @RequirePermissions(PERMISSIONS.REPORTS_FINANCIAL)
  profitLoss(@Query('startDate') startDate?: string, @Query('endDate') endDate?: string) {
    return this.dashboard.getProfitLossReport(startDate, endDate);
  }
}

@Module({
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}

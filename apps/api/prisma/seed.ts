import { PrismaClient, RoleCode } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { PERMISSIONS } from '@pharmacy/shared';

const prisma = new PrismaClient();

const ROLE_PERMISSION_MAP: Record<RoleCode, string[]> = {
  OWNER: Object.values(PERMISSIONS),
  ADMIN: [
    PERMISSIONS.DASHBOARD_VIEW,
    PERMISSIONS.POS_ACCESS,
    PERMISSIONS.SALES_VIEW,
    PERMISSIONS.SALES_DISCOUNT,
    PERMISSIONS.SALES_RETURN,
    PERMISSIONS.MEDICINES_VIEW,
    PERMISSIONS.MEDICINES_MANAGE,
    PERMISSIONS.INVENTORY_VIEW,
    PERMISSIONS.INVENTORY_RECEIVE,
    PERMISSIONS.INVENTORY_ADJUST,
    PERMISSIONS.PURCHASES_VIEW,
    PERMISSIONS.PURCHASES_MANAGE,
    PERMISSIONS.SUPPLIERS_MANAGE,
    PERMISSIONS.CUSTOMERS_VIEW,
    PERMISSIONS.CUSTOMERS_MANAGE,
    PERMISSIONS.EXPENSES_VIEW,
    PERMISSIONS.EXPENSES_MANAGE,
    PERMISSIONS.REPORTS_VIEW,
  ],
  PHARMACIST: [
    PERMISSIONS.DASHBOARD_VIEW,
    PERMISSIONS.POS_ACCESS,
    PERMISSIONS.SALES_VIEW,
    PERMISSIONS.MEDICINES_VIEW,
    PERMISSIONS.MEDICINES_MANAGE,
    PERMISSIONS.INVENTORY_VIEW,
    PERMISSIONS.CUSTOMERS_VIEW,
  ],
  CASHIER: [
    PERMISSIONS.DASHBOARD_VIEW,
    PERMISSIONS.POS_ACCESS,
    PERMISSIONS.SALES_VIEW,
    PERMISSIONS.MEDICINES_VIEW,
    PERMISSIONS.CUSTOMERS_VIEW,
  ],
  INVENTORY_STAFF: [
    PERMISSIONS.DASHBOARD_VIEW,
    PERMISSIONS.MEDICINES_VIEW,
    PERMISSIONS.MEDICINES_MANAGE,
    PERMISSIONS.INVENTORY_VIEW,
    PERMISSIONS.INVENTORY_RECEIVE,
    PERMISSIONS.INVENTORY_ADJUST,
    PERMISSIONS.PURCHASES_VIEW,
    PERMISSIONS.SUPPLIERS_MANAGE,
  ],
};

async function main() {
  if (process.env.NODE_ENV === 'production' && !process.env.ALLOW_DEV_SEED) {
    throw new Error('Refusing to run development seed in production');
  }

  console.log('Seeding Medical Store Management System (Phase 0)...');

  // 1. Store Settings
  await prisma.storeSetting.upsert({
    where: { id: 'default' },
    update: {},
    create: {
      id: 'default',
      storeName: '[Your Medical Store Name]',
      tagline: 'Main Branch • Pakistan',
      currency: 'PKR',
      timezone: 'Asia/Karachi',
      invoicePrefix: 'INV',
      nextInvoiceNumber: 1001,
      nearExpiryAlertDays: 90,
      taxEnabled: false,
      receiptPaperSize: '80mm',
    },
  });

  // 2. Permissions
  const permissionRecords: Record<string, string> = {};
  for (const code of Object.values(PERMISSIONS)) {
    const [mod] = code.split(':');
    const perm = await prisma.permission.upsert({
      where: { code },
      update: { module: mod },
      create: {
        code,
        module: mod,
        description: `Permission to ${code.replace(':', ' ')}`,
      },
    });
    permissionRecords[code] = perm.id;
  }

  // 3. Roles & RolePermissions
  const roleDefs: { code: RoleCode; name: string; description: string }[] = [
    { code: 'OWNER', name: 'Owner / Super Admin', description: 'Full system access and settings' },
    { code: 'ADMIN', name: 'Admin / Manager', description: 'Daily store operations and reports' },
    { code: 'PHARMACIST', name: 'Pharmacist', description: 'Dispensing, medicines, and batch checks' },
    { code: 'CASHIER', name: 'Cashier', description: 'Counter POS billing and sales history' },
    { code: 'INVENTORY_STAFF', name: 'Inventory Staff', description: 'Goods receiving and stock control' },
  ];

  const roleIds: Record<string, string> = {};
  for (const r of roleDefs) {
    const role = await prisma.role.upsert({
      where: { code: r.code },
      update: { name: r.name, description: r.description },
      create: r,
    });
    roleIds[r.code] = role.id;

    await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
    const codes = ROLE_PERMISSION_MAP[r.code];
    await prisma.rolePermission.createMany({
      data: codes.map((c) => ({ roleId: role.id, permissionId: permissionRecords[c] })),
    });
  }

  // 4. Single Store Owner Account (Development Seed)
  const devPassword = process.env.DEV_SEED_PASSWORD || 'StoreAdmin!2026';
  const passwordHash = await bcrypt.hash(devPassword, 10);

  await prisma.user.upsert({
    where: { username: 'owner' },
    update: { fullName: 'Store Owner', roleId: roleIds['OWNER'], isActive: true },
    create: {
      username: 'owner',
      fullName: 'Store Owner',
      email: 'owner@store.local',
      phone: '03001112233',
      passwordHash,
      roleId: roleIds['OWNER'],
      isActive: true,
    },
  });

  await prisma.user.updateMany({
    where: { username: { in: ['pharmacist', 'cashier'] } },
    data: { isActive: false },
  });

  // 5. Expense Categories
  for (const name of ['Rent', 'Utilities', 'Staff Salaries', 'Transport & Delivery', 'Miscellaneous']) {
    await prisma.expenseCategory.upsert({
      where: { name },
      update: {},
      create: { name },
    });
  }

  // 6. Sample Categories, Brands, Manufacturers, Medicines & Batches (Dev only)
  const catPain = await prisma.category.upsert({
    where: { slug: 'pain-fever' },
    update: {},
    create: { name: 'Pain & Fever', slug: 'pain-fever' },
  });
  const catAbx = await prisma.category.upsert({
    where: { slug: 'antibiotics' },
    update: {},
    create: { name: 'Antibiotics', slug: 'antibiotics' },
  });
  const catGastric = await prisma.category.upsert({
    where: { slug: 'gastric-care' },
    update: {},
    create: { name: 'Gastric Care', slug: 'gastric-care' },
  });

  const brandGsk = await prisma.brand.upsert({
    where: { slug: 'gsk' },
    update: {},
    create: { name: 'GSK', slug: 'gsk' },
  });
  const brandGetz = await prisma.brand.upsert({
    where: { slug: 'getz-pharma' },
    update: {},
    create: { name: 'Getz Pharma', slug: 'getz-pharma' },
  });

  const mfgGsk = await prisma.manufacturer.upsert({
    where: { name: 'GlaxoSmithKline Pakistan' },
    update: {},
    create: { name: 'GlaxoSmithKline Pakistan', country: 'Pakistan' },
  });

  const panadol = await prisma.medicine.upsert({
    where: { sku: 'TAB-001' },
    update: {},
    create: {
      sku: 'TAB-001',
      barcode: '8964000100011',
      name: 'Panadol 500mg Tablet',
      genericName: 'Paracetamol',
      strength: '500mg',
      dosageForm: 'Tablet',
      packSize: '10 Tablets / Strip',
      unitLabel: 'Strip',
      lowStockThreshold: 20,
      requiresPrescription: false,
      categoryId: catPain.id,
      brandId: brandGsk.id,
      manufacturerId: mfgGsk.id,
    },
  });

  const augmentin = await prisma.medicine.upsert({
    where: { sku: 'TAB-002' },
    update: {},
    create: {
      sku: 'TAB-002',
      barcode: '8964000100028',
      name: 'Augmentin 625mg Tablet',
      genericName: 'Amoxicillin + Clavulanic Acid',
      strength: '625mg',
      dosageForm: 'Tablet',
      packSize: '6 Tablets / Strip',
      unitLabel: 'Strip',
      lowStockThreshold: 10,
      requiresPrescription: true,
      categoryId: catAbx.id,
      brandId: brandGsk.id,
      manufacturerId: mfgGsk.id,
    },
  });

  const risek = await prisma.medicine.upsert({
    where: { sku: 'CAP-003' },
    update: {},
    create: {
      sku: 'CAP-003',
      barcode: '8964000100035',
      name: 'Risek 20mg Capsule',
      genericName: 'Omeprazole',
      strength: '20mg',
      dosageForm: 'Capsule',
      packSize: '14 Capsules / Strip',
      unitLabel: 'Strip',
      lowStockThreshold: 15,
      requiresPrescription: false,
      categoryId: catGastric.id,
      brandId: brandGetz.id,
    },
  });

  await prisma.medicineBatch.upsert({
    where: { medicineId_batchNumber: { medicineId: panadol.id, batchNumber: 'BT260401' } },
    update: {},
    create: {
      medicineId: panadol.id,
      batchNumber: 'BT260401',
      rackNo: 'R1-S1',
      expiryDate: new Date('2028-04-30T00:00:00Z'),
      purchaseCost: '26.50',
      sellingPrice: '33.00',
      qtyReceived: 150,
      qtyAvailable: 150,
      status: 'ACTIVE',
    },
  });

  await prisma.medicineBatch.upsert({
    where: { medicineId_batchNumber: { medicineId: augmentin.id, batchNumber: 'BT260312' } },
    update: {},
    create: {
      medicineId: augmentin.id,
      batchNumber: 'BT260312',
      rackNo: 'R2-S3',
      expiryDate: new Date('2027-08-15T00:00:00Z'),
      purchaseCost: '415.00',
      sellingPrice: '500.00',
      qtyReceived: 40,
      qtyAvailable: 40,
      status: 'ACTIVE',
    },
  });

  await prisma.medicineBatch.upsert({
    where: { medicineId_batchNumber: { medicineId: risek.id, batchNumber: 'BT260110' } },
    update: {},
    create: {
      medicineId: risek.id,
      batchNumber: 'BT260110',
      rackNo: 'R1-S4',
      expiryDate: new Date('2027-02-01T00:00:00Z'),
      purchaseCost: '132.00',
      sellingPrice: '160.00',
      qtyReceived: 60,
      qtyAvailable: 60,
      status: 'ACTIVE',
    },
  });

  console.log('Phase 0 seed completed.');
}

main()
  .catch((e) => {
    console.error('Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

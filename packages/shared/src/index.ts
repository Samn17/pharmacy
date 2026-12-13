import { z } from 'zod';

export const RoleCodeEnum = z.enum([
  'OWNER',
  'ADMIN',
  'PHARMACIST',
  'CASHIER',
  'INVENTORY_STAFF',
]);
export type RoleCode = z.infer<typeof RoleCodeEnum>;

export const PERMISSIONS = {
  DASHBOARD_VIEW: 'dashboard:view',
  POS_ACCESS: 'pos:access',
  SALES_VIEW: 'sales:view',
  SALES_DISCOUNT: 'sales:discount',
  SALES_RETURN: 'sales:return',
  SALES_VOID: 'sales:void',
  MEDICINES_VIEW: 'medicines:view',
  MEDICINES_MANAGE: 'medicines:manage',
  INVENTORY_VIEW: 'inventory:view',
  INVENTORY_RECEIVE: 'inventory:receive',
  INVENTORY_ADJUST: 'inventory:adjust',
  PURCHASES_VIEW: 'purchases:view',
  PURCHASES_MANAGE: 'purchases:manage',
  SUPPLIERS_MANAGE: 'suppliers:manage',
  CUSTOMERS_VIEW: 'customers:view',
  CUSTOMERS_MANAGE: 'customers:manage',
  EXPENSES_VIEW: 'expenses:view',
  EXPENSES_MANAGE: 'expenses:manage',
  REPORTS_VIEW: 'reports:view',
  REPORTS_FINANCIAL: 'reports:financial',
  USERS_MANAGE: 'users:manage',
  SETTINGS_MANAGE: 'settings:manage',
  AUDIT_VIEW: 'audit:view',
} as const;

export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const loginSchema = z.object({
  identifier: z.string().min(2, 'Username or email is required').max(120),
  password: z.string().min(1, 'Password is required'),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z
    .string()
    .min(8, 'New password must be at least 8 characters')
    .max(100),
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const forgotPasswordSchema = z.object({
  identifier: z.string().trim().min(2, 'Username or email is required').max(120),
});
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    token: z.string().min(16, 'Invalid or missing reset token'),
    newPassword: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(100)
      .regex(/[A-Z]/, 'Password must include at least one uppercase letter')
      .regex(/[a-z]/, 'Password must include at least one lowercase letter')
      .regex(/[0-9]/, 'Password must include at least one number'),
    confirmPassword: z.string().min(1, 'Please confirm your new password'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const createUserSchema = z.object({
  username: z
    .string()
    .min(3, 'Username must be at least 3 characters')
    .max(40)
    .regex(/^[a-zA-Z0-9._-]+$/, 'Only letters, numbers, dots, underscores, and hyphens'),
  fullName: z.string().min(2, 'Full name is required').max(100),
  email: z.string().email('Valid email is required'),
  phone: z.string().max(25).optional().or(z.literal('')),
  password: z.string().min(8, 'Password must be at least 8 characters').max(100),
  roleCode: RoleCodeEnum,
});
export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateUserSchema = z.object({
  fullName: z.string().min(2).max(100).optional(),
  email: z.string().email().optional(),
  phone: z.string().max(25).optional().nullable(),
  roleCode: RoleCodeEnum.optional(),
  isActive: z.boolean().optional(),
  newPassword: z.string().min(8).max(100).optional(),
});
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

export const createMedicineSchema = z.object({
  sku: z.string().min(2, 'SKU is required').max(40),
  barcode: z.string().max(60).optional().or(z.literal('')),
  name: z.string().min(2, 'Medicine name is required').max(150),
  genericName: z.string().max(150).optional().or(z.literal('')),
  strength: z.string().max(50).optional().or(z.literal('')),
  dosageForm: z.string().max(50).optional().or(z.literal('')),
  packSize: z.string().max(80).optional().or(z.literal('')),
  unitLabel: z.string().min(1).max(30).default('Strip'),
  lowStockThreshold: z.coerce.number().int().min(0).default(10),
  requiresPrescription: z.boolean().default(false),
  isActive: z.boolean().default(true),
  categoryId: z.string().min(1, 'Category is required'),
  brandId: z.string().optional().or(z.literal('')),
  description: z.string().max(500).optional().or(z.literal('')),
  // Optional initial batch / pricing fields for quick store setup
  initialQuantity: z.coerce.number().int().min(0).optional(),
  purchaseCost: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, 'Valid decimal cost required')
    .optional()
    .or(z.literal('')),
  sellingPrice: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, 'Valid decimal price required')
    .optional()
    .or(z.literal('')),
  expiryDate: z.string().optional().or(z.literal('')),
  batchNumber: z.string().max(60).optional().or(z.literal('')),
  rackNo: z.string().max(40).optional().or(z.literal('')),
});
export type CreateMedicineInput = z.infer<typeof createMedicineSchema>;

export const updateMedicineSchema = createMedicineSchema.partial();
export type UpdateMedicineInput = z.infer<typeof updateMedicineSchema>;

export const receiveBatchSchema = z.object({
  medicineId: z.string().min(1, 'Medicine is required'),
  batchNumber: z.string().min(2, 'Batch number is required').max(60),
  rackNo: z.string().max(40).optional().or(z.literal('')),
  manufactureDate: z.string().optional().or(z.literal('')),
  expiryDate: z.string().min(4, 'Expiry date is required'),
  purchaseCost: z.string().regex(/^\d+(\.\d{1,2})?$/, 'Valid decimal cost required'),
  sellingPrice: z.string().regex(/^\d+(\.\d{1,2})?$/, 'Valid decimal price required'),
  qtyReceived: z.coerce.number().int().min(1, 'Quantity must be at least 1'),
  supplierId: z.string().optional().or(z.literal('')),
  reason: z.string().max(200).optional(),
});
export type ReceiveBatchInput = z.infer<typeof receiveBatchSchema>;

export const stockAdjustmentSchema = z.object({
  batchId: z.string().min(1, 'Batch is required'),
  type: z.enum(['ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'EXPIRED_WRITE_OFF']),
  quantity: z.coerce.number().int().min(1, 'Quantity must be at least 1'),
  reason: z.string().min(3, 'Reason is required for audit trail').max(250),
});
export type StockAdjustmentInput = z.infer<typeof stockAdjustmentSchema>;

export const saleLineSchema = z.object({
  medicineId: z.string().min(1),
  batchId: z.string().optional(),
  quantity: z.coerce.number().int().min(1, 'Quantity must be at least 1'),
  discountPercent: z.coerce.number().min(0).max(100).default(0),
});

export const createSaleSchema = z.object({
  idempotencyKey: z.string().min(8).max(100).optional(),
  customerId: z.string().optional().nullable(),
  paymentMethod: z.enum(['CASH', 'CARD', 'BANK_TRANSFER', 'EASYPAISA', 'JAZZCASH']).default('CASH'),
  billDiscount: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, 'Valid decimal discount required')
    .default('0.00'),
  amountTendered: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, 'Valid decimal amount required'),
  notes: z.string().max(300).optional().or(z.literal('')),
  items: z.array(saleLineSchema).min(1, 'Add at least one medicine to complete sale'),
});
export type CreateSaleInput = z.infer<typeof createSaleSchema>;



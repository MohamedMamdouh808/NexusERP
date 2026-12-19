import { z } from 'zod';

export const AP_PERMISSIONS = {
  read: 'bills.read',
  write: 'bills.write',
  pay: 'bills.pay',
} as const;

export const SUPPLIER_BILL_STATUSES = [
  'DRAFT',
  'POSTED',
  'PARTIALLY_PAID',
  'PAID',
  'VOID',
] as const;

export type SupplierBillStatus = (typeof SUPPLIER_BILL_STATUSES)[number];

export const THREE_WAY_MATCH_STATUSES = ['NOT_APPLICABLE', 'MATCHED', 'VARIANCE'] as const;
export type ThreeWayMatchStatus = (typeof THREE_WAY_MATCH_STATUSES)[number];

export const VENDOR_PAYMENT_METHODS = ['CASH', 'BANK_TRANSFER', 'CARD', 'OTHER'] as const;
export type VendorPaymentMethod = (typeof VENDOR_PAYMENT_METHODS)[number];

export const supplierBillLineInputSchema = z
  .object({
    productId: z.string().uuid('Invalid product id.').nullable().optional(),
    description: z.string().trim().min(1, 'Description is required.').max(240),
    quantity: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,3})?$/, 'Quantity must be a decimal with at most 3 decimal places.')
      .refine((v) => Number(v) > 0, 'Quantity must be greater than zero.'),
    unitCost: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,4})?$/, 'Unit cost must be a decimal with at most 4 decimal places.')
      .refine((v) => Number(v) >= 0, 'Unit cost must not be negative.'),
    taxRateSnapshot: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,4})?$/, 'Tax rate must be a percentage with at most 4 decimal places.')
      .refine((v) => Number(v) >= 0 && Number(v) <= 100, 'Tax rate must be between 0 and 100.')
      .optional()
      .default('0'),
  })
  .strict();

export const createSupplierBillSchema = z
  .object({
    supplierId: z.string().uuid('Invalid supplier id.'),
    purchaseOrderId: z.string().uuid('Invalid purchase order id.').nullable().optional(),
    supplierInvoiceRef: z.string().trim().max(120).optional().default(''),
    billDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Bill date must be YYYY-MM-DD.'),
    dueDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Due date must be YYYY-MM-DD.'),
    notes: z.string().trim().max(1000).optional().default(''),
    lines: z.array(supplierBillLineInputSchema).min(1, 'At least one line is required.').max(100),
  })
  .strict()
  .refine((v) => v.dueDate >= v.billDate, {
    message: 'Due date must not precede bill date.',
    path: ['dueDate'],
  });

export type CreateSupplierBillInput = z.infer<typeof createSupplierBillSchema>;

export const billVersionActionSchema = z
  .object({ version: z.number().int().min(1) })
  .strict();

export type BillVersionActionInput = z.infer<typeof billVersionActionSchema>;

export const listSupplierBillsSchema = z.object({
  search: z.string().trim().max(120).optional(),
  status: z.enum(SUPPLIER_BILL_STATUSES).optional(),
  threeWayStatus: z.enum(THREE_WAY_MATCH_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type ListSupplierBillsInput = z.infer<typeof listSupplierBillsSchema>;

export const createVendorPaymentSchema = z
  .object({
    supplierBillId: z.string().uuid('Invalid supplier bill id.'),
    amount: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,2})?$/, 'Amount must be a decimal with at most 2 decimal places.')
      .refine((v) => Number(v) > 0, 'Amount must be greater than zero.'),
    paymentDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Payment date must be YYYY-MM-DD.'),
    method: z.enum(VENDOR_PAYMENT_METHODS),
    reference: z.string().trim().max(120).optional().default(''),
    notes: z.string().trim().max(500).optional().default(''),
  })
  .strict();

export type CreateVendorPaymentInput = z.infer<typeof createVendorPaymentSchema>;

export const listVendorPaymentsSchema = z.object({
  search: z.string().trim().max(120).optional(),
  supplierBillId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type ListVendorPaymentsInput = z.infer<typeof listVendorPaymentsSchema>;

export interface ThreeWayDiscrepancyDto {
  readonly productId: string | null;
  readonly description: string;
  readonly orderedQty: string;
  readonly receivedQty: string;
  readonly billedQty: string;
  readonly orderedUnitCost: string;
  readonly billedUnitCost: string;
  readonly issue: 'QTY_EXCEEDS_RECEIVED' | 'QTY_EXCEEDS_ORDERED' | 'PRICE_VARIANCE' | 'ITEM_NOT_ON_PO';
}

export interface SupplierBillLineDto {
  readonly id: string;
  readonly productId: string | null;
  readonly description: string;
  readonly quantity: string;
  readonly unitCost: string;
  readonly taxRateSnapshot: string;
  readonly taxAmount: string;
  readonly lineTotal: string;
}

export interface SupplierBillDto {
  readonly id: string;
  readonly number: string;
  readonly supplierId: string;
  readonly supplierName: string;
  readonly purchaseOrderId: string | null;
  readonly purchaseOrderNumber: string | null;
  readonly supplierInvoiceRef: string;
  readonly status: SupplierBillStatus;
  readonly threeWayStatus: ThreeWayMatchStatus;
  readonly billDate: string;
  readonly dueDate: string;
  readonly subtotal: string;
  readonly taxAmount: string;
  readonly total: string;
  readonly paidAmount: string;
  readonly balance: string;
  readonly isOverdue: boolean;
  readonly notes: string;
  readonly version: number;
  readonly createdAt: string;
  readonly lines: readonly SupplierBillLineDto[];
  readonly discrepancies: readonly ThreeWayDiscrepancyDto[];
}

export interface VendorPaymentDto {
  readonly id: string;
  readonly number: string;
  readonly supplierId: string;
  readonly supplierName: string;
  readonly supplierBillId: string;
  readonly billNumber: string;
  readonly amount: string;
  readonly paymentDate: string;
  readonly method: VendorPaymentMethod;
  readonly reference: string;
  readonly notes: string;
  readonly createdAt: string;
}

export interface ApAgingBucketDto {
  readonly current: string;
  readonly days1To30: string;
  readonly days31To60: string;
  readonly days61To90: string;
  readonly days90Plus: string;
  readonly totalPayable: string;
  readonly openBillCount: number;
}

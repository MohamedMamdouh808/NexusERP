/**
 * The permission catalog and the five default role templates.
 *
 * This module is the single version-controlled source of the product's permission
 * vocabulary. The seed (T027) loads it into the database; the AccessControl feature
 * will materialize organization-owned roles from these templates rather than
 * restating them, so the two cannot disagree (research.md R-016).
 *
 * No user or organization exists yet, so nothing here is tenant data: these are the
 * PRODUCT's definitions, not any organization's grants.
 */

/** A permission code must be `resource.action`, both lowercase. */
export const PERMISSION_CODE_PATTERN = /^[a-z]+\.[a-z]+$/;

/** Domain module a permission belongs to. Matches the NestJS module names. */
export const PERMISSION_MODULES = [
  'contacts',
  'products',
  'inventory',
  'purchasing',
  'sales',
  'invoices',
  'payments',
  'reports',
  'audit',
  'users',
  'roles',
  'settings',
  'ai',
] as const;

export type PermissionModule = (typeof PERMISSION_MODULES)[number];

/** One permission in the catalog. */
export interface PermissionDefinition {
  readonly code: string;
  readonly module: PermissionModule;
  readonly description: string;
}

/**
 * Every permission the product defines today.
 *
 * A permission MUST NOT be added here except in the same commit that introduces the
 * endpoint declaring it. A permission no endpoint checks is a dead code that will
 * eventually be granted to a role and will never be enforced.
 */
export const PERMISSION_CATALOG: readonly PermissionDefinition[] = [
  // Contacts
  { code: 'contacts.read', module: 'contacts', description: 'View customers and suppliers' },
  { code: 'contacts.write', module: 'contacts', description: 'Create, edit and archive contacts' },
  { code: 'crm.read', module: 'contacts', description: 'View CRM leads and opportunity pipeline' },
  { code: 'crm.write', module: 'contacts', description: 'Create, move and convert CRM leads' },

  // Products
  { code: 'products.read', module: 'products', description: 'View products, categories and units' },
  {
    code: 'products.write',
    module: 'products',
    description: 'Create, edit and archive products and their categories',
  },
  { code: 'pricelists.read', module: 'products', description: 'View price lists and tier pricing' },
  { code: 'pricelists.manage', module: 'products', description: 'Create and manage price lists and customer tier assignments' },

  // Inventory
  { code: 'inventory.read', module: 'inventory', description: 'View stock balances and movements' },
  { code: 'inventory.write', module: 'inventory', description: 'Manage warehouses' },
  { code: 'inventory.receive', module: 'inventory', description: 'Receive goods against a purchase order' },
  { code: 'inventory.ship', module: 'inventory', description: 'Post a shipment and deduct stock' },
  { code: 'inventory.adjust', module: 'inventory', description: 'Post a stock adjustment with a reason' },
  { code: 'transfers.read', module: 'inventory', description: 'View inter-warehouse stock transfers' },
  { code: 'transfers.write', module: 'inventory', description: 'Create, dispatch and cancel stock transfers' },
  { code: 'transfers.receive', module: 'inventory', description: 'Receive dispatched stock transfers' },

  // Purchasing
  { code: 'purchasing.read', module: 'purchasing', description: 'View purchase orders and receipts' },
  { code: 'purchasing.write', module: 'purchasing', description: 'Create, confirm and cancel purchase orders' },
  { code: 'bills.read', module: 'purchasing', description: 'View supplier bills and AP aging' },
  { code: 'bills.write', module: 'purchasing', description: 'Create, post and void supplier bills' },
  { code: 'bills.pay', module: 'purchasing', description: 'Record vendor payments against supplier bills' },

  // Sales
  { code: 'sales.read', module: 'sales', description: 'View sales orders' },
  { code: 'sales.write', module: 'sales', description: 'Create, confirm and cancel sales orders' },
  { code: 'quotes.read', module: 'sales', description: 'View sales quotations' },
  { code: 'quotes.write', module: 'sales', description: 'Create, edit and update sales quotations' },
  { code: 'quotes.convert', module: 'sales', description: 'Convert accepted quotations to sales orders' },
  { code: 'returns.read', module: 'sales', description: 'View sales returns (RMA)' },
  { code: 'returns.process', module: 'sales', description: 'Create, receive and cancel sales returns' },
  { code: 'pos.read', module: 'sales', description: 'View point-of-sale checkout history' },
  { code: 'pos.sell', module: 'sales', description: 'Complete point-of-sale checkout sales' },

  // Invoicing
  { code: 'invoices.read', module: 'invoices', description: 'View invoices' },
  { code: 'invoices.write', module: 'invoices', description: 'Create and edit draft invoices' },
  { code: 'invoices.issue', module: 'invoices', description: 'Issue an invoice, making it immutable' },
  { code: 'invoices.void', module: 'invoices', description: 'Void an issued invoice with a reason' },
  { code: 'credits.read', module: 'invoices', description: 'View customer credit notes' },
  { code: 'credits.issue', module: 'invoices', description: 'Create and issue credit notes against invoices' },
  { code: 'expenses.read', module: 'invoices', description: 'View operating expenses and profit-and-loss report' },
  { code: 'expenses.write', module: 'invoices', description: 'Create and manage operating expenses and categories' },

  // Payments
  { code: 'payments.read', module: 'payments', description: 'View payments and allocations' },
  { code: 'payments.record', module: 'payments', description: 'Record a payment and allocate it' },
  { code: 'payments.reverse', module: 'payments', description: 'Reverse a payment with a reason' },

  // Reporting and audit
  { code: 'reports.read', module: 'reports', description: 'View operational reports' },
  { code: 'audit.read', module: 'audit', description: 'View the audit log' },

  // Administration
  { code: 'users.manage', module: 'users', description: 'Create users and manage memberships' },
  { code: 'roles.manage', module: 'roles', description: 'Create roles and assign permissions' },
  { code: 'settings.manage', module: 'settings', description: 'Change organization settings and modules' },
  { code: 'taxes.read', module: 'settings', description: 'View configured tax rates' },
  { code: 'taxes.manage', module: 'settings', description: 'Create, edit and manage organization tax rates' },
  { code: 'approvals.read', module: 'settings', description: 'View approval rules and approval requests' },
  { code: 'approvals.manage', module: 'settings', description: 'Configure approval rules and approve or reject requests' },
  { code: 'email.manage', module: 'settings', description: 'View email outbox and dispatch queued emails' },

  // AI Assistant
  { code: 'ai.use', module: 'ai', description: 'Use the AI Helper for live queries and draft actions' },

  // Wave 4: Lots/Serials, Light Manufacturing, Multi-Currency, Portal
  { code: 'lots.read', module: 'inventory', description: 'View batch, lot, serial and expiry tracking' },
  { code: 'lots.write', module: 'inventory', description: 'Create, consume and recall inventory lots' },
  { code: 'manufacturing.read', module: 'inventory', description: 'View bills of material and work orders' },
  { code: 'manufacturing.write', module: 'inventory', description: 'Create BOMs and complete manufacturing work orders' },
  { code: 'currencies.read', module: 'settings', description: 'View exchange rates and currency converter' },
  { code: 'currencies.manage', module: 'settings', description: 'Manage organization exchange rates' },
  { code: 'portal.manage', module: 'contacts', description: 'Generate and revoke customer/supplier self-service portal links' },
] as const;

/** Every permission code, as a set for O(1) lookup. */
export const PERMISSION_CODES: ReadonlySet<string> = new Set(
  PERMISSION_CATALOG.map((permission) => permission.code),
);

/** One default role template. */
export interface RoleTemplateDefinition {
  readonly key: string;
  readonly name: string;
  readonly description: string;
  readonly permissions: readonly string[];
}

/** Permissions every role except the least privileged ones already implies. */
const SALES_PERMISSIONS = [
  'contacts.read',
  'contacts.write',
  'products.read',
  'inventory.read',
  'sales.read',
  'sales.write',
  'quotes.read',
  'quotes.write',
  'quotes.convert',
  'returns.read',
  'pos.read',
  'pos.sell',
  'crm.read',
  'crm.write',
  'pricelists.read',
  'invoices.read',
  'credits.read',
  'taxes.read',
] as const;

/**
 * The five default role templates.
 *
 * `administrator` is defined as "every permission in the catalog" rather than as an
 * enumerated list, so a new permission cannot be added to the catalog and silently
 * fail to reach the administrator. The test in
 * `src/__tests__/permissions.spec.ts` asserts the resolution explicitly.
 */
export const ROLE_TEMPLATES: readonly RoleTemplateDefinition[] = [
  {
    key: 'administrator',
    name: 'Administrator',
    description: 'Full access to every module and every administrative action.',
    permissions: PERMISSION_CATALOG.map((permission) => permission.code),
  },
  {
    key: 'manager',
    name: 'Manager',
    description: 'Every operational action, without user, role or settings administration.',
    permissions: PERMISSION_CATALOG.map((permission) => permission.code)
      .filter(
        (code) =>
          code !== 'users.manage' &&
          code !== 'roles.manage' &&
          code !== 'settings.manage' &&
          code !== 'taxes.manage' &&
          code !== 'approvals.manage' &&
          code !== 'email.manage' &&
          code !== 'pricelists.manage' &&
          code !== 'ai.use',
      ),
  },
  {
    key: 'sales',
    name: 'Sales',
    description: 'Contacts, products, stock visibility, sales orders and invoice visibility.',
    permissions: SALES_PERMISSIONS,
  },
  {
    key: 'inventory',
    name: 'Inventory',
    description: 'Products, stock, goods receipt, shipment and adjustment, with purchasing and sales visibility.',
    permissions: [
      'products.read',
      'inventory.read',
      'inventory.write',
      'inventory.receive',
      'inventory.ship',
      'inventory.adjust',
      'transfers.read',
      'transfers.write',
      'transfers.receive',
      'returns.read',
      'returns.process',
      'lots.read',
      'lots.write',
      'manufacturing.read',
      'manufacturing.write',
      'purchasing.read',
      'sales.read',
    ],
  },
  {
    key: 'purchasing',
    name: 'Purchasing',
    description: 'Contacts, products, stock visibility and purchase orders.',
    permissions: [
      'contacts.read',
      'contacts.write',
      'products.read',
      'inventory.read',
      'purchasing.read',
      'purchasing.write',
      'bills.read',
      'bills.write',
      'taxes.read',
    ],
  },
] as const;

/** The role template keys, for lookup and validation. */
export const ROLE_TEMPLATE_KEYS: readonly string[] = ROLE_TEMPLATES.map((role) => role.key);
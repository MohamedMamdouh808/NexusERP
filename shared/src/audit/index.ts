/**
 * Audit action codes (FR-015).
 *
 * Every audited action emits exactly one code, committed in the same transaction as the
 * business change. Codes are the machine-readable vocabulary of the audit log — clients
 * and filters branch on the code, never on free-form text.
 */
export const AUDIT_ACTIONS = {
  // Authentication
  authLogin: 'auth.login',
  authLoginFailed: 'auth.login_failed',
  authLockout: 'auth.lockout',
  authPasswordChanged: 'auth.password_changed',
  authPasswordChangeFailed: 'auth.password_change_failed',
  authRegister: 'auth.register',

  // Roles and permissions
  rolesCatalogueProvisioned: 'roles.catalogue_provisioned',
  rolesCreated: 'roles.created',
  rolesUpdated: 'roles.updated',
  rolesDeleted: 'roles.deleted',

  // Members
  membersCreated: 'members.created',
  membersRolesChanged: 'members.roles_changed',
  membersDeactivated: 'members.deactivated',
  membersReactivated: 'members.reactivated',
  membersNameChanged: 'members.name_changed',

  // Contacts
  contactsCreated: 'contacts.created',
  contactsUpdated: 'contacts.updated',
  contactsArchived: 'contacts.archived',
  contactsRestored: 'contacts.restored',

  // Products
  productsCreated: 'products.created',
  productsUpdated: 'products.updated',
  productsArchived: 'products.archived',
  productsRestored: 'products.restored',
  productCategoriesCreated: 'product_categories.created',
  unitsOfMeasureCreated: 'units_of_measure.created',

  // Inventory
  warehousesCreated: 'warehouses.created',
  warehousesUpdated: 'warehouses.updated',
  warehousesDeactivated: 'warehouses.deactivated',
  warehousesReactivated: 'warehouses.reactivated',
  stockAdjusted: 'stock.adjusted',
  transfersCreated: 'transfers.created',
  transfersDispatched: 'transfers.dispatched',
  transfersReceived: 'transfers.received',
  transfersCancelled: 'transfers.cancelled',

  // Purchasing
  purchaseOrdersCreated: 'purchase_orders.created',
  purchaseOrdersUpdated: 'purchase_orders.updated',
  purchaseOrdersConfirmed: 'purchase_orders.confirmed',
  purchaseOrdersCancelled: 'purchase_orders.cancelled',
  goodsReceiptsPosted: 'goods_receipts.posted',
  supplierBillsCreated: 'supplier_bills.created',
  supplierBillsPosted: 'supplier_bills.posted',
  supplierBillsVoided: 'supplier_bills.voided',
  vendorPaymentsRecorded: 'vendor_payments.recorded',

  // Sales
  salesOrdersCreated: 'sales_orders.created',
  salesOrdersUpdated: 'sales_orders.updated',
  salesOrdersConfirmed: 'sales_orders.confirmed',
  salesOrdersCancelled: 'sales_orders.cancelled',
  shipmentsPosted: 'shipments.posted',
  quotesCreated: 'quotes.created',
  quotesUpdated: 'quotes.updated',
  quotesStatusChanged: 'quotes.status_changed',
  quotesConverted: 'quotes.converted',
  salesReturnsCreated: 'sales_returns.created',
  salesReturnsReceived: 'sales_returns.received',
  salesReturnsCancelled: 'sales_returns.cancelled',

  // Invoicing and payments
  invoicesCreated: 'invoices.created',
  invoicesUpdated: 'invoices.updated',
  invoicesIssued: 'invoices.issued',
  invoicesVoided: 'invoices.voided',
  creditNotesCreated: 'credit_notes.created',
  creditNotesIssued: 'credit_notes.issued',
  paymentsRecorded: 'payments.recorded',
  paymentsReversed: 'payments.reversed',
  expensesCreated: 'expenses.created',
  expensesDeleted: 'expenses.deleted',

  // Organizations (organization settings feature, P0-F002)
  organizationsUpdated: 'organizations.updated',
  organizationsModuleToggled: 'organizations.module_toggled',
  taxesCreated: 'taxes.created',
  taxesUpdated: 'taxes.updated',
  taxesStatusChanged: 'taxes.status_changed',
  approvalRulesSaved: 'approvals.rule_saved',
  approvalRequested: 'approvals.requested',
  approvalApproved: 'approvals.approved',
  approvalRejected: 'approvals.rejected',
  emailQueued: 'email.queued',
  emailDispatched: 'email.dispatched',
  posSaleCompleted: 'pos.sale_completed',
  crmLeadCreated: 'crm.lead_created',
  crmLeadConverted: 'crm.lead_converted',
  priceListSaved: 'pricelists.saved',
  lotSaved: 'lots.saved',
  workOrderCompleted: 'manufacturing.work_order_completed',
  exchangeRateSaved: 'currencies.rate_saved',
  portalTokenSaved: 'portal.token_saved',
  einvoiceExported: 'einvoicing.exported',
} as const;

/** The type of a single audit action code value. */
export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

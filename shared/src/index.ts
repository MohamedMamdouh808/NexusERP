/**
 * @nexuserp/shared - the contract boundary between the service and the web interface.
 *
 * This package deliberately contains NO database access, NO framework imports, and NO
 * domain logic. It exists so that one definition of the error envelope, the permission
 * vocabulary and the validation schemas is read by both sides rather than restated.
 *
 * Keeping it contract-only is what protects Constitution Principle VI: a shared package
 * carrying domain logic would become an invisible path around module boundaries, and one
 * exposing the database client would couple every module to it (research.md R-001).
 */

export * from './errors/index.js';
export * from './schemas/index.js';
export * from './permissions/index.js';
export * from './audit/index.js';
export * from './contacts/index.js';
export * from './products/index.js';
export * from './sales/index.js';
export * from './invoicing/index.js';
export * from './modules/index.js';
export * from './currencies/index.js';
export * from './codes/index.js';
export * from './ai/index.js';
export * from './taxes/index.js';
export * from './quotes/index.js';
export * from './transfers/index.js';
export * from './returns/index.js';
export * from './ap/index.js';
export * from './expenses/index.js';
export * from './approvals/index.js';
export * from './email/index.js';
export * from './pos/index.js';
export * from './crm/index.js';
export * from './pricelists/index.js';
export * from './lots/index.js';
export * from './manufacturing/index.js';
export * from './portal/index.js';
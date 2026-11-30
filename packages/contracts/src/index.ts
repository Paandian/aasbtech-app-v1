/**
 * The single definition of every enum, permission, action code and DTO shared by the API and the web client.
 *
 * A route validates its body/query with these schemas; the client imports the same types. Nothing may re-declare a
 * literal that lives here — that rule is the reason this package exists (srs/to-be/01 "Repository layout").
 */
export * from './admin.js';
export * from './account.js';
export * from './admin-audit.js';
export * from './admin-bulletin.js';
export * from './admin-integration.js';
export * from './admin-master.js';
export * from './admin-system.js';
export * from './auth.js';
export * from './casefile.js';
export * from './claims.js';
export * from './common.js';
export * from './dashboard.js';
export * from './documents.js';
export * from './errors.js';
export * from './notifications.js';
export * from './permissions.js';
export * from './reference.js';
export * from './reports.js';
export * from './tenant.js';
export * from './workflow.js';

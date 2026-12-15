/**
 * Public surface of the shared contracts. Every module imports ONLY from `@/shared/contracts`.
 * Definitions here are the single source of truth (SHARED_CONTRACTS.md); no module may redefine them.
 */
export * from './ids';
export * from './primitives';
export * from './auth';
export * from './errors';
export * from './identity';
export * from './classroom';
export * from './learning';
export * from './files';
export * from './communication';
export * from './schedule';
export * from './audit';
export * from './events';
export * from './ports';
export * from './feed';
export * from './notepad';
export * from './personal-drive';
export * from './attachments';

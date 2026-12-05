import { type Store } from './core.js';
export interface SqlClient {
    query(sql: string, values?: unknown[]): Promise<{
        rows: Record<string, unknown>[];
        rowCount: number | null;
    }>;
    release(error?: Error | boolean): void;
}
export interface SqlPool {
    connect(): Promise<SqlClient>;
}
export interface DatabaseOptions {
    pool: SqlPool;
    schema: string;
    runtimeRole: string;
    /** Separate 32-byte server-side keys, never source-controlled. */
    encryptionKey: Uint8Array;
    encryptionKeyId: string;
    previousEncryptionKeys?: Readonly<Record<string, Uint8Array>>;
    identityKey: Uint8Array;
}
export declare function runMailerMigrations(pool: SqlPool, schema: string, runtimeRole: string, initialKeyId: string): Promise<void>;
/** Operator-only activation using the separate migration credential; never expose via application HTTP. */
export declare function activateMailerEncryptionKey(pool: SqlPool, schema: string, expectedId: string, nextId: string): Promise<void>;
export declare function createPostgresStore(o: DatabaseOptions, now: () => number): Promise<Store>;

import { type Dispatch, type Result } from './core.js';
export interface SmtpOptions {
    route: string;
    host: string;
    port: number;
    mode: 'synthetic-desktop' | 'authenticated-tls';
    implicitTls?: boolean;
    auth?: {
        user: string;
        pass: string;
    };
    /** Resolve immutable, approved text only. Never dereference arbitrary URLs or paths. */
    resolveText(dispatch: Readonly<Dispatch>): Promise<string>;
    /** Explicit opt-in to inspect the local synthetic mailbox (never production). */
    inspectMailpit?: boolean;
}
export declare function messageIdentity(tenant: string, id: string, attempt: number): string;
export declare function createSmtpTransport(o: SmtpOptions, now: () => number): {
    readiness(): Promise<{
        state: "transport-reachable";
    } | {
        state: "unavailable";
    }>;
    submit(selected: string, d: Readonly<Dispatch>): Promise<Result>;
    reconcile(d: Readonly<Dispatch>): Promise<Result>;
};

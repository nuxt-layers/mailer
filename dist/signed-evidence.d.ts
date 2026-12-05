import { type VerifiedProviderEvidence } from './core.js';
export interface EvidenceKey {
    keyId: string;
    tenantId: string;
    route: string;
    secret: Uint8Array;
}
export interface SignedEvidenceInput {
    keyId: string;
    timestamp: string;
    signature: string;
    body: Uint8Array;
}
/** Authenticated bridge protocol, not a claim of compatibility with a specific external provider webhook. */
export declare function createSignedEvidenceVerifier(options: {
    keys: readonly EvidenceKey[];
    now: () => number;
    maxSkewMs?: number;
}): (raw: unknown) => Promise<VerifiedProviderEvidence | undefined>;

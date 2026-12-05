export type State = 'queued' | 'attempting' | 'provider-accepted' | 'provider-rejected' | 'retryable' | 'outcome-unknown' | 'expired' | 'cancelled' | 'retry-exhausted' | 'policy-blocked';
export interface Caller {
    tenantId: string;
    subjectId: string | null;
    assurance: unknown;
}
export interface Instruction {
    sender: string;
    recipient: string;
    subject: string;
    payloadRef: string;
    purpose: string;
    source: string;
    idempotencyKey: string;
    expiresAt: number;
}
export type DeliveryMode = 'durable' | 'direct';
export interface Dispatch {
    deliveryMode: DeliveryMode;
    approvedUntil: number;
    retentionUntil: number;
    risk: Risk;
    limits: Limits;
    id: string;
    tenant: string;
    instruction: Instruction;
    revision: number;
    state: State;
    attempts: number;
    nextAt: number;
    route?: string;
    providerRef?: string;
    policyVersion?: string;
}
export type EvidenceKind = 'provider-accepted' | 'provider-rejected' | 'reported-delivered' | 'bounced' | 'complained';
export interface VerifiedProviderEvidence {
    tenantId: string;
    dispatchId: string;
    route: string;
    attempt: number;
    providerEventId: string;
    kind: EvidenceKind;
    sourceAt?: number;
}
export interface ProviderEvidence {
    id: string;
    dispatchId: string;
    route: string;
    attempt: number;
    kind: EvidenceKind;
    revision: number;
    sourceAt?: number;
    observedAt: number;
    verification: 'verified-by-host-port';
}
export interface Event {
    id: string;
    tenant: string;
    dispatchId: string;
    revision: number;
    stream: 'dispatch' | 'provider-evidence';
    state: State;
    at: number;
    attempt: number;
    route?: string;
    policyVersion?: string;
    evidence?: ProviderEvidence;
    schemaVersion: 1;
}
export type Result = {
    kind: 'accepted';
    reference: string;
} | {
    kind: 'rejected' | 'retryable' | 'unknown' | 'blocked';
};
export type ControlKind = 'route' | 'recipient';
export interface ControlState {
    revision: number;
    blocked: boolean;
}
export interface ControlAssertion {
    tenantId: string;
    subjectId: string;
    action: string;
    resource: string;
    reason: string;
    expectedRevision: number;
    at: number;
}
export interface Store {
    insert(record: Dispatch, event: Event): Promise<Dispatch>;
    get(tenant: string, id: string): Promise<Dispatch | undefined>;
    transition(previous: Dispatch, next: Dispatch, event: Event): Promise<boolean>;
    list(tenant: string, limit: number, failures: boolean): Promise<Dispatch[]>;
    history(tenant: string, id: string): Promise<Event[]>;
    due(tenant: string, now: number, limit: number): Promise<Dispatch[]>;
    getControl(tenant: string, kind: ControlKind, target: string): Promise<ControlState>;
    changeControl(tenant: string, kind: ControlKind, target: string, expectedRevision: number, blocked: boolean, assertion: ControlAssertion): Promise<ControlState>;
    pendingEvents(tenant: string, limit: number): Promise<Event[]>;
    acknowledgeEvent(tenant: string, id: string): Promise<void>;
    recordEvidence(evidence: VerifiedProviderEvidence, observedAt: number): Promise<ProviderEvidence>;
    getEvidence(tenant: string, dispatchId: string): Promise<ProviderEvidence[]>;
    getHold(tenant: string, id: string): Promise<HoldStatus>;
    changeHold(tenant: string, id: string, expected: number, held: boolean, assertion: ControlAssertion): Promise<HoldStatus>;
    retentionDue(tenant: string, now: number, limit: number): Promise<Dispatch[]>;
    erase(tenant: string, id: string, expected: number, now: number, early: boolean, assertion: ControlAssertion, validUntil: number): Promise<RetentionResult>;
    rotateKeys(tenant: string, limit: number): Promise<{
        rotated: number;
        remaining: boolean;
    }>;
    circuit(tenant: string, route: string): Promise<CircuitStatus>;
    pruneQuota(tenant: string, now: number): Promise<number>;
    getErasure(tenant: string, id: string): Promise<{
        erasedAt: number;
    } | undefined>;
    evidenceOutcome(tenant: string, id: string, attempt: number): Promise<Result>;
}
export type Risk = 'routine' | 'high' | 'critical';
export interface Limits {
    admissionsPerMinute: number;
    attemptsPerMinute: number;
    maxParallel: number;
    failureThreshold: number;
    cooldownMs: number;
}
export interface Policy {
    route: string;
    version: string;
    maxAttempts: number;
    backoffMs: number;
    risk: Risk;
    approvedUntil: number;
    retentionMs: number;
    limits: Limits;
    allowDirect?: boolean;
}
export interface RetentionDecision {
    allowed: boolean;
    hold: boolean;
    version: string;
    validUntil: number;
}
export interface RetentionResult {
    state: 'erased' | 'held' | 'pending' | 'not-due' | 'blocked';
    id: string;
}
export interface CircuitStatus {
    failures: number;
    openUntil: number;
}
export interface HoldStatus {
    revision: number;
    held: boolean;
}
export interface Ports<E> {
    resolveCaller(context: E): Promise<Caller | undefined>;
    decide(caller: Caller, action: string, resource: string): Promise<{
        allowed: boolean;
        reason: string;
    }>;
    eligibility(caller: Caller, instruction: Instruction): Promise<Policy | undefined>;
    store: Store;
    now(): number;
    id(): string;
    submit(route: string, dispatch: Readonly<Dispatch>): Promise<Result>;
    reconcile(dispatch: Readonly<Dispatch>): Promise<Result>;
    confirmQuiescent?(dispatch: Readonly<Dispatch>): Promise<boolean>;
    publish?(event: Readonly<Event>): Promise<boolean>;
    captureControl?(assertion: Readonly<ControlAssertion>): Promise<boolean>;
    verifyProviderEvidence?(input: unknown): Promise<VerifiedProviderEvidence | undefined>;
    retentionDecision?(caller: Caller, dispatch: Readonly<Dispatch>, early: boolean): Promise<RetentionDecision | undefined>;
}
export declare class MailerError extends Error {
    readonly code: string;
    constructor(code: string);
}
export declare function createMailerCore<E>(ports: Ports<E>): {
    getErasureStatus(ctx: E, id: string): Promise<{
        id: string;
        state: "erased";
        erasedAt: number;
    }>;
    getRetentionStatus(ctx: E, id: string): Promise<{
        id: string;
        revision: number;
        retentionUntil: number;
        hold: HoldStatus;
    }>;
    getLegalHold(ctx: E, id: string): Promise<HoldStatus>;
    setLegalHold(ctx: E, id: string, revision: number, held: boolean, reason: string): Promise<HoldStatus>;
    listRetentionDue(ctx: E, limit?: number): Promise<{
        id: string;
        revision: number;
        state: State;
        attempts: number;
        nextAt: number;
        deliveryMode: DeliveryMode;
    }[]>;
    expireRetention(ctx: E, id: string, revision: number, reason: string): Promise<RetentionResult>;
    eraseDispatch(ctx: E, id: string, revision: number, reason: string): Promise<RetentionResult>;
    rotateEncryptionKeys(ctx: E, limit?: number, reason?: string): Promise<{
        rotated: number;
        remaining: boolean;
    }>;
    pruneQuota(ctx: E): Promise<number>;
    getCircuitStatus(ctx: E, route: string): Promise<CircuitStatus>;
    getRouteControl(ctx: E, route: string): Promise<ControlState>;
    pauseTransportRoute(ctx: E, route: string, revision: number, reason: string): Promise<ControlState>;
    resumeTransportRoute(ctx: E, route: string, revision: number, reason: string): Promise<ControlState>;
    getSuppressionControl(ctx: E, recipient: string): Promise<ControlState>;
    applySuppression(ctx: E, recipient: string, revision: number, reason: string): Promise<ControlState>;
    listDue(ctx: E, limit?: number): Promise<{
        id: string;
        revision: number;
        state: State;
        attempts: number;
        nextAt: number;
        deliveryMode: DeliveryMode;
    }[]>;
    submitMail(ctx: E, input: Instruction): Promise<{
        id: string;
        revision: number;
        state: State;
        attempts: number;
        nextAt: number;
        deliveryMode: DeliveryMode;
    }>;
    sendDirect(ctx: E, input: Instruction): Promise<{
        id: string;
        revision: number;
        state: State;
        attempts: number;
        nextAt: number;
        deliveryMode: DeliveryMode;
    }>;
    getDispatch(ctx: E, id: string): Promise<{
        id: string;
        revision: number;
        state: State;
        attempts: number;
        nextAt: number;
        deliveryMode: DeliveryMode;
    }>;
    listDispatches(ctx: E, limit?: number): Promise<{
        id: string;
        revision: number;
        state: State;
        attempts: number;
        nextAt: number;
        deliveryMode: DeliveryMode;
    }[]>;
    listFailures(ctx: E, limit?: number): Promise<{
        id: string;
        revision: number;
        state: State;
        attempts: number;
        nextAt: number;
        deliveryMode: DeliveryMode;
    }[]>;
    getProviderEvidence(ctx: E, id: string): Promise<ProviderEvidence[]>;
    recordProviderEvidence(input: unknown): Promise<{
        id: string;
        revision: number;
    }>;
    getAttemptHistory(ctx: E, id: string): Promise<Event[]>;
    recoverInterruptedAttempt(ctx: E, id: string, revision: number, reason: string): Promise<{
        id: string;
        revision: number;
        state: State;
        attempts: number;
        nextAt: number;
        deliveryMode: DeliveryMode;
    }>;
    relay(ctx: E, limit?: number): Promise<number>;
    cancelPendingDispatch(ctx: E, id: string, revision: number): Promise<{
        id: string;
        revision: number;
        state: State;
        attempts: number;
        nextAt: number;
        deliveryMode: DeliveryMode;
    }>;
    dispatchPending(ctx: E, id: string, revision: number): Promise<{
        id: string;
        revision: number;
        state: State;
        attempts: number;
        nextAt: number;
        deliveryMode: DeliveryMode;
    }>;
    reconcileAttempt(ctx: E, id: string, revision: number, reason: string): Promise<{
        id: string;
        revision: number;
        state: State;
        attempts: number;
        nextAt: number;
        deliveryMode: DeliveryMode;
    }>;
};

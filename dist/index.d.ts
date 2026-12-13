import { type Ports } from './core.js';
export { MailerError, type State, type Caller, type Instruction, type Dispatch, type Event, type Result, type Store, type Policy, type Ports, type ControlKind, type ControlState, type ControlAssertion, type EvidenceKind, type VerifiedProviderEvidence, type ProviderEvidence, type Risk, type Limits, type RetentionDecision, type RetentionResult, type CircuitStatus, type HoldStatus, type DeliveryMode } from './core.js';
export { composeMailer, type Composition } from './compose.js';
export { runMailerMigrations, activateMailerEncryptionKey, type SqlPool, type DatabaseOptions } from './postgres.js';
export { type SmtpOptions } from './smtp.js';
/** Explicit isolated fixture composition only. */
export declare function createMailer<E>(ports: Ports<E> & {
    fixtureMode: true;
}): {
    getErasureStatus(ctx: E, id: string): Promise<{
        id: string;
        state: "erased";
        erasedAt: number;
    }>;
    getRetentionStatus(ctx: E, id: string): Promise<{
        id: string;
        revision: number;
        retentionUntil: number;
        hold: import("./core.js").HoldStatus;
    }>;
    getLegalHold(ctx: E, id: string): Promise<import("./core.js").HoldStatus>;
    setLegalHold(ctx: E, id: string, revision: number, held: boolean, reason: string): Promise<import("./core.js").HoldStatus>;
    listRetentionDue(ctx: E, limit?: number): Promise<{
        id: string;
        revision: number;
        state: import("./core.js").State;
        attempts: number;
        nextAt: number;
        deliveryMode: import("./core.js").DeliveryMode;
    }[]>;
    expireRetention(ctx: E, id: string, revision: number, reason: string): Promise<import("./core.js").RetentionResult>;
    eraseDispatch(ctx: E, id: string, revision: number, reason: string): Promise<import("./core.js").RetentionResult>;
    rotateEncryptionKeys(ctx: E, limit?: number, reason?: string): Promise<{
        rotated: number;
        remaining: boolean;
    }>;
    pruneQuota(ctx: E): Promise<number>;
    getCircuitStatus(ctx: E, route: string): Promise<import("./core.js").CircuitStatus>;
    getRouteControl(ctx: E, route: string): Promise<import("./core.js").ControlState>;
    pauseTransportRoute(ctx: E, route: string, revision: number, reason: string): Promise<import("./core.js").ControlState>;
    resumeTransportRoute(ctx: E, route: string, revision: number, reason: string): Promise<import("./core.js").ControlState>;
    getSuppressionControl(ctx: E, recipient: string): Promise<import("./core.js").ControlState>;
    applySuppression(ctx: E, recipient: string, revision: number, reason: string): Promise<import("./core.js").ControlState>;
    listDue(ctx: E, limit?: number): Promise<{
        id: string;
        revision: number;
        state: import("./core.js").State;
        attempts: number;
        nextAt: number;
        deliveryMode: import("./core.js").DeliveryMode;
    }[]>;
    submitMail(ctx: E, input: import("./core.js").Instruction): Promise<{
        id: string;
        revision: number;
        state: import("./core.js").State;
        attempts: number;
        nextAt: number;
        deliveryMode: import("./core.js").DeliveryMode;
    }>;
    sendDirect(ctx: E, input: import("./core.js").Instruction): Promise<{
        id: string;
        revision: number;
        state: import("./core.js").State;
        attempts: number;
        nextAt: number;
        deliveryMode: import("./core.js").DeliveryMode;
    }>;
    getDispatch(ctx: E, id: string): Promise<{
        id: string;
        revision: number;
        state: import("./core.js").State;
        attempts: number;
        nextAt: number;
        deliveryMode: import("./core.js").DeliveryMode;
    }>;
    listDispatches(ctx: E, limit?: number): Promise<{
        id: string;
        revision: number;
        state: import("./core.js").State;
        attempts: number;
        nextAt: number;
        deliveryMode: import("./core.js").DeliveryMode;
    }[]>;
    listFailures(ctx: E, limit?: number): Promise<{
        id: string;
        revision: number;
        state: import("./core.js").State;
        attempts: number;
        nextAt: number;
        deliveryMode: import("./core.js").DeliveryMode;
    }[]>;
    getProviderEvidence(ctx: E, id: string): Promise<import("./core.js").ProviderEvidence[]>;
    recordProviderEvidence(input: unknown): Promise<{
        id: string;
        revision: number;
    }>;
    getAttemptHistory(ctx: E, id: string): Promise<import("./core.js").Event[]>;
    recoverInterruptedAttempt(ctx: E, id: string, revision: number, reason: string): Promise<{
        id: string;
        revision: number;
        state: import("./core.js").State;
        attempts: number;
        nextAt: number;
        deliveryMode: import("./core.js").DeliveryMode;
    }>;
    relay(ctx: E, limit?: number): Promise<number>;
    cancelPendingDispatch(ctx: E, id: string, revision: number): Promise<{
        id: string;
        revision: number;
        state: import("./core.js").State;
        attempts: number;
        nextAt: number;
        deliveryMode: import("./core.js").DeliveryMode;
    }>;
    dispatchPending(ctx: E, id: string, revision: number): Promise<{
        id: string;
        revision: number;
        state: import("./core.js").State;
        attempts: number;
        nextAt: number;
        deliveryMode: import("./core.js").DeliveryMode;
    }>;
    reconcileAttempt(ctx: E, id: string, revision: number, reason: string): Promise<{
        id: string;
        revision: number;
        state: import("./core.js").State;
        attempts: number;
        nextAt: number;
        deliveryMode: import("./core.js").DeliveryMode;
    }>;
};
export { createSignedEvidenceVerifier, type EvidenceKey, type SignedEvidenceInput } from './signed-evidence.js';
export { createIamMailerPorts, createConfigurationEligibility, type IamPrincipal, type IamResource } from './governance.js';

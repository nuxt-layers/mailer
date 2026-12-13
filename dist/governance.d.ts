import { type Caller, type Instruction, type Policy, type Ports } from './core.js';
/** Structural subset of Authentication's published AuthenticatedPrincipal. */
export interface IamPrincipal {
    principalId: string;
    kind: 'person' | 'service';
    standing: string;
    assurance: {
        level: 'aal1' | 'aal2';
        phishingResistant: boolean;
    };
}
export interface IamResource {
    type: string;
    id: string;
    owningGroupId: string;
    creatorPrincipalId?: string | null;
    attributes?: Readonly<Record<string, string | number | boolean | null>>;
}
/**
 * Bridge to the actual Authentication getAuthenticatedPrincipal and Authorisation authorise contracts.
 * Tenant and resource mapping are authoritative application/domain decisions, not invented by Mailer.
 */
export declare function createIamMailerPorts<E, P extends IamPrincipal, R extends IamResource>(o: {
    getAuthenticatedPrincipal(event: E): Promise<P | null>;
    tenantFor(event: E, principal: P): Promise<string | undefined>;
    resourceFor(caller: Readonly<Caller>, action: string, id: string): Promise<R | undefined>;
    authorise(input: {
        subject: P;
        permission: string;
        resource: R;
        requestTenantId: string;
    }): Promise<{
        allowed: boolean;
    }>;
}): Pick<Ports<E>, 'resolveCaller' | 'decide'>;
/**
 * Configuration's published privileged server read, after an authoritative caller decision.
 * The host declares the mailer policy key and projects actual values/provenance; no default approval.
 */
export declare function createConfigurationEligibility<T>(o: {
    getConfiguration(input: {
        tenantId: string;
        keys: string[];
        visibility: 'server';
    }): Promise<T>;
    keys: readonly string[];
    approveRead(c: Caller, i: Instruction): Promise<boolean>;
    project(answer: T, c: Caller, i: Instruction): Promise<Policy | undefined>;
    approvePurpose(c: Caller, i: Instruction, p: Policy): Promise<boolean>;
}): Ports<unknown>['eligibility'];

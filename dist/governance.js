import { MailerError } from './core.js';
/**
 * Bridge to the actual Authentication getAuthenticatedPrincipal and Authorisation authorise contracts.
 * Tenant and resource mapping are authoritative application/domain decisions, not invented by Mailer.
 */
export function createIamMailerPorts(o) {
    const principals = new WeakMap();
    return {
        async resolveCaller(event) {
            try {
                const p = await o.getAuthenticatedPrincipal(event);
                if (!p || p.standing !== 'allowed' || !p.principalId || !['aal1', 'aal2'].includes(p.assurance?.level))
                    return;
                const tenantId = await o.tenantFor(event, p);
                if (!tenantId)
                    return;
                const c = { tenantId, subjectId: p.principalId, assurance: p.assurance };
                principals.set(c, p);
                return c;
            }
            catch {
                return;
            }
        },
        async decide(c, action, id) {
            const denied = { allowed: false, reason: 'MAIL_DENIED' };
            try {
                const p = principals.get(c);
                if (!p || !/^mailer\.[a-z-]+$/.test(action) || !id)
                    return denied;
                const resource = await o.resourceFor(c, action, id);
                if (!resource?.owningGroupId || !resource.id || resource.type !== 'mailer')
                    return denied;
                const result = await o.authorise({ subject: p, permission: 'mailer:' + action.slice(7), resource, requestTenantId: c.tenantId });
                return result?.allowed === true ? { allowed: true, reason: 'MAIL_ALLOWED' } : denied;
            }
            catch {
                return denied;
            }
        }
    };
}
/**
 * Configuration's published privileged server read, after an authoritative caller decision.
 * The host declares the mailer policy key and projects actual values/provenance; no default approval.
 */
export function createConfigurationEligibility(o) {
    const keys = [...o.keys];
    if (!keys.length || keys.length > 32 || keys.some(k => !/^mailer\.[a-zA-Z0-9_.-]{1,100}$/.test(k)))
        throw new MailerError('MAIL_POLICY_CONFIG');
    return async (c, i) => {
        try {
            if (await o.approveRead(c, i) !== true)
                return;
            const answer = await o.getConfiguration({ tenantId: c.tenantId, keys: [...keys], visibility: 'server' });
            const p = await o.project(answer, c, i);
            // Includes applicable purpose, preferences, sender, content, Privacy/Legal restrictions and Audit policy.
            if (!p || await o.approvePurpose(c, i, p) !== true)
                return;
            return p;
        }
        catch {
            return;
        }
    };
}

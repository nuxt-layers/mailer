import { createMailerCore, MailerError } from './core.js';
export { MailerError } from './core.js';
export { composeMailer } from './compose.js';
export { runMailerMigrations, activateMailerEncryptionKey } from './postgres.js';
/** Explicit isolated fixture composition only. */
export function createMailer(ports) {
    if (ports.fixtureMode !== true || process.env.NODE_ENV !== 'test')
        throw new MailerError('MAIL_FIXTURE_FORBIDDEN');
    return createMailerCore(ports);
}
export { createSignedEvidenceVerifier } from './signed-evidence.js';
export { createIamMailerPorts, createConfigurationEligibility } from './governance.js';

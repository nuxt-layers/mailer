import { createMailerCore, MailerError, type Ports } from './core.js'
export { MailerError, type State, type Caller, type Instruction, type Dispatch, type Event, type Result, type Store, type Policy, type Ports, type ControlKind, type ControlState, type ControlAssertion, type EvidenceKind, type VerifiedProviderEvidence, type ProviderEvidence, type Risk, type Limits, type RetentionDecision, type RetentionResult, type CircuitStatus, type HoldStatus, type DeliveryMode } from './core.js'
export { composeMailer, type Composition } from './compose.js'
export { runMailerMigrations, activateMailerEncryptionKey, type SqlPool, type DatabaseOptions } from './postgres.js'
export { type SmtpOptions } from './smtp.js'
/** Explicit isolated fixture composition only. */
export function createMailer<E>(ports: Ports<E> & { fixtureMode: true }) {
  if (ports.fixtureMode !== true || process.env.NODE_ENV !== 'test') throw new MailerError('MAIL_FIXTURE_FORBIDDEN')
  return createMailerCore(ports)
}
export { createSignedEvidenceVerifier, type EvidenceKey, type SignedEvidenceInput } from './signed-evidence.js'
export { createIamMailerPorts, createConfigurationEligibility, type IamPrincipal, type IamResource } from './governance.js'

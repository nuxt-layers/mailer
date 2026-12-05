import { randomUUID } from 'node:crypto'
import { createMailerCore, MailerError, type Ports } from './core.js'
import { createPostgresStore, type DatabaseOptions } from './postgres.js'
import { createSmtpTransport, type SmtpOptions } from './smtp.js'

export type Composition<E> = Omit<Ports<E>, 'store' | 'id' | 'submit' | 'reconcile'> & {
  mode: 'synthetic-development'
  database: DatabaseOptions
  transport: SmtpOptions | Pick<Ports<E>, 'submit' | 'reconcile'> & {
    synthetic: true
    readiness(): Promise<{ state: 'transport-reachable' | 'unavailable' }>
  }
}
export async function composeMailer<E>(options: Composition<E>) {
  if (options.mode !== 'synthetic-development' || process.env.NODE_ENV === 'production' ||
      ('mode' in options.transport ? options.transport.mode !== 'synthetic-desktop' : options.transport.synthetic !== true)) {
    throw new MailerError('MAIL_SYNTHETIC_ONLY')
  }
  const store = await createPostgresStore(options.database,options.now)
  const transport = 'mode' in options.transport ? createSmtpTransport(options.transport,options.now) : options.transport
  const service = createMailerCore({ ...options, store, id: randomUUID,
    submit: (route, dispatch) => transport.submit(route, dispatch),
    reconcile: dispatch => transport.reconcile(dispatch) })
  return { ...service,
    async getTransportReadiness(ctx: E) {
      try {
      const caller = await options.resolveCaller(ctx)
      if (!caller?.tenantId || !caller.subjectId || caller.assurance == null ||
          (await options.decide(caller, 'mailer.readiness', 'tenant'))?.allowed !== true) {
        return { state: 'unavailable' as const }
      }
      return await transport.readiness()
      } catch { return { state: 'unavailable' as const } }
    }
  }
}

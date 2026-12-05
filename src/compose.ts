import { randomUUID } from 'node:crypto'
import { createMailer, type Ports } from './index.js'
import { createPostgresStore, type DatabaseOptions } from './postgres.js'
import { createSmtpTransport, type SmtpOptions } from './smtp.js'

export type Composition<E> = Omit<Ports<E>, 'store' | 'id' | 'submit' | 'reconcile'> & {
  database: DatabaseOptions
  transport: SmtpOptions | Pick<Ports<E>, 'submit' | 'reconcile'> & {
    readiness(): Promise<{ state: 'transport-reachable' | 'unavailable' }>
  }
}
export async function composeMailer<E>(options: Composition<E>) {
  const store = await createPostgresStore(options.database)
  const transport = 'mode' in options.transport ? createSmtpTransport(options.transport) : options.transport
  const service = createMailer({ ...options, store, id: randomUUID,
    submit: (route, dispatch) => transport.submit(route, dispatch),
    reconcile: dispatch => transport.reconcile(dispatch) })
  return { ...service,
    async getTransportReadiness(ctx: E) {
      const caller = await options.resolveCaller(ctx)
      if (!caller?.tenantId || !caller.subjectId || caller.assurance == null ||
          (await options.decide(caller, 'mailer.readiness', 'tenant'))?.allowed !== true) {
        return { state: 'unavailable' as const }
      }
      try { return await transport.readiness() } catch { return { state: 'unavailable' as const } }
    }
  }
}

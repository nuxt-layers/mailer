# Machine-assisted development instructions

Retrieve and apply the current accepted architecture instructions, development protocol and applicable accepted decisions and standards (entries *Architecture instructions*, *Development protocol* and the decision rows in [RESOURCES.md](RESOURCES.md)). Use the approved conceptual design and this repository's [CONTRACT.md](CONTRACT.md) to establish ownership, scope and interfaces. Consume other artefacts only through their published public contracts.

Work within the authorised scope; preserve unrelated work and report evidence, limitations and material decisions in the owning pull request. Do not execute tests or builds, merge protected branches, or change accepted architecture without explicit authorisation. Do not invent missing contracts or claim unverified functionality. Keep repository-specific instructions limited to genuine local requirements.

## Repository-specific requirements

### Purpose and boundaries

`@nuxt-layers/mailer` is the platform's outbound email transport service: it admits authorised correspondence, submits it through an approved route and records the outcome. It is a framework-independent, server-only TypeScript service with an optional Nuxt entry and presentation.

- **Owns:** dispatch admission, envelope validation, routing, technical suppression, dispatch and attempt state, provider evidence, retry, reconciliation, expiry, transport controls and its committed events.
- **Never owns:** whether, why or through which channel a notice is sent; business records, content, templates or rendering; identities, permissions or memberships; settings values, secrets custody, legal or privacy decisions; provider accounts, DNS or infrastructure.
- **Never adds:** inbound mail, mailboxes, a compose screen, campaigns, address books or open and click tracking.

### Governing sources

The conceptual design (entry *Mailer design* in [RESOURCES.md](RESOURCES.md)) governs intended behaviour. [CONTRACT.md](CONTRACT.md) governs the public interface. The code is rebuilt from these two. The existing source, tests and built output are the version 1 candidate: evidence of what exists, not of what is intended. Where the two governing sources disagree, or a consumed contract cannot satisfy them, stop the affected work and record it in the pull request.

### Contract obligations

- A change to public behaviour, or to what is implemented, updates `CONTRACT.md`, including its status table, in the same pull request. Keep `capability.json` and `infrastructure-requirements.json` in step.
- Keep the version 1 surface (`CONTRACT.md` §8) working, and upgrade schema 2 data without loss or sending.
- Maintain the test specification the engineering standard requires under `docs/`, derived from the design and `CONTRACT.md`, and write contract and acceptance tests first wherever practicable.

### Safety rules

- Never send real mail, use real personal data or live credentials, change DNS or purchase credit without explicit authorisation. Synthetic mode must stay incapable of external relay.
- Never resend after a possible submission. Fail closed on missing authority, policy, time or storage. No in-memory or permissive fallback outside test substitutes.
- No addresses, subjects, content, keys or provider text in logs, events, errors, metrics or fixtures.
- Never edit a released migration.

### Development conventions

- Versions come from [toolchain.json](toolchain.json), which follows the Development Tools catalogue; do not hand-pick others.
- Compiled output in `dist/` and `pnpm-lock.yaml` are committed. Do not add install scripts.
- The core imports neither Nuxt nor Vue. Presentation uses only public service and HTTP operations and Theme Manager's semantic vocabulary.
- Record what is actually stored in [STORAGE-REGISTER.md](STORAGE-REGISTER.md) and major changes in [CHANGELOG.md](CHANGELOG.md).

### Verification

Prepare, but do not run without authorisation, the checks that CI and the owner execute:

| Check | Command |
|---|---|
| Types | `pnpm typecheck` |
| Build, then confirm `dist/` is committed and unchanged | `pnpm build` |
| Tests | `pnpm test` |
| Toolchain declarations | `development-tools toolchain sync --check` and `toolchain verify` |

Acceptance requirements are in `CONTRACT.md` §7.5.

# Resources

The external documents this repository relies on. Other documents name these entries instead of linking outside the repository (ADR-0010). *Normative* entries bind the implementation; *Informative* entries do not.

## Governing architecture

Normative. Links follow the latest accepted revision on each default branch; no revision or release is pinned.

| Entry | Governs | Verified reference |
|---|---|---|
| Architecture instructions | Machine-assisted development entry point | [AGENTS.md](https://github.com/nuxt-layers/architecture/blob/master/AGENTS.md) |
| Development protocol | Development method and acceptance gates | [CONTRIBUTING.md](https://github.com/nuxt-layers/architecture/blob/master/CONTRIBUTING.md) |
| Declaration schemas | Manifest, infrastructure and toolchain shapes | [README.md](https://github.com/nuxt-layers/architecture/blob/master/schemas/README.md) |
| Mailer design | Intended Mailer behaviour | [services-record.md](https://github.com/nuxt-layers/architecture/blob/master/docs/services/mailer/services-record.md) |
| ADR-0005 | Identity and Access Management Suite | [ADR-0005-iam-suite.md](https://github.com/nuxt-layers/architecture/blob/master/docs/decisions/ADR-0005-iam-suite.md) |
| ADR-0008 | Continuous Development and Layer Integration | [ADR-0008-independent-layer-delivery.md](https://github.com/nuxt-layers/architecture/blob/master/docs/decisions/ADR-0008-independent-layer-delivery.md) |
| ADR-0009 | Headless Capability Layers | [ADR-0009-headless-capability-layers.md](https://github.com/nuxt-layers/architecture/blob/master/docs/decisions/ADR-0009-headless-capability-layers.md) |
| ADR-0010 | Documentation Style | [ADR-0010-documentation-style.md](https://github.com/nuxt-layers/architecture/blob/master/docs/decisions/ADR-0010-documentation-style.md) |
| ADR-0011 | Content, Rich Text, Help and Internationalisation | [ADR-0011-content-rich-text-help-and-internationalisation.md](https://github.com/nuxt-layers/architecture/blob/master/docs/decisions/ADR-0011-content-rich-text-help-and-internationalisation.md) |
| ADR-0012 | Trivial Composition | [ADR-0012-trivial-composition.md](https://github.com/nuxt-layers/architecture/blob/master/docs/decisions/ADR-0012-trivial-composition.md) |
| ADR-0013 | Development Toolchain Baseline | [ADR-0013-development-toolchain-baseline.md](https://github.com/nuxt-layers/architecture/blob/master/docs/decisions/ADR-0013-development-toolchain-baseline.md) |
| ADR-0016 | Controlled Layer Specialisation and Composition | [ADR-0016-controlled-layer-specialisation-and-composition.md](https://github.com/nuxt-layers/architecture/blob/master/docs/decisions/ADR-0016-controlled-layer-specialisation-and-composition.md) |
| ADR-0018 | Policy Authority, Governance and Commercial Entitlements | [ADR-0018-policy-governance-and-commercial-entitlements.md](https://github.com/nuxt-layers/architecture/blob/master/docs/decisions/ADR-0018-policy-governance-and-commercial-entitlements.md) |
| ADR-0019 | Framework-independent software architecture | [ADR-0019-framework-independent-software-architecture.md](https://github.com/nuxt-layers/architecture/blob/master/docs/decisions/ADR-0019-framework-independent-software-architecture.md) |
| ADR-0022 | Cohesive domain architecture and shared information | [ADR-0022-cohesive-domain-architecture-and-shared-information.md](https://github.com/nuxt-layers/architecture/blob/master/docs/decisions/ADR-0022-cohesive-domain-architecture-and-shared-information.md) |
| Common Engineering Standard | Applicable requirements | [engineering-standard.md](https://github.com/nuxt-layers/architecture/blob/master/docs/standards/engineering-standard.md) |
| Capability Standard | Applicable requirements | [capability-standard.md](https://github.com/nuxt-layers/architecture/blob/master/docs/standards/capability-standard.md) |
| TypeScript Package Standard | Applicable requirements | [typescript-package-standard.md](https://github.com/nuxt-layers/architecture/blob/master/docs/standards/typescript-package-standard.md) |
| Composition Standard | Applicable requirements | [composition-standard.md](https://github.com/nuxt-layers/architecture/blob/master/docs/standards/composition-standard.md) |
| Security Standard | Applicable requirements | [security-standard.md](https://github.com/nuxt-layers/architecture/blob/master/docs/standards/security-standard.md) |
| Privacy Standard | Applicable requirements | [privacy-standard.md](https://github.com/nuxt-layers/architecture/blob/master/docs/standards/privacy-standard.md) |
| Identity and Access Standard | Applicable requirements | [identity-and-access-standard.md](https://github.com/nuxt-layers/architecture/blob/master/docs/standards/identity-and-access-standard.md) |
| Presentation, Internationalisation and Accessibility Standard | Applicable requirements | [presentation-standard.md](https://github.com/nuxt-layers/architecture/blob/master/docs/standards/presentation-standard.md) |

## Shared repository resources

| Entry | Provides | Verified reference |
|---|---|---|
| Shared repository resources | Common instructions, Git, editor and Node configuration and the toolchain catalogue | [docs](https://github.com/nuxt-layers-test/development-tools/tree/master/docs) |

## Consumed and consuming contracts

Normative for the shapes Mailer binds to.

| Entry | Relationship | Verified reference |
|---|---|---|
| Authentication contract | Caller identity; mail port producer | [CONTRACT.md](https://github.com/nuxt-layers/authentication/blob/master/CONTRACT.md) |
| Authorisation contract | Access decisions | [CONTRACT.md](https://github.com/nuxt-layers/authorisation/blob/master/CONTRACT.md) |
| Configuration contract | Effective settings | [CONTRACT.md](https://github.com/nuxt-layers/configuration/blob/master/CONTRACT.md) |
| Clock contract | Time | [CONTRACT.md](https://github.com/nuxt-layers/clock/blob/master/CONTRACT.md) |
| Error Normalisation contract | Safe error projection | [CONTRACT.md](https://github.com/nuxt-layers/error-normalisation/blob/master/CONTRACT.md) |
| UUID Generator contract | Identifiers | [CONTRACT.md](https://github.com/nuxt-layers/uuid-generator/blob/master/CONTRACT.md) |
| Cryptographic contract | Protection profiles | [CONTRACT.md](https://github.com/nuxt-layers/cryptographic/blob/master/CONTRACT.md) |
| Audit contract | Evidence intake | [CONTRACT.md](https://github.com/nuxt-layers/audit/blob/master/CONTRACT.md) |
| Message Queue contract | Event custody | [CONTRACT.md](https://github.com/nuxt-layers/message-queue/blob/master/CONTRACT.md) |
| Profile contract | Mail port producer | [CONTRACT.md](https://github.com/nuxt-layers/profile/blob/master/CONTRACT.md) |
| Identity contract | Invitation delivery producer | [CONTRACT.md](https://github.com/nuxt-layers/identity/blob/master/CONTRACT.md) |
| Reporting contract | Delivery channel consumer | [CONTRACT.md](https://github.com/nuxt-layers/reporting/blob/master/CONTRACT.md) |
| IAM Integration contract | IAM composition | [CONTRACT.md](https://github.com/nuxt-layers/iam-integration/blob/master/CONTRACT.md) |
| Privacy contract | Privacy authority | [CONTRACT.md](https://github.com/nuxt-layers/privacy/blob/master/CONTRACT.md) |
| Legal Compliance contract | Legal constraints | [CONTRACT.md](https://github.com/nuxt-layers/legal-compliance/blob/master/CONTRACT.md) |
| Scheduler contract | Scheduled execution | [CONTRACT.md](https://github.com/nuxt-layers/scheduler/blob/master/CONTRACT.md) |
| Logging contract | Diagnostics | [CONTRACT.md](https://github.com/nuxt-layers/logging/blob/master/CONTRACT.md) |
| API Gateway contract | HTTP route composition | [CONTRACT.md](https://github.com/nuxt-layers/api-gateway/blob/master/CONTRACT.md) |
| Theme Manager contract | Presentation vocabulary | [CONTRACT.md](https://github.com/nuxt-layers/theme-manager/blob/master/CONTRACT.md) |
| UI contract | Presentation components | [CONTRACT.md](https://github.com/nuxt-layers/ui/blob/master/CONTRACT.md) |

## Infrastructure

Normative for environment selection and activation.

| Entry | Provides | Verified reference |
|---|---|---|
| Infrastructure contract | Environment catalogue and acceptance gates | [CONTRACT.md](https://github.com/nuxt-layers/infrastructure/blob/master/CONTRACT.md) |
| Email providers | Synthetic and live route selection | [EMAIL-PROVIDERS.md](https://github.com/nuxt-layers/infrastructure/blob/master/docs/EMAIL-PROVIDERS.md) |

## Standards

Normative where the contract or design relies on them.

| Entry | Relevance | Verified reference | Edition |
|---|---|---|---|
| RFC 5321 | SMTP | [rfc5321](https://www.rfc-editor.org/info/rfc5321/) | 2008-10 |
| RFC 6409 | Message submission | [rfc6409](https://www.rfc-editor.org/info/rfc6409/) | 2011-11 |
| RFC 8314 | TLS for submission | [rfc8314](https://www.rfc-editor.org/info/rfc8314/) | 2018-01 |
| RFC 2045 | MIME | [rfc2045](https://www.rfc-editor.org/info/rfc2045/) | 1996-11 |
| RFC 6531 | SMTPUTF8 | [rfc6531](https://www.rfc-editor.org/info/rfc6531/) | 2012-02 |
| RFC 6532 | Internationalised headers | [rfc6532](https://www.rfc-editor.org/info/rfc6532/) | 2012-02 |
| RFC 3463 | Enhanced status codes | [rfc3463](https://www.rfc-editor.org/info/rfc3463/) | 2003-01 |
| RFC 3464 | Delivery status notifications | [rfc3464](https://www.rfc-editor.org/info/rfc3464/) | 2003-01 |
| RFC 5322 | Syntax and structure of internet email messages, including header fields. | [https://www.rfc-editor.org/info/rfc5322/](https://www.rfc-editor.org/info/rfc5322/) | 2008-10 |
| RFC 7208 | Sender Policy Framework for authorising sending hosts to use email domains. | [https://www.rfc-editor.org/info/rfc7208/](https://www.rfc-editor.org/info/rfc7208/) | 2014-04 |
| RFC 6376 | DomainKeys Identified Mail signatures for authenticating email using domain-controlled public keys. | [https://www.rfc-editor.org/info/rfc6376/](https://www.rfc-editor.org/info/rfc6376/) | 2011-09 |
| RFC 9989 | DMARC domain-level email authentication alignment, policy and message disposition. | [https://www.rfc-editor.org/rfc/rfc9989.html](https://www.rfc-editor.org/rfc/rfc9989.html) | 2026-05 |
| RFC 9457 | Defines machine-readable HTTP API error representations using problem details. | [https://www.rfc-editor.org/info/rfc9457/](https://www.rfc-editor.org/info/rfc9457/) | 2023-07 |
| RFC 9562 | Defines UUID formats and generation methods, including time-ordered UUID version 7. | [https://www.rfc-editor.org/info/rfc9562/](https://www.rfc-editor.org/info/rfc9562/) | 2024-05 |
| NIST SP 800-177 Rev. 1 | Guidance for trustworthy email, including domain authentication, transport security and message protection. | [https://csrc.nist.gov/pubs/sp/800/177/r1/final](https://csrc.nist.gov/pubs/sp/800/177/r1/final) | 2019-02 |
| WCAG 2.2 | Web accessibility success criteria and conformance requirements, including the platform's Level AA baseline. | [https://www.w3.org/TR/2024/REC-WCAG22-20241212/](https://www.w3.org/TR/2024/REC-WCAG22-20241212/) | 2024-12-12 |
| Unicode Technical Standard 46 | Unicode IDNA compatibility processing for mapping and validating internationalised domain names. | [https://www.unicode.org/reports/tr46/](https://www.unicode.org/reports/tr46/) | Mutable; revision not established |
| UK Data Protection Act 2018 | UK statutory data protection provisions supplementing the UK GDPR; the separate UK GDPR text still requires reconciliation. | [https://www.legislation.gov.uk/ukpga/2018/12/contents](https://www.legislation.gov.uk/ukpga/2018/12/contents) | Mutable; revision not established |
| ICO PECR Guidance | Guidance collection covering electronic communications privacy, direct marketing and storage or access technologies. | [https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/](https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/) | Mutable; revision not established |
| Nodemailer | Email message construction and delivery using SMTP and other transports. | [https://github.com/nodemailer/nodemailer/tree/2c0920938da17ed50eaa3d68f28fcb873c2ae388](https://github.com/nodemailer/nodemailer/tree/2c0920938da17ed50eaa3d68f28fcb873c2ae388) | 2026-11-26 |
| OWASP ASVS 5.0.0 | Versioned application security requirements for designing, developing and verifying web applications and services. | [https://raw.githubusercontent.com/OWASP/ASVS/v5.0.0/5.0/OWASP_Application_Security_Verification_Standard_5.0.0_en.pdf](https://raw.githubusercontent.com/OWASP/ASVS/v5.0.0/5.0/OWASP_Application_Security_Verification_Standard_5.0.0_en.pdf) | 2025-05 |

## Implementation references

Informative.

| Entry | Relevance | Verified reference | Edition |
|---|---|---|---|
| Mailpit API | Synthetic inspection | [API v1](https://mailpit.axllent.org/docs/api-v1/) | Mutable documentation |
| Mailpit search | Message correlation | [Search filters](https://mailpit.axllent.org/docs/usage/search-filters/) | Mutable documentation |
| Zoho CPaaS SMTP | Production reference route | [SMTP configuration](https://www.zoho.com/cpaas/articles/smtp-configuration.html) | Mutable documentation |

# PR 48 — security remediation batch (not a production release)

## Verified locally on Node 24

- Clean dependency installation repaired; npm audit reduced from 15 findings (2 critical, 5 high, 8 moderate) to zero at verification time.
- Vite production build succeeds. Existing Vitest suite: 10 passing tests.
- Added two Node integration suites: real authentication and actual server object authorization. Run `npm test` or `npm run test:security`.
- Public registration always uses the user role. Passwords are verified with salted scrypt, TOTP secrets are server managed, enrollment challenges cannot access protected routes, accepted TOTP counters cannot be replayed, and access/refresh tokens are separate, hashed at rest and expiring. Refresh rotates and logout revokes account sessions.
- Protected existing REST endpoints and WebSocket handshake; identity comes from the server session rather than request-supplied IDs. Restricted security and workflow endpoints to privileged roles; disabled fake remediation and dangerous unrestricted workflow HTTP destinations.
- The old security scanner falsely reported successful vulnerability checks. The endpoint now explicitly marks assessment as not run; dashboards containing sample data are identified as demonstrations.
- The previous payment form collected card details and claimed success without charging. Removed it from the active UI. Payment and translation routes return unavailable rather than fake success. Real provider integrations still require implementation.
- Removed the tracked .env from the current branch, strengthened ignore rules; if any previously committed values were real, rotate them and arrange history cleanup. No claim of history eradication is made.

## Local configuration

Install Node 24, run npm ci, npm test, npm run build, npm start. The web app is served on the backend port; for development use npm run dev and the Vite loopback URL. Do not use the legacy mock dashboard as operational evidence.

Set AUTH_STORE_KEY (64 hex characters from a secure random generator) and AUTH_DATA_DIR (private persistent volume) in production, not in Git. The encrypted file-backed store is for a single backend process only; multi-instance deployment requires a transactional shared database, distributed rate limits, operator role provisioning and backup/recovery testing. Development can generate a local key. Do not launch on a public host without TLS and a reviewed reverse proxy. Set WORKFLOW_HTTP_URLS only to operator-controlled trusted exact HTTPS endpoints and enforce network egress rules. Production admin/developer provisioning is not implemented; public users cannot self-promote.

## Remaining PR acceptance work

- Browser and physical mobile acceptance, including RTL layout, accessibility and supported device sizes.
- Provider analytics and game platform integration; sample data remains explicitly labeled.
- Actual security assessment tooling, network telemetry and device monitoring; results are not validated yet.
- Real hosted checkout, server-side verified webhook and subscription lifecycle; crypto, gift cards and wallets remain unimplemented.
- Translation provider and complete locale strings; locale selector now includes RTL locales and updates the document direction.
- WebAuthn/passkeys, other MFA methods, account recovery, email verification and administrator role provisioning.
- Production data storage, AI workspace backend integration, rate limiting/quotas, staging and deployment acceptance. Existing memory/chat records remain process-local.
- Full source and native dependency audit, lint backlog, CI runner verification and mobile setup. Dependency audit zero is not a guarantee that application vulnerabilities are absent.

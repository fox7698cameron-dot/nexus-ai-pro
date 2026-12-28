# Cross-platform readiness — Nexus AI Pro

This branch is a web MVP with native scaffolds; not an app-store or signed desktop release.

## Web development (macOS, Linux, Windows)
Install Node 24 LTS. From the project root:
```
npm ci
npm test
npm run dev
```
Navigate to http://127.0.0.1:5173. Vite proxies /api to the Express backend at http://127.0.0.1:3001. Alternatively, run npm run build then npm start and open http://127.0.0.1:3001. Local auth storage is created on first startup. Use a trusted browser; register an account and enroll an authenticator app.

Vite options: --port when running dev:client, NEXUS_DEV_API_TARGET (development proxy target), VITE_API_ORIGIN (public HTTPS origin for separately hosted clients). Never put provider keys in VITE variables. Production backend requires AUTH_STORE_KEY and persistent AUTH_DATA_DIR, plus HTTPS reverse proxy and operator-configured allowed origins.

The AI workspace has a server-authenticated text chat. Configure OPENAI_API_KEY (optionally OPENAI_CHAT_MODEL), ANTHROPIC_API_KEY with ANTHROPIC_CHAT_MODEL, or GOOGLE_API_KEY with GOOGLE_CHAT_MODEL on the backend. Provider calls send text to the provider; not end-to-end encrypted. The latest conversation is encrypted in the account store and is revision-checked; clearing history removes it. This single-process file store requires a persistent volume and is not a horizontally scalable database. Offline recovery uses a one-time high-entropy key shown after successful MFA, revokes previous sessions, resets credentials and requires fresh MFA enrollment. The legacy mock tools remain explicitly demarcated. Live provider execution needs credentials and was not tested against a real account. No payment or actual security scan success is simulated by backend APIs.

## iOS and Android
Capacitor 8, root configuration, verified native project generation and asset/plugin sync in Linux. Generated projects are not committed. Compile/install on a platform runner:
- Set VITE_API_ORIGIN to a trusted HTTPS backend origin before npm run build. Configure backend CORS_ORIGIN to include capacitor://localhost and https://localhost exactly (and the actual HTTPS web frontend if separately hosted).
- Run npm run cap:add:android once, then npm run cap:sync:android and npm run android:dev with JDK 21 and Android SDK 36. Windows uses gradlew.bat automatically.
- On macOS with current Xcode, run npm run cap:add:ios once, then npm run cap:sync:ios and npm run ios:dev or npm run cap:open:ios.
- Native builds, signing, physical-device tests, native plugins and store compliance still require acceptance. The existing gitlinks named "nexus ai pro" and "nexus-ai-pro" have no checked-in .gitmodules and are not used by the new build path.

## Desktop
The default Electron shell is now a restricted hosted-web client. Its renderer has no OS IPC bridge, node integration or arbitrary external links; prior experimental platform adapters remain source-only and are not active. This avoids exposing OS credentials to remote web content. Start a local Vite+Express development session, then in a separate terminal run:
```
npm --prefix desktop ci
npm run desktop:dev
```
For packaging, set NEXUS_DESKTOP_URL to the trusted HTTPS app URL, then run npm --prefix desktop run build:mac (Mac), build:win (Windows), or build:linux (Linux). Electron Packager creates runnable platform bundles rather than installers; no auto-publish. Production hosting must serve both the web frontend and /api or have a properly configured split deployment. Signing/notarization and actual installer launches are unverified.

## Verification and release gate
- Linux root npm ci (scripts disabled), npm test (10 existing plus 4 node integration suites) and Vite production build passed.
- Root npm audit: no known vulnerabilities after Capacitor upgrade (point-in-time).
- Generated Android and iOS projects and ran both cap sync commands successfully in a temporary workspace.
- Chromium executable is missing in this runner; browser viewport acceptance not completed.
- Native SDK/compiler/device/installer acceptance and current CI checks remain necessary.
- Desktop audit is separate from root audit. Switched the older installer builder to Electron Packager to remove its vulnerable dependency chain. Run npm --prefix desktop audit before packaging.
- Main branch push triggers automatic deployments. Do not merge simply to obtain a deployment: validate staging, real providers, durable app storage, account recovery, billing, and security checks first.

### Follow-up audit and CI
Root web and separate desktop package audits both returned zero known findings after the dependency changes. The desktop package was installed with lifecycle scripts disabled and the packager module loaded successfully; Linux x64, Windows x64, macOS arm64 and macOS x64 bundles were generated; macOS and Windows were cross-packaged on Linux, with placeholder HTTPS URLs. Native host builds, GUI launches and signing still need acceptance. CI now has desktop package jobs on three host OSes, web/API tests on three OSes, and generated Capacitor Android and iOS compile jobs. CI passing is not a physical device test.

### Dependency maintenance
Run `npm run security:scan` to audit both lockfiles. Run `npm run security:patch` to generate compatible candidate lockfiles in an isolated temporary directory (no force option, no lifecycle scripts, no live dependency changes). If the audit is unavailable or advisories remain, the command fails closed. Review candidates and run installation, tests and production builds before merging. Dependabot configuration requests daily npm updates for root and desktop plus weekly Actions updates; GitHub must have Dependabot enabled. Scheduled CI also audits both lockfiles. Live servers intentionally cannot mutate their executable dependencies through HTTP. No comprehensive security certification is claimed.

### Local password-only testing
For local development only, set `NODE_ENV=development` and `NEXUS_DEV_SKIP_MFA=1` before starting the server. This binds the API to 127.0.0.1 and disables configured cross-origin access. Use your existing username and password; dev-only sessions are separately typed and rejected when the option is off. Recovery and production MFA are unchanged. Unset the option before any deployment; do not tunnel or expose the development server.

### Live dashboard and model setup
Overview and Analytics now use `/api/account/metrics`, authenticated and scoped to the caller. Request counts aggregate actual provider successes/failures for seven UTC days, recorded since this feature was introduced. No historical or estimated usage is backfilled. Configured providers are not necessarily reachable. To test a local model without a cloud API key, install Ollama, pull `qwen2.5:3b`, run Ollama locally, set `NODE_ENV=development` and `OLLAMA_CHAT_MODEL=qwen2.5:3b`, then restart Nexus. The backend uses a fixed loopback Ollama endpoint; production does not enable this provider. Cloud credentials remain server-only and require a real provider account.

### CI and release configuration
The platform workflow now checks the web, desktop, Android and iOS targets without publishing containers or running legacy duplicate deployment jobs. The separate deployment workflow requires a manual dispatch from main and the repository variable `NEXUS_RELEASE_APPROVED=true`; configure required reviewers on the production environment. This is an operator approval gate, not proof of live acceptance. The obsolete TestFlight release job was removed from the platform workflow; signing and app-store delivery remain pending. Fortify and Jscrambler preflight steps fail explicitly if required credentials are missing. Configure them in GitHub Actions secrets; neither scan is considered passed just because CI builds succeed.


### Commercial scanner configuration

In the repository's Settings → Secrets and variables → Actions, add the following repository secrets using values from your own vendor accounts. Never commit or paste the values in chat.

- Fortify on Demand: `FOD_TENANT` and either `FOD_USER` + `FOD_PAT` or `FOD_CLIENT_ID` + `FOD_CLIENT_SECRET`. The workflow currently targets the Americas Fortify endpoint; configure the correct regional URL if your tenant is elsewhere.
- Jscrambler: `JSCRAMBLER_APPLICATION_ID`, `JSCRAMBLER_ACCESS_KEY`, `JSCRAMBLER_SECRET_KEY`.

After configuring these, manually run the Fortify AST Scan and Jscrambler Code Integrity workflows from the Actions tab on main. Missing credentials intentionally fail the preflight; they do not mean a scan has found a vulnerability, nor do they constitute successful protection.

### Startup security status and account registration

On every startup the backend tests its actual AES-256-GCM encryption/decryption, nonce generation, rejection of changed ciphertext, tags and AAD, and rejection of malformed and unknown session tokens. The listening socket opens only if all checks pass. The status and privileged runtime scan endpoints report the same scoped checks; /api/health reports degraded if a subsequent check fails. Runtime checks do not run dependency audits, Fortify, Jscrambler, or verify production HTTPS. Use npm run security:scan and the CI scanners separately. Local-development password-only mode is labeled explicitly.

Registration requires both a unique username (case-insensitive) and a unique email. Duplicate username and email conflicts now give actionable guidance. If you leave authenticator enrollment after registering, return to sign-in to resume rather than registering again.

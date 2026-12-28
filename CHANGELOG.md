# Changelog

## [Unreleased]

## [3.6.0] - 2026-12-28

### Added

- **EUD-414 — DNIe or chip card**: when `LEGACY_CERT_BASE_URL` is set, the method selection offers «Certificate on this computer» and «DNIe or chip card» next to the wallet, with a note about the certificate window; the DNIe calls the compatible address (TLS 1.2 only). Without it, or left as `${LEGACY_CERT_BASE_URL}`, nothing changes.
- **EUD-414 — identification not completed**: a cancelled certificate choice or a network error no longer ends on the error screen: it offers the other option, repeating the same one and «Exit». The PIN warning and the help show only once their texts exist.

### Changed

- **EUD-414 — one certificate prompt**: the certificate login is a CORS simple request (tenant in the `tenant` query parameter, `state` as a form, no `X-Tenant` nor JSON), so the browser does not send a preflight on a second TLS connection and asks for the card and its PIN once.
- **EUD-414 — `level_not_met`** asks for the signature certificate and, with the DNIe, not the authentication one (es, en, ca).
- **EUD-414 — method selection for screen readers**: each option is named by its title (`aria-labelledby`) and described by its text (`aria-describedby`); «Elegir» is no longer read on every option.
- **EUD-414 — CI**: `LEGACY_CERT_BASE_URL` is required in `runtime_required_variables` of `cd-dev.yml`, `deploy-pro.yml` and `release.yml`.

## [3.5.0] - 2026-12-22

### Changed (hotfix/cgcom-ux-improvements, pending client approval)

- **Phone, tablet or computer by what the user has in hand (UX CGCOM, 16/12/2026)**: the place of the wallet no longer depends only on the window width. A touch pointer with a screen short side under 600 px is a phone, also turned sideways, and opens the wallet here with no question (`deviceKind`, `sameDeviceFirst`). Before, a phone turned sideways asked "¿Dónde tienes tu cartera?" with "En mi móvil". On a tablet the first card says "En esta tableta" (`login.place.tablet.*`, es, ca and en), with its icon (`tablet-portrait-outline` registered in `addIcons`).
- **No certificate step after choosing the certificate**: with several methods, choosing "Certificado digital o DNIe" calls the certificate address at once and the browser asks for the certificate; the step "Entra con tu certificado digital o DNIe" repeated a choice just made. When the certificate is the only method, its step stays as the first screen, so the browser does not ask with no context. The waiting screen says what to choose and to put the DNIe in the reader (`login.certificate.chooseHint`), and the "no certificate chosen" error says it too. Texts in es, ca and en.
- **Closer to the access physicians already know (review of 9 services, 15/12/2026)**: the method is "Certificado digital o DNIe" ("Instalado en este ordenador o en tu DNIe"), as in REMPe and Cl@ve. The certificate step says that representative and seal certificates do not work, and asks to put the DNIe in the reader before continuing (`login.certificate.dnieHint`). The method choice shows the support card with "¿No puedes identificarte?" (`login.support.cantSignIn`), as the Seguridad Social does; it shows only when the tenant has a `supportUrl`. Texts in es, ca and en; the support card template takes the question as a parameter, with no new styles.
- **Clients that only offer the wallet get the question too**: the Verifier sends them straight to the page with the request in the address, and the page went to the QR with no way to open the wallet on this computer. On a desktop it now asks "¿Dónde tienes tu cartera?" first. Phones, and tenants without a usable wallet address, go on as before.

- **Ask where the wallet is and open it in the same tab**: on a desktop layout, after the wallet method, the page asks "¿Dónde tienes tu cartera?" with two equal cards ("En este ordenador", "En mi móvil"). The last choice of the browser is kept in `localStorage` (`eudistack.login.walletPlace`, no personal data), goes first and carries a mark; the question is always asked. "En este ordenador" and the mobile button call `POST /api/login/wallet/same-device` (same origin, with cookies) and open the wallet in this tab, without SSE. "En mi móvil" shows the QR as before, with a link to change the choice. The question is asked only when this device can open the wallet: on a custom domain without an https wallet address the wallet goes straight to the QR, which carries the `openid4vp://` request for the wallet's scanner, with no link back to the question (before, "En este ordenador" stayed on the spinner). Back from the wallet with the browser, a page restored from the bfcache (`pageshow` with `persisted`) can open the wallet again: "En este ordenador" goes back to the question and the mobile button is enabled. The login wait is 300 s (`expires_in` of the Verifier first) and the countdown shows only in the last 60 s. Texts in es, ca and en; the card styles of the method choice move to a shared partial, with no new CSS.
- **Plain language in the login texts (language review of the DoctorID journey)**: es, ca and en texts of the method choice, the wallet QR, the certificate step and the errors. One word for one thing: "cartera digital" then "cartera" (no "Wallet Digital" or "EUDI Wallet"), "acreditación" instead of "credencial" and "atestación", "código QR" for the code that is scanned, "comprobar" instead of "verificar". The method choice no longer shows the security level notice (`login.methods.levelNotice.*` keys, the `levelNoticeKey` input and its style are removed, and so is the `essentialLevel` state that only the notice read). Texts only; no new styles.
- **Wallet code expiry (UX review CGCOM, point 2)**: when the wallet QR expires the login is no longer aborted and the user is not sent back to the application after 3 seconds. The page shows "El código QR ha caducado." with "Crear un código QR nuevo" (a new wallet code for the same login) and "Cambiar de método". The Verifier renews the request of the same login until the method-selection time of the login ends (600 s by default, Verifier hotfix/cgcom-ux-improvements, #177); after that the new code is answered with 404 and the page goes to the expired screen as before. Both are deployed together. Texts in es, ca and en (`login.walletCodeExpired`, `login.newWalletCode`).

## [3.4.4] - 2026-12-16

### Fixed

- **EUD-409 — after a deployment the login no longer shows translation keys**: the browser kept `assets/i18n/{lang}.json` for a year, so a person who had already opened the login could get the new screens with the old texts (`login.methods.title` instead of the text). The texts are now asked for as `assets/i18n/{lang}.json?v=<id>`, where `<id>` is a hash of `src/assets/i18n/*.json` that `npm run i18n:generate` writes before every build, test run and `npm start` (not committed); a text file that is not valid JSON stops the build. The files keep their path. The deployment workflows use the `eudistack-devops-workflows` revision that uploads the texts with `Cache-Control: no-cache` and publishes `index.html` after the CloudFront invalidation; the PRO fallback asks for `release_workflow_sha`, the central release workflow revision the release run used.

## [3.4.3] - 2026-12-15

### Changed

- **EUD-402 — the `certificate_not_natural_person` message no longer mentions representatives**: it says the certificate belongs to an entity or is a seal, not a person, in es, en and ca.

### Added

- **EUD-402 — new reason `certificate_representative`**: the Verifier rejects representative certificates with its own code, and the login shows that the certificate is for acting on behalf of an entity and asks for the personal certificate, without representation, in es, en and ca.

## [3.4.2] - 2026-12-01

### Added

- **EUD-392 — DOME DEV2 tenant**: `dome-dev2` is a known tenant (`KNOWN_TENANTS`), so the login resolves it from `dome-dev2.stg.eudistack.net`.

## [3.4.0] - 2026-11-26

### Changed

- **EUD-388 — the login QR opens with the phone camera**: the QR now carries the tenant wallet address with the request, `<wallet>/protocol/callback?authorization_request=<openid4vp:// request, URL-encoded>`, instead of the bare `openid4vp://` link, which no app on the phone could open (the Wallet App is a PWA). It is the same absolute address the same-device button opens, built by one function: login origin + `/wallet` on canonical tenants, and the configured wallet address on custom domains, used only when it is absolute and `https:` (a rejected address is logged once as a console warning; a fragment in it is dropped). The wallet's own scanner still reads it. Without a usable wallet address the QR keeps the `openid4vp://` request and there is no button; «Copy access code» still copies the `openid4vp://` request. Only this MFE changes: the Verifier and the Wallet App are untouched.

### Added

- **EUD-313 — login with a qualified certificate**: the screen asks the Verifier for the login methods and shows the selection, or goes straight to the only one. The wallet request is created only when the person chooses it. The certificate step calls the certificate address (`CERT_BASE_URL`, one secure host for every tenant) from the same page, with the tenant in `X-Tenant`, and shows one message per error `type` of the Verifier (es/en/ca), with "Change method" and "Back to the application".

### Fixed

- **EUD-373 — an expired login with no way back tells the user what to do**: when the Verifier cannot give the address of the application (it no longer knows the login), the expired-session card asks the user to go back to the application they came from, in Spanish, Catalan and English, instead of "try again".
- **EUD-373 — "Back to the application" without a return address**: from the method selection, the certificate step and the `login_not_found` certificate error, the screen shows the same message and no longer offers buttons that do nothing. Other certificate errors keep their reason and "Change method", drop "Back to the application" and ask the user to open the application again. With a return address nothing changes.
- **EUD-373 — a double click on "Back to the application"** aborts the login once.
- **Login the Verifier no longer knows** (404) shows the expired session and returns to the application, instead of the generic error.
- **The copy animation** is skipped when the user prefers reduced motion, and the countdown shows the time the login really has left.
- **I-04 — login con credencial revocada muestra un mensaje explícito**: `SseService` ahora escucha el evento `validation_failed` del verifier y emite un `SseValidationError` con el `code`; antes solo escuchaba `redirect`, por lo que el cierre del emitter se interpretaba como fallo de conexión y se mostraba el error genérico. `LoginComponent` muestra `login.errorCredentialRevoked` (es/en/ca) para `CREDENTIAL_REVOKED`; el resto de códigos y los fallos de conexión mantienen `login.error`. Tests: `sse.service.spec.ts`, `login.component.spec.ts`.
- **Login QR was hard to scan and the screen ignored large monitors**: the QR now uses a lower error-correction level, so it holds fewer and therefore larger squares in the same space, and it no longer shrank silently when a narrow window squeezed its column. The login screen now also scales above 1920 px — content, text, icons and the QR grow proportionally, capped by the available height so nothing is pushed out of view. At 1920 px and below it looks exactly as before.
- **An expired QR login now returns the user to the application that started it, not to the Issuer**: after 120 s, `login.component.ts` always redirected to `{issuer}/home` (or `/issuer/home`), whatever the client (Issuance Portal, DOME Marketplace, any RP). It now calls the Verifier's `POST /api/login/abort` (new `LoginSessionService`), which invalidates the login and returns the client's `redirect_uri` with `error=access_denied`. The redirect happens after 3 s (or when the Verifier answers, if later) and is cancelled if the component is destroyed. If the Verifier does not know the login or does not answer, there is no redirect: the expired-session screen stays. `ISSUER_HOME_PATH` is removed. Requires `eudistack-core-verifier` with the `abort` endpoint. Tests: `login-session.service.spec.ts`, `timeout redirect` block of `login.component.spec.ts` rewritten.
- **A login completed right at the timeout is no longer lost**: the SSE stream was closed at 120 s, so when a presentation accepted just before the timeout finished validating later, the `redirect` carrying the `code` was lost, `abort` answered 404 and the user saw "Session expired". The SSE stream now stays open while the login is aborted, and a received `redirect` always wins over the error redirect; the Verifier closes the stream shortly after the timeout. A stream closing after the timeout no longer replaces the expired-session screen with the error screen. Requires `eudistack-core-verifier` with the atomic `remove` and the SSE grace period. Tests: race cases in the `timeout redirect` block of `login.component.spec.ts`.

## [3.3.8] - 2026-09-28

### Fixed

- **El logo de la cabecera del login ya no es clicable**: se elimina la navegación a `homeUri` (que llevaba a una URL rota del verifier). El `<img>` es ahora una imagen estática, sin `role="button"`, `tabindex`, manejadores de teclado/clic ni `cursor: pointer`. Se elimina el código muerto asociado: `navigateHome()`, la propiedad `homeUri` (y su lectura del query param) y la clave i18n `login.home` (es/en/ca).
### Fixed

- **Login QR countdown could appear frozen on a backgrounded/hidden tab**: `login.component.ts` decremented `remainingSeconds` by 1 per `setInterval` firing instead of tracking wall-clock time, so it silently drifted or stalled whenever the browser throttled/delayed timers on a hidden tab — exactly what happens while the user looks away from this device to scan the QR with their wallet. The countdown now derives `remainingSeconds`/`countdownPercentage` from a fixed `Date.now()` deadline on every tick, and recomputes immediately on `visibilitychange` so it self-corrects the instant the tab regains focus instead of slowly catching up tick by tick. Verified live on a running build by patching `Date.now` and simulating a 90s backgrounded-tab jump: the countdown corrected instantly instead of requiring 90 individual ticks. Tests: `login.component.spec.ts` (throttled-interval simulation, immediate `visibilitychange` correction, exact value at the 30-seconds-remaining mark, interval not cleared early absent success/error/timeout).

## [3.3.7] - 2026-08-27

### Added

- **EUD-38 — inventario CycloneDX y gate de licencias**: el repositorio genera su inventario CycloneDX 1.6 en cada construcción, lo publica como activo de cada release (`sbom-v<version>.cdx.json`, comprobando que la versión del inventario coincide con la del artefacto) y evalúa cada pull request contra la lista de licencias admitidas (`.github/license-policy.json`, transcripción de `conv-quality-security-gates.md` §16.1). El evaluador y su suite de tests viven en `.github/scripts/`, sin dependencias de terceros y sin depender de ningún otro repositorio. Guía operativa: `docs/_shared/guides/license-gate-and-sbom.md` en `eudistack-platform-dev`.

### Changed

- **Generación del inventario fijada y reproducible**: `@cyclonedx/cyclonedx-npm` pasa a ser `devDependency` con versión exacta y se ejecuta mediante `npm run sbom` después de `npm ci`, en lugar de descargarse con `npx --yes` en tiempo de construcción. Los componentes de desarrollo se mantienen marcados en el inventario en vez de omitirse: el gate ya distingue por ámbito y bloquea solo lo que se distribuye en ejecución.

## [3.3.6] - 2026-07-24

### Added

- **Calidalia tenant**: added `'calidalia'` to `KNOWN_TENANTS` (`tenants.constants.ts`) so the tenant guard resolves the hostname instead of redirecting to `/tenant-not-found`.

## [3.3.5] - 2026-07-03

### Changed (2026-07-03)

- **i18n follows the browser language** when the tenant supports it (`i18n.available`), falling back to `defaultLang`.
- **Support link wording adapts to the viewport** (`login.support.contact.desktop` / `.mobile`).
- **Login card, wallet CTA and support row use per-tenant brand variables** (`--secondary-color` / `--primary-color`) instead of fixed colors.

## [3.3.4] - 2026-07-02

### Changed (feature/mfe-login-redesign)

- **Full redesign of the Verifier login screen** (new `login-card` layout, wallet CTA, support row, updated typography and translations).
- **Migrated icons from Material Icons to Ionicons** (registered via `ionicons/loader` + `addIcons`).
- **New horizontal countdown bar** replacing the circular timer.
- **Mobile layout** reworked (instruction, access code and copy button moved outside the card).
- **Per-tenant auth background gradient** via `branding.auth` tokens (`--auth-background` / `--auth-gradient-end`).

## [3.3.3] - 2026-06-23
- Resolve issuer and wallet URL dynamically.
- Update custom-domain.js model.

### Changed (2026-06-18)
- Resolved multiple Critical and High severity vulnerabilities in frontend build dependencies.

## [3.3.2] - 2026-06-18
- **SSE URL resolution** is resolved with the appropiate canonical or non-canonical URL.

## [3.3.1] - 2026-06-18

### Added (2026-06-18)

- **CGCOM tenant support** added to tenants constants. applied CGCOM own branding.

## [3.2.7] - 2026-06-17

- **SSE URL resolution** is resolved with the appropiate canonical or non-canonical URL.

## [3.2.6] - 2026-06-15

### Added (2026-06-15)

- **`TenantService` with three-step resolution.** New `TenantService` resolves the active tenant before bootstrap in three steps: (1) extract slug from the first hostname label, strip env suffix (`-stg`/`-dev`/`-pre`), validate against `^[a-z0-9-]+$` and `KNOWN_TENANTS`; (2) if unresolved, fetch `/assets/custom-domain.json` and look up `window.location.hostname` in the map, applying the same validation; (3) fall back to `FALLBACK_TENANT` (`eudistack`). Enables custom-domain deployments (e.g. `wallets.company.com`) to be mapped to a known tenant without relying on subdomain structure.
- **`APP_INITIALIZER` ordering guarantee.** The initialiser in `app.config.ts` now chains `tenantService.resolve()` → `themeService.load()` sequentially in a single factory, ensuring the tenant signal is settled before `ThemeService` reads it.

### Changed (2026-06-15)

- **`tenants.constants.ts` simplified to data-only.** All resolution logic (`resolveTenant`, `stripEnvSuffix`, `TENANT_SLUG_RE`, `ENV_SUFFIXES`) moved into `TenantService` as private members. The file now exports only `KNOWN_TENANTS` and `FALLBACK_TENANT`.
- **`ThemeService` decoupled from `window.location`.** `load()` reads `this.tenantService.tenant()` (signal) instead of calling `resolveTenant(window.location.hostname)` directly.

## [3.3.0] - 2026-06-16

### Added (EUDISTACK-606 — US-003: Footer embebido configurable por tenant)

- **Tenant embedded footer.** `LoginComponent` now renders an optional tenant-provided HTML block below the page content. The block is conditionally rendered with `*ngIf` — the DOM node is fully absent (no space reserved) when the tenant has no `footerEmbedCode` configured (FR-06 / FR-07 / AC-01 / AC-02).
- **Footer sanitization via shared pipeline.** `ThemeService.sanitizedFooter` getter delegates to the existing `sanitizeEmbedHtml()` method, applying DOMPurify with the canonical allow-list (`EMBED_ALLOWED_TAGS`, `EMBED_ALLOWED_ATTR`, `EMBED_ALLOWED_URI_REGEXP`) before `DomSanitizer.bypassSecurityTrustHtml()`. Prohibits `<script>`, `<style>`, `javascript:` hrefs, and `on*` event handlers (FR-08 / AC-03 / ES-01–ES-04 / ADR-arch-002 / ADR-arch-003 / AD-1).
- **Empty-after-sanitize guard.** If DOMPurify strips all footer content, `sanitizeEmbedHtml` returns `null` and the footer container is not rendered (EC-01).
- **DOME seed footerEmbedCode.** `tenants/dome/theme.json` in `eudistack-platform-assets` updated with registration CTAs (customer + provider) as `footerEmbedCode` (in `eudistack-platform-assets`).

### Removed (EUDISTACK-606 — US-003: Footer embebido configurable por tenant)

- **Deprecated `registration-card` block.** The `*ngIf="theme.content?.onboardingUrl"` registration card has been removed from `LoginComponent` template and SCSS — superseded by the configurable `footerEmbedCode` embed (ADR-arch-005).
- **Deprecated `onboardingUrl` field.** Removed from all seed `theme.json` files (`dome`, `altia`, `cgcom`, `eudistack`, `kpmg`) in `eudistack-platform-assets` (ADR-arch-005).

### Added (EUDISTACK-605 — US-002: Header embebido configurable por tenant)

- **Tenant embedded header.** `LoginComponent` now renders an optional tenant-provided HTML block above the branding header. The block is conditionally rendered with `*ngIf` — the DOM node is fully absent (no space reserved) when the tenant has no `headerEmbedCode` configured (FR-03 / FR-04 / AC-01 / AC-02).
- **DOMPurify sanitization.** `ThemeService.sanitizeEmbedHtml()` applies DOMPurify with a canonical allow-list (`EMBED_ALLOWED_TAGS`, `EMBED_ALLOWED_ATTR`, `EMBED_ALLOWED_URI_REGEXP: /^https:/i`) before passing content to Angular's `DomSanitizer.bypassSecurityTrustHtml()`. Prohibits `<script>`, `<style>`, `javascript:` hrefs, and `on*` event handlers (FR-05 / AC-03 / ES-01–ES-04 / ADR-arch-002 / ADR-arch-003).
- **Empty-after-sanitize guard.** If DOMPurify strips all content, `sanitizeEmbedHtml` returns `null` and the container is not rendered (EC-01).
- **Shared allow-list constants.** `embed-sanitizer.constants.ts` materialises the canonical allow-list from `architecture.md §6` as TypeScript constants, ready for reuse by US-003 (footer embed).

### Added (EUDISTACK-604 — US-001: Carga per-tenant del theme.json desde subdominio)

- **Per-tenant theme resolution.** The Login MFE now resolves the tenant from the request hostname (`resolveTenant(window.location.hostname)`) and loads its branding from `/assets/tenants/{tenant}/theme.json` via `APP_INITIALIZER`, before the first paint. Replaces the previous single hardcoded `assets/theme.json`.
- **Deterministic fallback.** Any failure during theme load (404, 5xx, timeout ≥800 ms, malformed response) silently falls back to the built-in EUDIStack default theme. The bootstrap always completes; no blank screen on theme errors.
- **Extended `Theme` contract.** `ThemeContent` now includes optional `headerEmbedCode: string | null` and `footerEmbedCode: string | null` fields for future US-002/003 embed slots. `onboardingUrl` is deprecated (kept for backward-compat).
- **Path-traversal guard.** Resolved tenant identifiers are validated against `^[a-z0-9-]+$` before composing the asset URL (ES-05).
- **Asset path rewriting.** `rewriteAssetPaths()` normalises `/assets/tenant/logo.png` → `/assets/tenants/{tenant}/logo.png` after loading the theme, matching the Wallet PWA pattern and fixing broken logos on non-sandbox tenants.

## [3.2.4] - 2026-05-19

### Fixed
- Redirect to /issuer/home when login times out.

## [3.2.3] - 2026-05-13

### Added
- **Knowledge Base link.** Added a link to the knowledge base in the footer of the login component.

## [3.2.2] - 2026-05-04

### Added
- **QR scanner appearance.** Changed the QR look and feel to improve scan reliability and keep the scanner path responsive.

## [3.2.1] - 2026-04-28

### Fixed (EUDI-094 multi-tenant rollout)

- **GitHub Actions env — `API_BASE_URL=/verifier`.** Post-cutover the
  Atlassian-style routing serves the verifier same-origin under
  `/verifier/*`, but the STG env variable still pointed to the legacy
  `https://verifier-stg.api.altia.eudistack.net` which no longer
  resolves (`ERR_NAME_NOT_RESOLVED` on SSE at
  `/api/login/events`). Variable updated in GitHub Actions `stg`
  environment; redeploy triggered to regenerate `assets/env.js`.

### Added
- Add visual focus indicators, keyboard support (spacebar), and ARIA labels (PRB-002)

## [3.2.0] - 2026-04-23

### Changed (EUDI-094 — auto-deploy to all tenants on release)

- **`.github/workflows/deploy.yml`** — eliminado el input `tenant`. El deploy publica un build único a `s3://.../verifier/` e invalida todas las CloudFront STG del entorno (en lugar de una sola por tenant).
- **`.github/workflows/release.yml`** — el release dispara `deploy.yml` automáticamente tras el tag (`--ref main`) sin parametrizar tenant.

## [3.1.1] - 2026-04-23

### Changed (EUDI-094 — drop tenant asset injection from deploy)

- **`.github/workflows/deploy.yml`** — eliminado el step "Inject tenant assets" que clonaba `eudistack-platform-assets` y sobreescribía `assets/theme.json` y `assets/tenant/*` en cada deploy. Login es un SPA con branding de producto único (baked en `src/assets/`, ya así desde 3.1.0), por lo que la inyección per-tenant era dead work.

## [3.1.0] - 2026-04-20

### Added (EUDI-064: SaaS multi-tenant)

- Product branding baked at build time (no runtime branding config).
- Atlassian-style base-href for same-origin MFE serving.
- Relative API URLs for same-origin routing.

## [3.0.0] - 2026-03-24

### Fixed

- Changed layout for login page button.
- Minor spelling fixes in `es.json`.
- **ThemeService error handling** — `load()` now catches fetch failures, logs the error, and propagates it instead of leaving the app in an infinite loading state.
- **SCSS budget** — Extracted shared animations (`fadeSlideIn`, `shimmer`) and `prefers-reduced-motion` rules to global `styles.scss`, compacted component styles, and adjusted `anyComponentStyle` budget to 7kB/10kB.
- **Toggle semantics** — Replaced click-only `<a>` elements in the QR/same-device toggle with `<button>` elements for correct HTML semantics.

### Added
- **ErrorComponent tests** — 20 unit tests covering initialization, `copyDetails()`, and template rendering.
- **ThemeService tests** — 12 unit tests covering `load()`, error handling, i18n config, CSS custom properties, favicon, and `computeActionPrimary`.
- **SseService tests** — 7 unit tests covering EventSource creation, redirect events, error handling, and cleanup on unsubscribe.
- **ARIA accessibility** — Added `role="alert"` to timeout/error messages, `role="status"` + `aria-live="polite"` to success overlay, `role="timer"` to countdown, `aria-hidden="true"` to decorative icons/SVGs, and `aria-label` to action buttons.

### Security
- **Angular XSS fix** — Updated `@angular/core`, `@angular/compiler` and all Angular packages from 19.2.19 to 19.2.20 (GHSA-g93w-mfhg-p222: XSS in i18n attribute bindings).
- **flatted Prototype Pollution** — Updated via `npm audit fix` (GHSA-rf6f-7fwh-wjgh).
- **immutable Prototype Pollution** — Updated via `npm audit fix` (GHSA-wf6x-7x77-mvgw).
- **tar path traversal** (6 CVEs) — Overridden to `^7.5.11` via npm overrides (GHSA-34x7-hfp2-rc4v, GHSA-8qq5-rm4j-mr97, GHSA-83g3-92jg-28cx, GHSA-qffp-2rhf-9h96, GHSA-9ppj-qmqm-q256, GHSA-r6q2-hw4h-h46w).
- **serialize-javascript RCE** — Overridden to `^7.0.3` via npm overrides (GHSA-5c6j-r48x-rmvq).
- **@tootallnate/once control flow** — Overridden to `^3.0.1` via npm overrides (GHSA-vpq2-c234-7xj6).
- **Dependabot** — Added `.github/dependabot.yml` for automated weekly security scanning of npm and GitHub Actions dependencies.

- **PR template** — Added `.github/pull_request_template.md` with checklist for CHANGELOG, tests, and EUDI closing tasks.

#### Premium UX/UI Improvements
- **QR Pulse Animation:** Subtle glowing border pulse on the QR code frame while waiting for wallet scan, using `box-shadow` with `--action-primary-rgb` token.
- **Visual Countdown Timer:** Circular SVG countdown indicator (48px) below the QR code showing remaining seconds before session timeout. Replaces text-only feedback with a `stroke-dashoffset`-based progress ring.
- **Same-Device / QR Toggle Animation:** Smooth `fadeSlideIn` crossfade transition (opacity + translateY) when toggling between QR code and same-device login modes.
- **Success Animation:** Animated SVG checkmark with circle draw-in effect and "Verified!" text displayed for 800ms before redirect on successful VP verification.
- **Copy Button Enhancement:** Scale bounce animation (`copyBounce`) and temporary green background (`--status-success`) on the copy button when content is copied.
- **Skeleton Loader:** CSS-only shimmer skeleton (card, title, lines, QR placeholder) shown while the theme is loading, using `linear-gradient` animation on `--surface-muted`/`--surface-card` tokens.
- **Error Component Enhancement:** Entrance `fadeSlideIn` animation on the error card, shake animation on the warning icon, and left border accent with `--status-error` color.
- **Accessibility:** All animations respect `prefers-reduced-motion: reduce` media query across both login and error components.
- Translation key `login.verified` added in EN/ES/CA.
- 7 new unit tests covering countdown, success state, skeleton loader, and interval cleanup.

#### Copy QR Content
- Added a "Copy" button below the QR code hint text that copies the authorization request URL to the clipboard.
- Visual feedback: icon switches from `fa-copy` to `fa-check` and text shows "Copied!" for 2 seconds.
- Translation keys: `login.qr.copy`, `login.qr.copied` (EN/ES/CA).

#### Same-Device Login Flow
- Added toggle link below the QR card: "Can't scan the QR? Login from the same device".
- When activated, the QR code is hidden and replaced with a "Digital Wallet" button.
- The wallet button opens the tenant's wallet webapp in a **new tab** (`window.open`), preserving the SSE connection in the original tab so the verifier can detect when the VP is submitted and redirect automatically.
- If the browser blocks the popup, it falls back to `window.location.href` redirect.
- The wallet redirect URL is built by concatenating the theme's `walletUrl` base with the `authRequest` path and query string (e.g., `https://wallet.dome-marketplace.org/oid4vp/auth?nonce=abc`).
- Toggle link switches to "Switch to QR code login" in same-device mode.
- The toggle is only visible when `walletUrl` is configured in the theme.
- Translation keys: `login.sameDevice.switch`, `login.qr.switch` (EN/ES/CA).

#### Theme Configuration
- Added `walletUrl`, `onboardingUrl`, and `supportUrl` fields to theme JSON files (`dome.json`, `altia.json`, `theme.json`) to align with the `Theme` TypeScript model.
- DOME theme configured with `walletUrl: "https://wallet.dome-marketplace.org"`.

#### Jest Testing Setup
- Configured Jest as the test runner (replacing Karma).
- Installed `jest@^29.7.0`, `@types/jest`, `jest-preset-angular@^14.6.2`, `ts-jest`.
- Created `jest.config.js` and `setup-jest.ts`.
- Updated `tsconfig.spec.json` to use `jest` types instead of `jasmine`.
- Updated `package.json` test script to run `jest`.
- Added 29 unit tests for `LoginComponent` covering:
  - Initialization and query parameter reading
  - `walletRedirectUrl` URL construction (5 cases including edge cases)
  - `copyAuthRequest` clipboard interaction
  - `toggleSameDevice` state management
  - `openWallet` with new-tab and popup-blocked fallback
  - Template rendering (QR vs same-device, conditional elements)
  - Navigation methods
  - Component cleanup

### Changed
- `openWallet()` now uses `window.open()` (new tab) with fallback to `window.location.href`, instead of direct redirect, to preserve the SSE subscription.
- Replaced `deeplinkUrl` getter (which used `openid4vp://` scheme) with `walletRedirectUrl` getter (which uses the tenant's `walletUrl` from theme config).

### Files Modified
- `src/app/features/login/login.component.ts`
- `src/app/features/login/login.component.html`
- `src/app/features/login/login.component.scss`
- `src/assets/i18n/en.json`
- `src/assets/i18n/es.json`
- `src/assets/i18n/ca.json`
- `src/assets/theme.json`
- `themes/dome.json`
- `themes/altia.json`

### Files Created
- `src/app/features/login/login.component.spec.ts`
- `jest.config.js`
- `setup-jest.ts`

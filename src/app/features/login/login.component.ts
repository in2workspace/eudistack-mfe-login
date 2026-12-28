import { Component, computed, DestroyRef, inject, OnInit, OnDestroy, CUSTOM_ELEMENTS_SCHEMA, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { SafeHtml } from '@angular/platform-browser';
import { QRCodeComponent } from 'angularx-qrcode';
import { TranslateModule } from '@ngx-translate/core';
import { forkJoin, fromEvent, Observable, Subscription, timer } from 'rxjs';
import { debounceTime, filter, map, tap } from 'rxjs/operators';
import { SSE_VALIDATION_CODE, SseService, SseValidationError } from '../../core/services/sse.service';
import { LoginSessionService } from '../../core/services/login-session.service';
import { LoginMethod, LoginMethodsService } from '../../core/services/login-methods.service';
import {
  CertificateChannel,
  CertificateLoginReason,
  CertificateLoginService
} from '../../core/services/certificate-login.service';
import { LoginOption, MethodSelectionComponent } from './method-selection/method-selection.component';
import { CertificateStepComponent } from './certificate-step/certificate-step.component';
import { CertificateValidatingComponent } from './certificate-validating/certificate-validating.component';
import { CertificateNotCompletedComponent } from './certificate-not-completed/certificate-not-completed.component';
import { CertificateErrorComponent } from './certificate-error/certificate-error.component';
import { WalletPlace, WalletPlaceComponent } from './wallet-place/wallet-place.component';
import { DeviceKind, deviceKind } from '../../core/device/device-kind';
import { ThemeService } from '../../core/services/theme.service';
import { TenantService } from '../../core/services/tenant.service';
import { Theme } from '../../core/models/theme.model';

/** The Verifier keeps a login for 300 s. `expires_in` of the Verifier wins when it is present. */
const LOGIN_TIMEOUT_MS = 300_000;
const LOGIN_TIMEOUT_SECONDS = LOGIN_TIMEOUT_MS / 1000;
/** The remaining time shows only in the last seconds of the login. */
export const COUNTDOWN_VISIBLE_SECONDS = 60;
/** Same limit as the mobile layout of login.component.scss. */
const MOBILE_MAX_WIDTH_PX = 768;
export const WALLET_PLACE_STORAGE_KEY = 'eudistack.login.walletPlace';
const TIMEOUT_REDIRECT_DELAY_MS = 3000;

const CONTENT_MIN_WIDTH_PX = 760;
const CONTENT_MAX_WIDTH_PX = 1180;
const CONTENT_WIDTH_VW_RATIO = 0.396;
const CONTENT_WIDTH_VH_RATIO = 0.85;
const QR_MIN_SIZE_PX = 240;
const QR_MAX_SIZE_PX = 300;
const QR_FRAME_ALLOWANCE_PX = 36;
const RESIZE_DEBOUNCE_MS = 120;

export type LoginStep =
  | 'loading'
  | 'methods'
  | 'walletPlace'
  | 'wallet'
  | 'certificate'
  | 'validating'
  | 'not-completed'
  | 'expired'
  | 'error';

const VALIDATION_ERROR_MESSAGES: Record<string, string> = {
  [SSE_VALIDATION_CODE.CREDENTIAL_REVOKED]: 'login.errorCredentialRevoked',
  [SSE_VALIDATION_CODE.LEVEL_NOT_MET]: 'login.errorLevelNotMet',
};

const SAME_DEVICE_ERROR_MESSAGES: Record<number, string> = {
  [HttpStatusCode.Forbidden]: 'login.errorSameDeviceBrowser',
  [HttpStatusCode.Conflict]: 'login.errorWalletNotOffered',
};

/** Last place chosen in this browser. It holds no personal data. Storage can be blocked: then there is none. */
function readStoredWalletPlace(): WalletPlace | null {
  try {
    const value = window.localStorage.getItem(WALLET_PLACE_STORAGE_KEY);
    return value === 'computer' || value === 'phone' ? value : null;
  } catch {
    return null;
  }
}

function storeWalletPlace(place: WalletPlace): void {
  try {
    window.localStorage.setItem(WALLET_PLACE_STORAGE_KEY, place);
  } catch {
    // Storage blocked or full: the choice is only not remembered.
  }
}

function validationErrorMessage(err: unknown): string {
  return (err instanceof SseValidationError && VALIDATION_ERROR_MESSAGES[err.code]) || 'login.error';
}

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [
    CommonModule,
    QRCodeComponent,
    TranslateModule,
    MethodSelectionComponent,
    CertificateStepComponent,
    CertificateValidatingComponent,
    CertificateNotCompletedComponent,
    CertificateErrorComponent,
    WalletPlaceComponent
  ],
  templateUrl: './login.component.html',
  styleUrls: ['./login.component.scss'],
  schemas: [CUSTOM_ELEMENTS_SCHEMA]
})
export class LoginComponent implements OnInit, OnDestroy {
  authRequest = '';
  state = '';
  theme: Theme | null = null;
  headerHtml: SafeHtml | null = null;
  footerHtml: SafeHtml | null = null;
  timedOut = false;
  /** The wallet code expired; the login is still alive and a new code can be asked for. */
  readonly walletCodeExpired = signal(false);
  errorMessage = '';
  copied = false;
  waitingForVerification = false;
  showSuccess = false;
  remainingSeconds: number = LOGIN_TIMEOUT_SECONDS;
  countdownPercentage: number = 100;
  /** Seconds the countdown shows from; the bar fills against `COUNTDOWN_VISIBLE_SECONDS`. */
  readonly countdownVisibleSeconds = COUNTDOWN_VISIBLE_SECONDS;

  readonly step = signal<LoginStep>('wallet');
  readonly methods = signal<LoginMethod[]>([]);
  readonly methodOptions = computed<LoginOption[]>(() =>
    this.methods().flatMap((method): LoginOption[] => method === 'x509' && this.offersDnie ? ['x509', 'dnie'] : [method])
  );
  readonly hasOtherMethods = computed(() => this.methodOptions().length > 1);
  readonly certificateChannel = signal<CertificateChannel>('standard');
  readonly certificateErrorReason = signal<CertificateLoginReason | null>(null);
  readonly returnUnavailable = signal(false);
  /** Last place chosen in this browser: it goes first and carries a mark. */
  readonly lastWalletPlace = signal<WalletPlace | null>(readStoredWalletPlace());
  /** The same-device request is in flight (the mobile button must not fire it twice). */
  readonly openingWallet = signal(false);

  private readonly viewport = toSignal(
    fromEvent(window, 'resize').pipe(
      debounceTime(RESIZE_DEBOUNCE_MS),
      map(() => ({ width: window.innerWidth, height: window.innerHeight }))
    ),
    { initialValue: { width: window.innerWidth, height: window.innerHeight } }
  );

  readonly isMobileLayout = computed(() => this.viewport().width <= MOBILE_MAX_WIDTH_PX);

  /** What the user holds. A phone, also turned sideways, never asks where the wallet is. */
  readonly device: DeviceKind = deviceKind();

  /**
   * The wallet opens on this device first, with the QR for another one below, and there is no question of where
   * it is: on a phone, and in the narrow layout.
   */
  readonly sameDeviceFirst = computed(() => this.isMobileLayout() || this.device === 'phone');

  readonly contentWidth = computed(() => {
    const { width, height } = this.viewport();
    const fluidWidth = Math.min(width * CONTENT_WIDTH_VW_RATIO, height * CONTENT_WIDTH_VH_RATIO);
    return Math.min(Math.max(fluidWidth, CONTENT_MIN_WIDTH_PX), CONTENT_MAX_WIDTH_PX);
  });

  readonly qrSize = computed(() => {
    const growth = (this.contentWidth() - CONTENT_MIN_WIDTH_PX) / (CONTENT_MAX_WIDTH_PX - CONTENT_MIN_WIDTH_PX);
    return Math.round(QR_MIN_SIZE_PX + growth * (QR_MAX_SIZE_PX - QR_MIN_SIZE_PX));
  });

  readonly accessColumnMinWidth = computed(() => this.qrSize() + QR_FRAME_ALLOWANCE_PX);

  private sseSub?: Subscription;
  private timerSub?: Subscription;
  private themeSub?: Subscription;
  private methodsSub?: Subscription;
  private walletRequestSub?: Subscription;
  private certificateSub?: Subscription;
  private countdownInterval?: ReturnType<typeof setInterval>;
  private countdownDeadline = 0;
  private sameDeviceSub?: Subscription;
  private aborting = false;
  private readonly onVisibilityChange = (): void => this.tickCountdown();

  private readonly destroyRef = inject(DestroyRef);
  private readonly tenantService = inject(TenantService);
  private readonly loginSessionService = inject(LoginSessionService);
  private readonly loginMethodsService = inject(LoginMethodsService);
  private readonly certificateLoginService = inject(CertificateLoginService);
  readonly offersDnie = this.certificateLoginService.dnieAvailable();

  /**
   * Absolute base address of the tenant's wallet, or `null` when there is no usable one.
   * Canonical tenants serve the wallet under `/wallet` of this login's own origin.
   * A configured address (custom domains) must be absolute and `https:`: without a
   * scheme it would resolve as a path of the login page, and over `http:` the wallet
   * would be opened unprotected. A rejected address is reported once per tenant
   * configuration (a `computed`, not a call per change detection) so the
   * misconfiguration does not go unnoticed behind the `openid4vp://` fallback.
   */
  private readonly walletBase = computed<URL | null>(() => {
    if (this.tenantService.isCanonical()) {
      try {
        return new URL('/wallet', window.location.origin);
      } catch {
        return null; // No usable origin to anchor the wallet to: keep the openid4vp:// request.
      }
    }
    const configured = this.tenantService.resolvedEnv()?.wallet;
    if (!configured) return null;
    try {
      const url = new URL(configured);
      if (url.protocol === 'https:') return url;
      console.warn(`Tenant wallet address "${configured}" is not https: the login QR falls back to the openid4vp:// request.`);
    } catch {
      console.warn(`Tenant wallet address "${configured}" is not an absolute URL: the login QR falls back to the openid4vp:// request.`);
    }
    return null;
  });

  constructor(
    private route: ActivatedRoute,
    private sseService: SseService,
    private themeService: ThemeService
  ) {
    fromEvent<PageTransitionEvent>(window, 'pageshow')
      .pipe(filter(event => event.persisted), takeUntilDestroyed())
      .subscribe(() => this.resumeAfterWallet());
  }

  ngOnInit(): void {
    this.authRequest = this.route.snapshot.queryParamMap.get('authRequest') ?? '';
    this.state = this.route.snapshot.queryParamMap.get('state') ?? '';

    this.themeSub = this.themeService.observeTheme().subscribe(t => {
      this.theme = t;
      this.headerHtml = this.themeService.sanitizeEmbedHtml(t?.content?.headerEmbedCode);
      this.footerHtml = this.themeService.sanitizeEmbedHtml(t?.content?.footerEmbedCode);
    });

    if (this.state && !this.authRequest) {
      this.loadMethods();
    } else if (this.state && this.asksWalletPlace) {
      // A client that only offers the wallet: the Verifier sends the request in the address, with no method to
      // choose. The question of where the wallet is comes all the same; without it, this computer has no way in.
      this.chooseMethod('wallet');
    } else if (this.state) {
      this.enterWalletStep();
    }
  }

  /** Address opened by the same-device button: `<wallet>/protocol/callback?authorization_request=<request>`, or '' without a usable wallet. */
  get walletRedirectUrl(): string {
    return this.buildWalletAddress(this.walletBase());
  }

  /**
   * Content of the login QR. A phone camera only opens https addresses (the
   * Wallet App is a PWA and cannot handle `openid4vp://`), so the QR carries
   * the same wallet address as the button. Without a usable wallet for the
   * tenant it falls back to the Verifier's `openid4vp://` request, which the
   * wallet's own scanner reads.
   */
  get qrData(): string {
    return this.walletRedirectUrl || this.authRequest;
  }

  copyAuthRequest(): void {
    if (!this.authRequest) return;
    navigator.clipboard.writeText(this.authRequest)
      .then(() => {
        this.copied = true;
        setTimeout(() => this.copied = false, 2000);
      })
      .catch(err => console.warn('Could not copy the access code to the clipboard.', err));
  }

  /** True when this tenant has an https wallet address the same-device button can open. */
  get canOpenWallet(): boolean {
    return this.walletBase() !== null;
  }

  get asksWalletPlace(): boolean {
    return !this.sameDeviceFirst() && this.canOpenWallet;
  }

  /**
   * Opens the wallet on this device, in THIS tab. It asks the Verifier for a same-device
   * request (with the login cookie), builds the wallet address with it and navigates.
   * The Verifier answers over the redirect the wallet opens, not over SSE: nothing to wait for.
   */
  openWallet(): void {
    if (this.openingWallet() || !this.state) return;
    this.openingWallet.set(true);
    this.sameDeviceSub = this.loginMethodsService.startSameDeviceWallet(this.state).subscribe({
      next: ({ authRequest }) => {
        const target = this.buildWalletAddress(this.walletBase(), authRequest) || authRequest;
        window.location.assign(target);
      },
      error: (err: unknown) => {
        this.openingWallet.set(false);
        this.leaveWalletStep();
        this.handleLoginError(err, SAME_DEVICE_ERROR_MESSAGES);
      }
    });
  }

  private resumeAfterWallet(): void {
    if (!this.openingWallet()) return;
    this.openingWallet.set(false);
    if (this.step() === 'loading') {
      this.step.set('walletPlace');
    }
  }

  chooseMethod(option: LoginOption): void {
    if (option === 'wallet') {
      if (this.asksWalletPlace) {
        this.lastWalletPlace.set(readStoredWalletPlace());
        this.step.set('walletPlace');
      } else {
        this.requestWallet();
      }
    } else {
      // The doctor has just chosen the certificate: the browser asks for it at once. The certificate step stays
      // only when it is the sole method, as the first screen of the sign-in.
      this.startCertificateLogin(option === 'dnie' ? 'dnie' : 'standard');
    }
  }

  chooseWalletPlace(place: WalletPlace): void {
    storeWalletPlace(place);
    this.lastWalletPlace.set(place);
    if (place === 'phone') {
      this.requestWallet();
    } else {
      this.step.set('loading');
      this.openWallet();
    }
  }

  /** «Cambiar dónde está la cartera»: back to the question. */
  changeWalletPlace(): void {
    this.leaveWalletStep();
    this.walletCodeExpired.set(false);
    this.step.set('walletPlace');
  }

  changeMethod(): void {
    this.leaveWalletStep();
    this.walletCodeExpired.set(false);
    this.certificateSub?.unsubscribe();
    this.certificateErrorReason.set(null);
    this.returnUnavailable.set(false);
    this.step.set('methods');
  }

  startCertificateLogin(channel: CertificateChannel): void {
    this.certificateSub?.unsubscribe();
    this.certificateChannel.set(channel);
    this.step.set('validating');
    this.certificateSub = this.certificateLoginService.login(this.state, channel).subscribe(result => {
      if ('redirectUri' in result) {
        window.location.href = result.redirectUri;
      } else {
        this.showCertificateFailure(result.reason);
      }
    });
  }

  backToApplication(): void {
    // A second abort would find the login already gone and flash the expired screen
    // while the first one is redirecting.
    if (this.aborting) return;
    this.aborting = true;
    this.loginSessionService.abort(this.state).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(returnUrl => {
      if (returnUrl) {
        window.location.href = returnUrl;
        return;
      }
      this.aborting = false;
      this.returnUnavailable.set(true);
      // Any other certificate error may leave the login alive, with another method to try:
      // its screen stays and only drops the way back.
      if (this.step() !== 'error' || this.certificateErrorReason() === 'login_not_found') {
        this.markTimedOut();
        this.step.set('expired');
      }
    });
  }

  /**
   * Single builder of the wallet address, shared by the QR and the same-device button.
   * Works on the URL rather than on the string, so a query or fragment in the base
   * cannot swallow the `authorization_request` parameter. The base's fragment is
   * dropped: it belongs to the wallet page, not to the callback route.
   */
  private buildWalletAddress(base: URL | null, authRequest: string = this.authRequest): string {
    if (!authRequest || !base) return '';
    const url = new URL(base.href);
    url.hash = '';
    let path = url.pathname;
    while (path.endsWith('/')) path = path.slice(0, -1); // linear, unlike a /\/+$/ regex
    url.pathname = `${path}/protocol/callback`;
    url.searchParams.set('authorization_request', authRequest);
    return url.href;
  }

  private showCertificateFailure(reason: CertificateLoginReason): void {
    if (reason === 'certificate_missing') {
      this.step.set('not-completed');
      return;
    }
    this.certificateErrorReason.set(reason);
    this.step.set('error');
  }

  private requestWallet(): void {
    this.step.set('loading');
    this.walletRequestSub = this.loginMethodsService.startWallet(this.state).subscribe({
      next: ({ authRequest, expires_in }) => {
        this.authRequest = authRequest;
        this.enterWalletStep(expires_in > 0 ? expires_in * 1000 : LOGIN_TIMEOUT_MS);
      },
      error: (err: unknown) => this.handleLoginError(err)
    });
  }

  private handleLoginError(err: unknown, messages: Record<number, string> = {}): void {
    if (err instanceof HttpErrorResponse && err.status === HttpStatusCode.NotFound) {
      this.expireLogin();
    } else {
      this.showError((err instanceof HttpErrorResponse && messages[err.status]) || 'login.error');
    }
  }

  private expireLogin(): void {
    this.markTimedOut();
    this.step.set('expired');
    this.timerSub = this.resolveReturnUrl().subscribe(returnUrl => {
      if (returnUrl) {
        window.location.href = returnUrl;
      }
    });
  }

  private leaveWalletStep(): void {
    this.sseSub?.unsubscribe();
    this.timerSub?.unsubscribe();
    this.clearCountdown();
    this.waitingForVerification = false;
    this.timedOut = false;
  }

  private loadMethods(): void {
    this.step.set('loading');
    this.methodsSub = this.loginMethodsService.getMethods(this.state).subscribe({
      next: ({ methods }) => {
        if (methods.length === 0) {
          this.showError('login.error');
          return;
        }
        this.methods.set(methods);
        const options = this.methodOptions();
        if (options.length === 1) {
          if (options[0] === 'x509') {
            // The only method: its step is the first screen, so the browser does not ask with no context.
            this.step.set('certificate');
          } else {
            this.chooseMethod(options[0]);
          }
        } else {
          this.step.set('methods');
        }
      },
      error: (err: unknown) => this.handleLoginError(err)
    });
  }

  private showError(messageKey: string): void {
    this.certificateErrorReason.set(null);
    this.errorMessage = messageKey;
    this.step.set('error');
  }

  private enterWalletStep(timeoutMs: number = LOGIN_TIMEOUT_MS): void {
    this.walletCodeExpired.set(false);
    this.step.set('wallet');
    this.waitingForVerification = true;

    this.sseSub = this.sseService.connect(this.state).subscribe({
      next: redirectUrl => {
        // A completed login always wins, even one that lands after the countdown
        // ended: cancel the pending abort/error redirect.
        this.timerSub?.unsubscribe();
        this.timedOut = false;
        this.waitingForVerification = false;
        this.showSuccess = true;
        this.clearCountdown();
        setTimeout(() => {
          window.location.href = redirectUrl;
        }, 800);
      },
      error: (err: unknown) => {
        // After the timeout the stream closing is expected: stay on the expired screen.
        if (this.timedOut) return;
        this.waitingForVerification = false;
        this.showError(validationErrorMessage(err));
        this.clearCountdown();
      }
    });

    this.startCountdown(timeoutMs);

    // When the code expires the holder stays here and can ask for a new one or change method
    // (UX CGCOM, punto 2): no abort and no automatic return to the application. A login that is
    // already gone answers the new code with 404 and goes to the expired screen as before.
    this.timerSub = timer(timeoutMs).subscribe(() => {
      this.sseSub?.unsubscribe();
      this.waitingForVerification = false;
      this.clearCountdown();
      this.walletCodeExpired.set(true);
    });
  }

  /** «Generar un código nuevo» after the wallet code expired. */
  regenerateWalletCode(): void {
    this.walletCodeExpired.set(false);
    this.leaveWalletStep();
    this.requestWallet();
  }

  private markTimedOut(): void {
    this.waitingForVerification = false;
    this.timedOut = true;
    this.clearCountdown();
  }

  /**
   * Only the Verifier knows which application started the login, so the return
   * URL comes from aborting the login there. Emits `null` when it is unknown:
   * the user then stays on the expired screen instead of being sent elsewhere.
   * Never emits before the expired message has been shown for a moment, but the
   * screen asks the user to go back on their own as soon as the URL is known to
   * be missing: "try again" has nowhere to happen.
   *
   * The SSE stream stays open meanwhile: abort and completion are mutually
   * exclusive at the Verifier, so if the abort finds nothing (`null`) a wallet
   * presentation may be completing the login right now, and its redirect still
   * wins. The Verifier closes the stream itself shortly after the timeout.
   */
  private resolveReturnUrl(): Observable<string | null> {
    return forkJoin([
      this.loginSessionService.abort(this.state).pipe(
        tap(returnUrl => this.returnUnavailable.set(!returnUrl))
      ),
      timer(TIMEOUT_REDIRECT_DELAY_MS)
    ]).pipe(map(([returnUrl]) => returnUrl));
  }

  /**
   * Drives the countdown from wall-clock time (a fixed deadline) rather than
   * counting `setInterval` firings. A tick-counting countdown silently drifts
   * (or appears frozen) whenever the browser throttles or delays timers in a
   * backgrounded/hidden tab — exactly what happens while the user looks away
   * from this device to scan the QR with their wallet. Recomputing from
   * `Date.now()` on every tick, and immediately on `visibilitychange`, makes
   * the displayed value self-correct instead of slowly catching up.
   */
  private startCountdown(timeoutMs: number): void {
    this.countdownDeadline = Date.now() + timeoutMs;
    this.tickCountdown();
    this.countdownInterval = setInterval(() => this.tickCountdown(), 1000);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  private tickCountdown(): void {
    const remainingMs = Math.max(0, this.countdownDeadline - Date.now());
    this.remainingSeconds = Math.ceil(remainingMs / 1000);
    this.countdownPercentage = Math.min(100, (remainingMs / (COUNTDOWN_VISIBLE_SECONDS * 1000)) * 100);
    if (remainingMs <= 0) {
      this.clearCountdown();
    }
  }

  private clearCountdown(): void {
    if (this.countdownInterval) {
      clearInterval(this.countdownInterval);
      this.countdownInterval = undefined;
    }
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
  }

  ngOnDestroy(): void {
    this.sseSub?.unsubscribe();
    this.timerSub?.unsubscribe();
    this.themeSub?.unsubscribe();
    this.methodsSub?.unsubscribe();
    this.walletRequestSub?.unsubscribe();
    this.sameDeviceSub?.unsubscribe();
    this.certificateSub?.unsubscribe();
    this.clearCountdown();
  }
}

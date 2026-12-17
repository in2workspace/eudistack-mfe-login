import { Component, computed, DestroyRef, inject, OnInit, OnDestroy, CUSTOM_ELEMENTS_SCHEMA, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { SafeHtml } from '@angular/platform-browser';
import { QRCodeComponent } from 'angularx-qrcode';
import { TranslateModule } from '@ngx-translate/core';
import { forkJoin, fromEvent, Observable, Subscription, timer } from 'rxjs';
import { debounceTime, map, switchMap, tap } from 'rxjs/operators';
import { SSE_VALIDATION_CODE, SseService, SseValidationError } from '../../core/services/sse.service';
import { LoginSessionService } from '../../core/services/login-session.service';
import { LoginMethod, LoginMethodsService } from '../../core/services/login-methods.service';
import {
  CertificateChannel,
  CertificateLoginReason,
  CertificateLoginService,
  CertificateLoginSuccess
} from '../../core/services/certificate-login.service';
import { LoginOption, MethodSelectionComponent } from './method-selection/method-selection.component';
import { CertificateStepComponent } from './certificate-step/certificate-step.component';
import { CertificateValidatingComponent } from './certificate-validating/certificate-validating.component';
import { CertificateNotCompletedComponent } from './certificate-not-completed/certificate-not-completed.component';
import { CertificateSignedInComponent } from './certificate-signed-in/certificate-signed-in.component';
import { CertificateErrorComponent } from './certificate-error/certificate-error.component';
import { ThemeService } from '../../core/services/theme.service';
import { TenantService } from '../../core/services/tenant.service';
import { Theme } from '../../core/models/theme.model';

const LOGIN_TIMEOUT_MS = 120_000;
const LOGIN_TIMEOUT_SECONDS = LOGIN_TIMEOUT_MS / 1000;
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
  | 'wallet'
  | 'certificate'
  | 'validating'
  | 'not-completed'
  | 'signed-in'
  | 'expired'
  | 'error';

const LEVEL_NOTICES: Record<string, string> = {
  'http://eidas.europa.eu/LoA/high': 'login.methods.levelNotice.high',
  'http://eidas.europa.eu/LoA/substantial': 'login.methods.levelNotice.substantial',
};

const VALIDATION_ERROR_MESSAGES: Record<string, string> = {
  [SSE_VALIDATION_CODE.CREDENTIAL_REVOKED]: 'login.errorCredentialRevoked',
  [SSE_VALIDATION_CODE.LEVEL_NOT_MET]: 'login.errorLevelNotMet',
};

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
    CertificateSignedInComponent,
    CertificateErrorComponent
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
  errorMessage = '';
  copied = false;
  waitingForVerification = false;
  showSuccess = false;
  remainingSeconds: number = LOGIN_TIMEOUT_SECONDS;
  countdownPercentage: number = 100;

  readonly step = signal<LoginStep>('wallet');
  readonly methods = signal<LoginMethod[]>([]);
  readonly essentialLevel = signal<string | null>(null);
  readonly methodOptions = computed<LoginOption[]>(() =>
    this.methods().flatMap((method): LoginOption[] => method === 'x509' && this.offersDnie ? ['x509', 'dnie'] : [method])
  );
  readonly hasOtherMethods = computed(() => this.methodOptions().length > 1);
  readonly certificateChannel = signal<CertificateChannel>('standard');
  readonly certificateSignedIn = signal<CertificateLoginSuccess | null>(null);
  readonly levelNoticeKey = computed(() => LEVEL_NOTICES[this.essentialLevel() ?? ''] ?? null);
  readonly certificateErrorReason = signal<CertificateLoginReason | null>(null);
  readonly returnUnavailable = signal(false);

  private readonly viewport = toSignal(
    fromEvent(window, 'resize').pipe(
      debounceTime(RESIZE_DEBOUNCE_MS),
      map(() => ({ width: window.innerWidth, height: window.innerHeight }))
    ),
    { initialValue: { width: window.innerWidth, height: window.innerHeight } }
  );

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
  ) {}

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

  openWallet(): void {
    if (!this.walletRedirectUrl) return;
    const opened = window.open(this.walletRedirectUrl, '_blank');
    if (!opened) {
      window.location.href = this.walletRedirectUrl;
    }
  }

  chooseMethod(option: LoginOption): void {
    if (option === 'wallet') {
      this.requestWallet();
    } else {
      this.startCertificateLogin(option === 'dnie' ? 'dnie' : 'standard');
    }
  }

  changeMethod(): void {
    this.leaveWalletStep();
    this.certificateSub?.unsubscribe();
    this.certificateErrorReason.set(null);
    this.certificateSignedIn.set(null);
    this.returnUnavailable.set(false);
    this.step.set('methods');
  }

  startCertificateLogin(channel: CertificateChannel): void {
    this.certificateSub?.unsubscribe();
    this.certificateChannel.set(channel);
    this.step.set('validating');
    this.certificateSub = this.certificateLoginService.login(this.state, channel).subscribe(result => {
      if (!('redirectUri' in result)) {
        this.showCertificateFailure(result.reason);
      } else if (result.displayName) {
        this.certificateSignedIn.set(result);
        this.step.set('signed-in');
      } else {
        window.location.href = result.redirectUri;
      }
    });
  }

  continueToApplication(): void {
    const signedIn = this.certificateSignedIn();
    if (signedIn) {
      window.location.href = signedIn.redirectUri;
    }
  }

  notMe(): void {
    this.certificateSignedIn.set(null);
    this.step.set(this.hasOtherMethods() ? 'methods' : 'certificate');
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
  private buildWalletAddress(base: URL | null): string {
    if (!this.authRequest || !base) return '';
    const url = new URL(base.href);
    url.hash = '';
    let path = url.pathname;
    while (path.endsWith('/')) path = path.slice(0, -1); // linear, unlike a /\/+$/ regex
    url.pathname = `${path}/protocol/callback`;
    url.searchParams.set('authorization_request', this.authRequest);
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
        this.enterWalletStep(expires_in * 1000);
      },
      error: (err: unknown) => this.handleLoginError(err)
    });
  }

  private handleLoginError(err: unknown): void {
    if (err instanceof HttpErrorResponse && err.status === HttpStatusCode.NotFound) {
      this.expireLogin();
    } else {
      this.showError('login.error');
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
      next: ({ methods, essential_level }) => {
        if (methods.length === 0) {
          this.showError('login.error');
          return;
        }
        this.methods.set(methods);
        this.essentialLevel.set(essential_level ?? null);
        const options = this.methodOptions();
        if (options.length > 1) {
          this.step.set('methods');
        } else if (options[0] === 'wallet') {
          this.requestWallet();
        } else {
          this.step.set('certificate');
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

    this.timerSub = timer(timeoutMs).pipe(
      tap(() => this.markTimedOut()),
      switchMap(() => this.resolveReturnUrl())
    ).subscribe(returnUrl => {
      if (returnUrl) {
        this.sseSub?.unsubscribe();
        window.location.href = returnUrl;
      }
    });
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
    this.countdownPercentage = Math.min(100, (remainingMs / LOGIN_TIMEOUT_MS) * 100);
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
    this.certificateSub?.unsubscribe();
    this.clearCountdown();
  }
}

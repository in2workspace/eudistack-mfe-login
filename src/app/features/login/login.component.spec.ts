import { Component, Input } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { By, DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { BehaviorSubject, NEVER, Observable, of, Subject, throwError } from 'rxjs';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { HttpErrorResponse } from '@angular/common/http';
import { QRCodeComponent } from 'angularx-qrcode';

import { LoginComponent } from './login.component';
import { SseService, SseValidationError } from '../../core/services/sse.service';
import { LoginSessionService } from '../../core/services/login-session.service';
import { LoginMethods, LoginMethodsService } from '../../core/services/login-methods.service';
import { CertificateLoginService } from '../../core/services/certificate-login.service';
import { ThemeService } from '../../core/services/theme.service';
import { TenantService } from '../../core/services/tenant.service';
import { Theme } from '../../core/models/theme.model';
import { CustomDomainEnv } from '../../core/models/custom-domain.model';

@Component({ selector: 'qrcode', template: '', standalone: true })
class MockQRCodeComponent {
  @Input() qrdata = '';
  @Input() width = 0;
  @Input() errorCorrectionLevel = '';
  @Input() margin = 0;
  @Input() elementType = '';
}

function makeTenantService(overrides: { isCanonical?: boolean; resolvedEnv?: CustomDomainEnv | null } = {}) {
  return {
    isCanonical: jest.fn().mockReturnValue(overrides.isCanonical ?? true),
    resolvedEnv: jest.fn().mockReturnValue(overrides.resolvedEnv ?? null),
    tenant: jest.fn().mockReturnValue('dome'),
  };
}

describe('LoginComponent', () => {
  let component: LoginComponent;
  let fixture: ComponentFixture<LoginComponent>;
  let theme$: BehaviorSubject<Theme | null>;

  const baseTheme: Theme = {
    tenantDomain: 'test',
    branding: {
      name: 'Test',
      primaryColor: '#000',
      primaryContrastColor: '#fff',
      secondaryColor: '#111',
      secondaryContrastColor: '#222',
      logoUrl: null,
      faviconUrl: null
    },
    content: {
      links: [],
      footer: null,
      headerEmbedCode: null,
      footerEmbedCode: null,
      onboardingUrl: null,
      supportUrl: null,
      walletUrl: null,
      knowledgeBaseUrl: null,
    },
    i18n: { defaultLang: 'en', available: ['en'] }
  };

  function createComponent(
    queryParams: Record<string, string> = {},
    tenantOverrides: { isCanonical?: boolean; resolvedEnv?: CustomDomainEnv | null } = {},
    methods$: Observable<LoginMethods> = NEVER,
    dnieAvailable = false
  ) {
    theme$ = new BehaviorSubject<Theme | null>(baseTheme);

    TestBed.configureTestingModule({
      imports: [LoginComponent, TranslateModule.forRoot()],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              queryParamMap: convertToParamMap(queryParams)
            }
          }
        },
        {
          provide: SseService,
          useValue: { connect: jest.fn().mockReturnValue(NEVER) }
        },
        {
          provide: ThemeService,
          useValue: {
            observeTheme: () => theme$.asObservable(),
            sanitizeEmbedHtml: jest.fn().mockReturnValue(null),
          }
        },
        {
          provide: TenantService,
          useValue: makeTenantService(tenantOverrides),
        },
        {
          provide: LoginSessionService,
          useValue: { abort: jest.fn().mockReturnValue(of(null)) }
        },
        {
          provide: LoginMethodsService,
          useValue: {
            getMethods: jest.fn().mockReturnValue(methods$),
            startWallet: jest.fn().mockReturnValue(NEVER)
          }
        },
        {
          provide: CertificateLoginService,
          useValue: { login: jest.fn().mockReturnValue(NEVER), dnieAvailable: () => dnieAvailable }
        }
      ]
    }).overrideComponent(LoginComponent, {
      remove: { imports: [QRCodeComponent] },
      add: { imports: [MockQRCodeComponent] }
    });

    fixture = TestBed.createComponent(LoginComponent);
    component = fixture.componentInstance;
  }

  function startWalletMock(): jest.Mock {
    return TestBed.inject(LoginMethodsService).startWallet as jest.Mock;
  }

  // Several suites replace window.location with a bare { href } mock. Restore the real one after
  // every test: the wallet address resolves against location.origin.
  const realLocation = Object.getOwnPropertyDescriptor(window, 'location');

  afterEach(() => {
    jest.restoreAllMocks();
    fixture?.destroy();
    if (realLocation) {
      Object.defineProperty(window, 'location', realLocation);
    }
  });

  // --- Initialization ---

  describe('ngOnInit', () => {
    it('should read authRequest and state from query params', () => {
      createComponent({ authRequest: 'https://verifier.example.com/oid4vp/auth?nonce=abc', state: 's123' });
      fixture.detectChanges();

      expect(component.authRequest).toBe('https://verifier.example.com/oid4vp/auth?nonce=abc');
      expect(component.state).toBe('s123');
    });

    it('should default to empty strings when query params are missing', () => {
      createComponent({});
      fixture.detectChanges();

      expect(component.authRequest).toBe('');
      expect(component.state).toBe('');
    });

    it('should subscribe to theme', () => {
      createComponent({});
      fixture.detectChanges();

      expect(component.theme).toEqual(baseTheme);
    });

    it('should connect SSE when state is provided', () => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      fixture.detectChanges();

      const sseService = TestBed.inject(SseService);
      expect(sseService.connect).toHaveBeenCalledWith('s123');
    });

    it('should not connect SSE when state is empty', () => {
      createComponent({});
      fixture.detectChanges();

      const sseService = TestBed.inject(SseService);
      expect(sseService.connect).not.toHaveBeenCalled();
    });
  });

  describe('login steps', () => {
    it('starts on the wallet step without asking for the methods when the address carries authRequest', () => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      fixture.detectChanges();

      expect(component.step()).toBe('wallet');
      expect(TestBed.inject(LoginMethodsService).getMethods).not.toHaveBeenCalled();
      expect(fixture.debugElement.query(By.css('qrcode'))).toBeTruthy();
    });

    it('asks for the methods of the login when the address carries only state', () => {
      createComponent({ state: 's123' });
      fixture.detectChanges();

      expect(TestBed.inject(LoginMethodsService).getMethods).toHaveBeenCalledWith('s123');
    });

    it('shows the skeleton and neither the QR nor the SSE while the methods are loading', () => {
      createComponent({ state: 's123' });
      fixture.detectChanges();

      expect(component.step()).toBe('loading');
      expect(fixture.debugElement.query(By.css('.skeleton-card'))).toBeTruthy();
      expect(fixture.debugElement.query(By.css('qrcode'))).toBeNull();
      expect(TestBed.inject(SseService).connect).not.toHaveBeenCalled();
    });

    it('goes to the method selection when the login offers two or more methods', () => {
      createComponent({ state: 's123' }, {}, of({ methods: ['x509', 'wallet'] }));
      fixture.detectChanges();

      expect(component.step()).toBe('methods');
      expect(component.methods()).toEqual(['x509', 'wallet']);
      expect(component.essentialLevel()).toBeNull();
    });

    it('keeps the essential level the application requires', () => {
      createComponent(
        { state: 's123' }, {},
        of({ methods: ['x509', 'wallet'], essential_level: 'http://eidas.europa.eu/LoA/high' })
      );
      fixture.detectChanges();

      expect(component.essentialLevel()).toBe('http://eidas.europa.eu/LoA/high');
    });

    it('goes straight to the certificate when it is the only method', () => {
      createComponent({ state: 's123' }, {}, of({ methods: ['x509'] }));
      fixture.detectChanges();

      expect(component.step()).toBe('certificate');
      expect(TestBed.inject(SseService).connect).not.toHaveBeenCalled();
    });

    it('shows the error when the login offers no method', () => {
      createComponent({ state: 's123' }, {}, of({ methods: [] }));
      fixture.detectChanges();

      expect(component.step()).toBe('error');
      expect(fixture.debugElement.query(By.css('.error-card'))).toBeTruthy();
    });

    it('shows the expired session when the Verifier no longer knows the login', fakeAsync(() => {
      createComponent({ state: 's123' }, {}, throwError(() => new HttpErrorResponse({ status: 404 })));
      fixture.detectChanges();

      expect(component.step()).toBe('expired');
      expect(component.timedOut).toBe(true);
      expect(fixture.debugElement.query(By.css('.timeout-card'))).toBeTruthy();
      expect(fixture.debugElement.query(By.css('.error-card'))).toBeNull();
      tick(3000);
    }));

    it('shows the error when the methods cannot be loaded for another reason', () => {
      createComponent({ state: 's123' }, {}, throwError(() => new HttpErrorResponse({ status: 500 })));
      fixture.detectChanges();

      expect(component.step()).toBe('error');
      expect(component.errorMessage).toBe('login.error');
      expect(fixture.debugElement.query(By.css('.error-card'))).toBeTruthy();
    });

    it('asks for the wallet request straight away when the wallet is the only method', () => {
      createComponent({ state: 's123' }, {}, of({ methods: ['wallet'] }));
      startWalletMock().mockReturnValue(of({ authRequest: 'openid4vp://request', expires_in: 120 }));
      fixture.detectChanges();

      expect(startWalletMock()).toHaveBeenCalledWith('s123');
      expect(component.step()).toBe('wallet');
    });

    it('moves the wallet step to error when the SSE reports a failure', () => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      (TestBed.inject(SseService).connect as jest.Mock).mockReturnValue(throwError(() => new Error('boom')));
      fixture.detectChanges();

      expect(component.step()).toBe('error');
    });
  });

  describe('method selection', () => {
    const HIGH = 'http://eidas.europa.eu/LoA/high';
    const RP_ERROR_REDIRECT = 'https://portal.example.com/callback?error=access_denied&state=s123';

    function showSelection(essentialLevel?: string) {
      createComponent({ state: 's123' }, {}, of({ methods: ['x509', 'wallet'], essential_level: essentialLevel }));
      fixture.detectChanges();
    }

    function mockLocation() {
      Object.defineProperty(window, 'location', {
        value: { href: '' },
        writable: true,
        configurable: true
      });
    }

    function optionTitles(): string[] {
      return fixture.debugElement.queryAll(By.css('.method-option .method-title'))
        .map(el => el.nativeElement.textContent.trim());
    }

    it('lists the methods in the order the Verifier returns them', () => {
      showSelection();

      expect(optionTitles()).toEqual(['login.methods.x509.title', 'login.methods.wallet.title']);
    });

    it('does not ask for the wallet request until the wallet is chosen', () => {
      showSelection();

      expect(startWalletMock()).not.toHaveBeenCalled();
      expect(TestBed.inject(SseService).connect).not.toHaveBeenCalled();
    });

    it('shows the level notice when the application requires a level as essential', () => {
      showSelection(HIGH);

      const notice = fixture.debugElement.query(By.css('.level-notice'));
      expect(notice.nativeElement.textContent).toContain('login.methods.levelNotice.high');
    });

    it('hides the level notice when the application requires no level', () => {
      showSelection();

      expect(fixture.debugElement.query(By.css('.level-notice'))).toBeNull();
    });

    it('hides the level notice for a level that is not an eIDAS level', () => {
      showSelection('urn:example:loa:4');

      expect(fixture.debugElement.query(By.css('.level-notice'))).toBeNull();
    });

    it('creates the wallet request and shows the QR with its countdown when the wallet is chosen', () => {
      showSelection();
      startWalletMock().mockReturnValue(of({ authRequest: 'openid4vp://chosen', expires_in: 120 }));

      component.chooseMethod('wallet');
      fixture.detectChanges();

      expect(startWalletMock()).toHaveBeenCalledWith('s123');
      expect(component.step()).toBe('wallet');
      expect(component.authRequest).toBe('openid4vp://chosen');
      expect(TestBed.inject(SseService).connect).toHaveBeenCalledWith('s123');
      expect(component.waitingForVerification).toBe(true);
      expect(fixture.debugElement.query(By.css('qrcode'))).toBeTruthy();
      component.ngOnDestroy();
    });

    it('shows the skeleton while the wallet request is being created', () => {
      showSelection();
      startWalletMock().mockReturnValue(NEVER);

      component.chooseMethod('wallet');
      fixture.detectChanges();

      expect(component.step()).toBe('loading');
      expect(fixture.debugElement.query(By.css('.skeleton-card'))).toBeTruthy();
    });

    it('shows the error when the wallet request cannot be created', () => {
      showSelection();
      startWalletMock().mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409 })));

      component.chooseMethod('wallet');
      fixture.detectChanges();

      expect(component.step()).toBe('error');
      expect(fixture.debugElement.query(By.css('.error-card'))).toBeTruthy();
    });

    it('shows the expired session and returns to the application when the login expired on the selection', fakeAsync(() => {
      mockLocation();
      showSelection();
      (TestBed.inject(LoginSessionService).abort as jest.Mock).mockReturnValue(of(RP_ERROR_REDIRECT));
      startWalletMock().mockReturnValue(throwError(() => new HttpErrorResponse({ status: 404 })));

      component.chooseMethod('wallet');
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('.timeout-card'))).toBeTruthy();
      expect(fixture.debugElement.query(By.css('app-method-selection'))).toBeNull();
      expect(TestBed.inject(LoginSessionService).abort).toHaveBeenCalledWith('s123');
      expect(window.location.href).toBe('');
      expect(fixture.debugElement.query(By.css('.timeout-card')).nativeElement.textContent.trim())
        .toBe('login.timeout');

      tick(3000);
      expect(window.location.href).toBe(RP_ERROR_REDIRECT);
    }));

    it('tells the user to go back to the application when the Verifier cannot say where to return', fakeAsync(() => {
      mockLocation();
      showSelection();
      startWalletMock().mockReturnValue(throwError(() => new HttpErrorResponse({ status: 404 })));

      component.chooseMethod('wallet');
      fixture.detectChanges();

      // Already before the pause that precedes a redirect: there is nowhere to "try again".
      expect(fixture.debugElement.query(By.css('.timeout-card')).nativeElement.textContent)
        .toContain('login.timeoutReturnToApp');
      expect(fixture.debugElement.query(By.css('.timeout-card button'))).toBeNull();
      tick(3000);
      expect(window.location.href).toBe('');
    }));

    it('starts the certificate login without asking for the wallet request when the certificate is chosen', () => {
      showSelection();

      fixture.debugElement.queryAll(By.css('.method-option'))[0].nativeElement.click();

      expect(component.step()).toBe('validating');
      expect(startWalletMock()).not.toHaveBeenCalled();
    });

    it('returns to the selection from the QR, closing the SSE and the countdown', fakeAsync(() => {
      mockLocation();
      const events$ = new Subject<string>();
      showSelection();
      (TestBed.inject(SseService).connect as jest.Mock).mockReturnValue(events$.asObservable());
      startWalletMock().mockReturnValue(of({ authRequest: 'openid4vp://chosen', expires_in: 120 }));
      component.chooseMethod('wallet');
      fixture.detectChanges();

      fixture.debugElement.query(By.css('.change-method')).nativeElement.click();
      fixture.detectChanges();

      expect(component.step()).toBe('methods');
      expect(events$.observed).toBe(false);
      expect(component.waitingForVerification).toBe(false);
      tick(120_000);
      expect(TestBed.inject(LoginSessionService).abort).not.toHaveBeenCalled();
    }));

    it('starts the countdown from the time the login has left, not from the full time', fakeAsync(() => {
      showSelection();
      startWalletMock().mockReturnValue(of({ authRequest: 'openid4vp://chosen', expires_in: 60 }));

      component.chooseMethod('wallet');
      fixture.detectChanges();

      expect(component.remainingSeconds).toBe(60);
      expect(component.countdownPercentage).toBe(50);
      component.ngOnDestroy();
    }));

    it('times out when the time the login has left runs out', fakeAsync(() => {
      mockLocation();
      showSelection();
      startWalletMock().mockReturnValue(of({ authRequest: 'openid4vp://chosen', expires_in: 60 }));
      component.chooseMethod('wallet');
      fixture.detectChanges();

      tick(59_999);
      expect(component.timedOut).toBe(false);

      tick(1);
      expect(component.timedOut).toBe(true);
      expect(TestBed.inject(LoginSessionService).abort).toHaveBeenCalledWith('s123');
      tick(3000);
      component.ngOnDestroy();
    }));

    it('keeps the time already spent when returning to the wallet after changing method', fakeAsync(() => {
      showSelection();
      startWalletMock().mockReturnValue(of({ authRequest: 'openid4vp://chosen', expires_in: 120 }));
      component.chooseMethod('wallet');
      fixture.detectChanges();
      tick(60_000);
      component.changeMethod();
      startWalletMock().mockReturnValue(of({ authRequest: 'openid4vp://chosen', expires_in: 60 }));

      component.chooseMethod('wallet');
      fixture.detectChanges();

      expect(component.remainingSeconds).toBe(60);
      component.ngOnDestroy();
    }));

    it('hides «Cambiar de método» on the QR when the application offers only the wallet', () => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('.change-method'))).toBeNull();
    });

    it('returns to the application with the error redirect from the Verifier', () => {
      mockLocation();
      showSelection();
      (TestBed.inject(LoginSessionService).abort as jest.Mock).mockReturnValue(of(RP_ERROR_REDIRECT));

      fixture.debugElement.query(By.css('.back-to-application')).nativeElement.click();

      expect(TestBed.inject(LoginSessionService).abort).toHaveBeenCalledWith('s123');
      expect(window.location.href).toBe(RP_ERROR_REDIRECT);
    });

    it('tells the user to go back to the application when the Verifier does not let the login be aborted', () => {
      mockLocation();
      showSelection();

      component.backToApplication();
      fixture.detectChanges();

      expect(window.location.href).toBe('');
      expect(component.step()).toBe('expired');
      expect(component.returnUnavailable()).toBe(true);
      expect(fixture.debugElement.query(By.css('app-method-selection'))).toBeNull();
      expect(fixture.debugElement.query(By.css('.timeout-card')).nativeElement.textContent)
        .toContain('login.timeoutReturnToApp');
      expect(fixture.debugElement.query(By.css('button'))).toBeNull();
    });
  });

  describe('certificate login', () => {
    const REDIRECT = 'https://portal.example.com/cb?code=c1&state=s123';
    const RP_ERROR_REDIRECT = 'https://portal.example.com/cb?error=access_denied&state=s123';

    function mockLocation() {
      Object.defineProperty(window, 'location', {
        value: { href: '' },
        writable: true,
        configurable: true
      });
    }

    function loginMock(): jest.Mock {
      return TestBed.inject(CertificateLoginService).login as jest.Mock;
    }

    function click(selector: string) {
      fixture.debugElement.query(By.css(selector)).nativeElement.click();
      fixture.detectChanges();
    }

    function query(selector: string) {
      return fixture.debugElement.query(By.css(selector));
    }

    function texts(selector: string): string[] {
      return fixture.debugElement.queryAll(By.css(selector)).map(el => el.nativeElement.textContent.trim());
    }

    function showSelection(methods: LoginMethods['methods'] = ['x509', 'wallet'], dnieAvailable = true) {
      createComponent({ state: 's123' }, {}, of({ methods }), dnieAvailable);
      fixture.detectChanges();
    }

    function chooseOption(option: 'x509' | 'dnie') {
      const index = component.methodOptions().indexOf(option);
      fixture.debugElement.queryAll(By.css('app-method-selection .method-option'))[index].nativeElement.click();
      fixture.detectChanges();
    }

    function useCertificate(result$: Observable<unknown>, methods: LoginMethods['methods'] = ['x509', 'wallet']) {
      createComponent({ state: 's123' }, {}, of({ methods }));
      loginMock().mockReturnValue(result$);
      fixture.detectChanges();
      if (methods.length > 1) {
        chooseOption('x509');
      } else {
        click('app-certificate-step .option-standard');
      }
    }

    describe('method selection with the DNIe', () => {
      it('offers the certificate on this computer and the DNIe or chip card next to the other methods', () => {
        showSelection();

        expect(texts('app-method-selection .method-title')).toEqual([
          'login.certificate.standard.title',
          'login.certificate.dnie.title',
          'login.methods.wallet.title',
        ]);
        expect(query('app-method-selection .window-note').nativeElement.textContent).toContain('login.certificate.windowNote');
      });

      it('keeps the usual certificate method when the DNIe address is not configured', () => {
        showSelection(['x509', 'wallet'], false);

        expect(texts('app-method-selection .method-title')).toEqual([
          'login.methods.x509.title',
          'login.methods.wallet.title',
        ]);
        expect(query('app-method-selection .window-note')).toBeNull();
      });

      it('shows the selection with both certificates when the certificate is the only method', () => {
        showSelection(['x509']);

        expect(component.step()).toBe('methods');
        expect(texts('app-method-selection .method-title')).toEqual([
          'login.certificate.standard.title',
          'login.certificate.dnie.title',
        ]);
      });

      it('logs in through the DNIe address when the DNIe or chip card is chosen', () => {
        showSelection();
        loginMock().mockReturnValue(NEVER);

        chooseOption('dnie');

        expect(loginMock()).toHaveBeenCalledWith('s123', 'dnie');
        expect(component.step()).toBe('validating');
      });

      it('logs in through the usual address when the certificate on this computer is chosen', () => {
        showSelection();
        loginMock().mockReturnValue(NEVER);

        chooseOption('x509');

        expect(loginMock()).toHaveBeenCalledWith('s123', 'standard');
        expect(startWalletMock()).not.toHaveBeenCalled();
      });
    });

    describe('certificate step, when the certificate is the only method and there is no DNIe', () => {
      function showCertificateStep() {
        createComponent({ state: 's123' }, {}, of({ methods: ['x509'] }));
        fixture.detectChanges();
      }

      it('shows the certificate step without calling the certificate address yet', () => {
        showCertificateStep();

        expect(component.step()).toBe('certificate');
        expect(query('app-certificate-step')).toBeTruthy();
        expect(loginMock()).not.toHaveBeenCalled();
      });

      it('describes the option with the text under its button', () => {
        showCertificateStep();

        const id = query('app-certificate-step .certificate-option').nativeElement.getAttribute('aria-describedby');
        expect(fixture.nativeElement.querySelector(`#${id}`).textContent.trim()).toBe('login.certificate.standard.desc');
      });

      it('hides «Cambiar de método»', () => {
        showCertificateStep();

        expect(query('app-certificate-step .change-method')).toBeNull();
      });

      it('calls the certificate address and shows the waiting step when the certificate is chosen', () => {
        useCertificate(NEVER, ['x509']);

        expect(loginMock()).toHaveBeenCalledWith('s123', 'standard');
        expect(component.step()).toBe('validating');
        expect(query('app-certificate-validating')).toBeTruthy();
      });

      it('returns to the application from the certificate step', () => {
        mockLocation();
        showCertificateStep();
        (TestBed.inject(LoginSessionService).abort as jest.Mock).mockReturnValue(of(RP_ERROR_REDIRECT));

        click('app-certificate-step .back-to-application');

        expect(TestBed.inject(LoginSessionService).abort).toHaveBeenCalledWith('s123');
        expect(window.location.href).toBe(RP_ERROR_REDIRECT);
      });

      it('tells the user to go back to the application when the login cannot be aborted', () => {
        mockLocation();
        showCertificateStep();

        click('app-certificate-step .back-to-application');

        expect(window.location.href).toBe('');
        expect(query('app-certificate-step')).toBeNull();
        expect(query('.timeout-card').nativeElement.textContent).toContain('login.timeoutReturnToApp');
        expect(query('button')).toBeNull();
      });

      it('aborts the login once when «Volver a la aplicación» is clicked twice', () => {
        mockLocation();
        showCertificateStep();
        const response$ = new Subject<string | null>();
        const abort = TestBed.inject(LoginSessionService).abort as jest.Mock;
        abort.mockReturnValue(response$);

        click('app-certificate-step .back-to-application');
        click('app-certificate-step .back-to-application');
        response$.next(RP_ERROR_REDIRECT);

        expect(abort).toHaveBeenCalledTimes(1);
        expect(window.location.href).toBe(RP_ERROR_REDIRECT);
      });
    });

    describe('error', () => {
      it.each([
        'certificate_not_qualified',
        'certificate_not_natural_person',
        'certificate_representative',
        'certificate_expired',
        'certificate_revoked',
        'trust_validation_unavailable',
        'level_not_met',
        'login_not_found',
      ] as const)('shows the message of %s on the error step', reason => {
        useCertificate(of({ reason }));

        expect(component.step()).toBe('error');
        expect(query('app-certificate-error .step-text').nativeElement.textContent)
          .toContain(`login.certificate.reason.${reason}`);
        expect(query('.error-card')).toBeNull();
      });

      it('offers no retry on the error step', () => {
        useCertificate(of({ reason: 'certificate_revoked' }));

        expect(texts('app-certificate-error button')).toEqual(['login.backToApplication', 'login.changeMethod']);
      });

      it('returns to the selection from the error step, clearing the reason', () => {
        useCertificate(of({ reason: 'certificate_not_natural_person' }));

        click('app-certificate-error .primary-action');

        expect(component.step()).toBe('methods');
        expect(component.certificateErrorReason()).toBeNull();
        expect(query('app-method-selection')).toBeTruthy();
      });

      it('hides «Cambiar de método» on the error step when the certificate is the only method', () => {
        useCertificate(of({ reason: 'certificate_expired' }), ['x509']);

        expect(query('app-certificate-error .primary-action')).toBeNull();
      });

      it('offers only «Volver a la aplicación» after an internal error, because the login is already used', () => {
        useCertificate(of({ reason: 'internal_error' }));

        expect(texts('app-certificate-error button')).toEqual(['login.backToApplication']);
      });

      it('returns to the application from the error step', () => {
        mockLocation();
        useCertificate(of({ reason: 'level_not_met' }));
        (TestBed.inject(LoginSessionService).abort as jest.Mock).mockReturnValue(of(RP_ERROR_REDIRECT));

        click('app-certificate-error .back-to-application');

        expect(window.location.href).toBe(RP_ERROR_REDIRECT);
      });

      it('replaces the certificate error with the go-back message when the login cannot be aborted', () => {
        mockLocation();
        useCertificate(of({ reason: 'login_not_found' }));

        click('app-certificate-error .back-to-application');

        expect(window.location.href).toBe('');
        expect(component.step()).toBe('expired');
        expect(component.returnUnavailable()).toBe(true);
        expect(query('app-certificate-error')).toBeNull();
        expect(query('.timeout-card').nativeElement.textContent).toContain('login.timeoutReturnToApp');
        expect(query('button')).toBeNull();
      });

      it('keeps any other certificate error, without a dead way back, when the login cannot be aborted', () => {
        mockLocation();
        useCertificate(of({ reason: 'certificate_expired' }));

        click('app-certificate-error .back-to-application');

        expect(window.location.href).toBe('');
        expect(component.step()).toBe('error');
        expect(component.certificateErrorReason()).toBe('certificate_expired');
        expect(query('.timeout-card')).toBeNull();
        expect(query('app-certificate-error .return-unavailable').nativeElement.textContent)
          .toContain('login.returnUnavailable');
        expect(query('app-certificate-error .back-to-application')).toBeNull();
        expect(query('app-certificate-error .primary-action')).toBeTruthy();
      });

      it('leaves no button after an internal error when the login cannot be aborted', () => {
        mockLocation();
        useCertificate(of({ reason: 'internal_error' }));

        click('app-certificate-error .back-to-application');

        expect(query('app-certificate-error .return-unavailable')).toBeTruthy();
        expect(query('button')).toBeNull();
      });

      it('offers «Volver a la aplicación» again after changing method', () => {
        mockLocation();
        useCertificate(of({ reason: 'certificate_expired' }));
        click('app-certificate-error .back-to-application');
        (TestBed.inject(LoginSessionService).abort as jest.Mock).mockReturnValue(of(RP_ERROR_REDIRECT));

        click('app-certificate-error .primary-action');
        click('app-method-selection .back-to-application');

        expect(component.returnUnavailable()).toBe(false);
        expect(window.location.href).toBe(RP_ERROR_REDIRECT);
      });
    });

    describe('identification not completed', () => {
      function failWithoutCertificate(option: 'x509' | 'dnie', dnieAvailable = true) {
        showSelection(['x509', 'wallet'], dnieAvailable);
        loginMock().mockReturnValue(of({ reason: 'certificate_missing' }));
        chooseOption(option);
      }

      it('replaces the error screen when no certificate arrives', () => {
        failWithoutCertificate('x509');

        expect(component.step()).toBe('not-completed');
        expect(query('app-certificate-error')).toBeNull();
        expect(query('app-certificate-not-completed h1').nativeElement.textContent)
          .toContain('login.certificate.notCompleted.title');
      });

      it('offers the other option first and repeating the same one second', () => {
        failWithoutCertificate('x509');

        expect(texts('app-certificate-not-completed .retry-actions button')).toEqual([
          'login.certificate.notCompleted.try.dnie',
          'login.certificate.notCompleted.retry.standard',
        ]);
        expect(query('app-certificate-not-completed .retry-same').nativeElement.classList).toContain('secondary-action');
      });

      it('offers the certificate on this computer first when the DNIe did not complete', () => {
        failWithoutCertificate('dnie');

        expect(texts('app-certificate-not-completed .retry-actions button')).toEqual([
          'login.certificate.notCompleted.try.standard',
          'login.certificate.notCompleted.retry.dnie',
        ]);
      });

      it('tries the other option through its own address', () => {
        failWithoutCertificate('x509');
        loginMock().mockReturnValue(NEVER);

        click('app-certificate-not-completed .try-other');

        expect(loginMock()).toHaveBeenLastCalledWith('s123', 'dnie');
        expect(component.step()).toBe('validating');
      });

      it('repeats the same option', () => {
        failWithoutCertificate('dnie');
        loginMock().mockReturnValue(NEVER);

        click('app-certificate-not-completed .retry-same');

        expect(loginMock()).toHaveBeenLastCalledWith('s123', 'dnie');
      });

      it('offers only repeating, as the main action, when the DNIe address is not configured', () => {
        failWithoutCertificate('x509', false);

        expect(texts('app-certificate-not-completed .retry-actions button')).toEqual([
          'login.certificate.notCompleted.retry.standard',
        ]);
        expect(query('app-certificate-not-completed .retry-same').nativeElement.classList).toContain('primary-action');
      });

      it('returns to the application with the error redirect on «Salir»', () => {
        mockLocation();
        failWithoutCertificate('x509');
        (TestBed.inject(LoginSessionService).abort as jest.Mock).mockReturnValue(of(RP_ERROR_REDIRECT));

        click('app-certificate-not-completed .back-to-application');

        expect(TestBed.inject(LoginSessionService).abort).toHaveBeenCalledWith('s123');
        expect(window.location.href).toBe(RP_ERROR_REDIRECT);
      });

      it('focuses the title', () => {
        failWithoutCertificate('x509');

        expect(document.activeElement).toBe(query('app-certificate-not-completed h1').nativeElement);
      });
    });

    describe('signed in', () => {
      function signIn(result: Record<string, unknown> = { redirectUri: REDIRECT, displayName: 'Ana García', certificateKind: 'dnie' }) {
        mockLocation();
        showSelection();
        loginMock().mockReturnValue(of(result));
        chooseOption('dnie');
      }

      it('says who signed in, and with which certificate, before going to the application', () => {
        signIn();

        expect(component.step()).toBe('signed-in');
        expect(query('app-certificate-signed-in h1').nativeElement.textContent).toContain('login.certificate.signedIn.title');
        expect(window.location.href).toBe('');
      });

      it('says only who signed in when the kind of certificate is unknown', () => {
        signIn({ redirectUri: REDIRECT, displayName: 'Ana García' });

        expect(query('app-certificate-signed-in h1').nativeElement.textContent)
          .toContain('login.certificate.signedIn.titleWithoutKind');
      });

      it('goes straight to the application with the code when the Verifier does not say who signed in', () => {
        signIn({ redirectUri: REDIRECT });

        expect(window.location.href).toBe(REDIRECT);
      });

      it('goes to the application with the code on «Continuar»', () => {
        signIn();

        click('app-certificate-signed-in .continue');

        expect(window.location.href).toBe(REDIRECT);
      });

      it('returns to the method selection without going to the application on «No soy yo»', () => {
        signIn();

        click('app-certificate-signed-in .not-me');

        expect(window.location.href).toBe('');
        expect(component.step()).toBe('methods');
        expect(component.certificateSignedIn()).toBeNull();
        expect(query('app-method-selection')).toBeTruthy();
      });

      it('returns to the certificate step on «No soy yo» when the certificate is the only method', () => {
        mockLocation();
        useCertificate(of({ redirectUri: REDIRECT, displayName: 'Ana García' }), ['x509']);

        click('app-certificate-signed-in .not-me');

        expect(component.step()).toBe('certificate');
      });

      it('focuses the title', () => {
        signIn();

        expect(document.activeElement).toBe(query('app-certificate-signed-in h1').nativeElement);
      });
    });

    it('cancels the certificate call when the component is destroyed', () => {
      const pending = new Subject<never>();
      useCertificate(pending.asObservable());

      component.ngOnDestroy();

      expect(pending.observed).toBe(false);
    });
  });

  // --- walletRedirectUrl ---

  describe('walletRedirectUrl', () => {
    it('non-canonical without resolvedEnv: returns empty string', () => {
      createComponent(
        { authRequest: 'https://verifier.example.com/oid4vp/auth?nonce=abc' },
        { isCanonical: false, resolvedEnv: null }
      );
      fixture.detectChanges();

      expect(component.walletRedirectUrl).toBe('');
    });

    it('should return empty string when authRequest is empty', () => {
      createComponent({});
      fixture.detectChanges();

      expect(component.walletRedirectUrl).toBe('');
    });

    it('canonical: builds wallet URL using /wallet of the login origin', () => {
      createComponent(
        { authRequest: 'https://verifier.example.com/oid4vp/auth?nonce=abc&state=s1' },
        { isCanonical: true }
      );
      fixture.detectChanges();

      const expected = `${window.location.origin}/wallet/protocol/callback?authorization_request=` +
        encodeURIComponent('https://verifier.example.com/oid4vp/auth?nonce=abc&state=s1');
      expect(component.walletRedirectUrl).toBe(expected);
    });

    it('non-canonical: builds wallet URL from resolvedEnv.wallet', () => {
      const envConfig: CustomDomainEnv = {
        issuer: 'https://dome.stg.eudistack.net/issuer',
        verifier: 'https://dome.stg.eudistack.net/verifier',
        wallet: 'https://wallet.example.com',
      };
      createComponent(
        { authRequest: 'https://verifier.example.com/oid4vp/auth?nonce=abc&state=s1' },
        { isCanonical: false, resolvedEnv: envConfig }
      );
      fixture.detectChanges();

      const expected = 'https://wallet.example.com/protocol/callback?authorization_request=' +
        encodeURIComponent('https://verifier.example.com/oid4vp/auth?nonce=abc&state=s1');
      expect(component.walletRedirectUrl).toBe(expected);
    });

    it('should strip trailing slashes from wallet base URL', () => {
      const envConfig: CustomDomainEnv = {
        issuer: 'https://dome.stg.eudistack.net/issuer',
        verifier: 'https://dome.stg.eudistack.net/verifier',
        wallet: 'https://wallet.example.com/',
      };
      createComponent(
        { authRequest: 'https://verifier.example.com/path?q=1' },
        { isCanonical: false, resolvedEnv: envConfig }
      );
      fixture.detectChanges();

      const expected = 'https://wallet.example.com/protocol/callback?authorization_request=' +
        encodeURIComponent('https://verifier.example.com/path?q=1');
      expect(component.walletRedirectUrl).toBe(expected);
    });

    it('should encode special characters in authRequest', () => {
      createComponent({ authRequest: 'not-a-url' }, { isCanonical: true });
      fixture.detectChanges();

      const expected = `${window.location.origin}/wallet/protocol/callback?authorization_request=` +
        encodeURIComponent('not-a-url');
      expect(component.walletRedirectUrl).toBe(expected);
    });
  });

  // --- qrData (QR readable by the phone camera) ---

  describe('qrData (EUD-388)', () => {
    const AUTH_REQUEST = 'openid4vp://?client_id=x509_hash%3Aabc&request_uri=https%3A%2F%2Fsandbox.example.com%2Fverifier%2Foid4vp%2Fauth-request%2Fr1';
    const CUSTOM_ENV: CustomDomainEnv = {
      issuer: 'https://cgcom.example.com/issuer',
      verifier: 'https://cgcom.example.com/verifier',
      wallet: 'https://wallet.cgcom.example.com',
    };

    const LOGIN_ORIGIN = 'https://sandbox.dev.eudistack.net';
    let originalLocation: PropertyDescriptor | undefined;

    beforeEach(() => {
      // Other suites replace window.location with { href } only: pin the login page origin here.
      originalLocation = Object.getOwnPropertyDescriptor(window, 'location');
      Object.defineProperty(window, 'location', {
        value: { href: `${LOGIN_ORIGIN}/login`, origin: LOGIN_ORIGIN },
        writable: true,
        configurable: true
      });
    });

    afterEach(() => {
      if (originalLocation) {
        Object.defineProperty(window, 'location', originalLocation);
      }
    });

    function qrdata(): string {
      return fixture.debugElement.query(By.css('qrcode')).componentInstance.qrdata;
    }

    it('AC-01: the QR carries the tenant wallet address with the request encoded', () => {
      createComponent({ authRequest: AUTH_REQUEST, state: 's1' }, { isCanonical: false, resolvedEnv: CUSTOM_ENV });
      fixture.detectChanges();

      expect(qrdata()).toBe(
        `https://wallet.cgcom.example.com/protocol/callback?authorization_request=${encodeURIComponent(AUTH_REQUEST)}`
      );
      expect(new URL(qrdata()).searchParams.get('authorization_request')).toBe(AUTH_REQUEST);
      component.ngOnDestroy();
    });

    it('AC-01: the QR and the same-device button carry the same address', () => {
      createComponent({ authRequest: AUTH_REQUEST, state: 's1' }, { isCanonical: false, resolvedEnv: CUSTOM_ENV });
      fixture.detectChanges();

      expect(qrdata()).toBe(component.walletRedirectUrl);
      component.ngOnDestroy();
    });

    it('AC-06: on the canonical tenant the QR carries the absolute address (login origin + /wallet)', () => {
      createComponent({ authRequest: AUTH_REQUEST, state: 's1' }, { isCanonical: true });
      fixture.detectChanges();

      expect(qrdata()).toBe(
        `https://sandbox.dev.eudistack.net/wallet/protocol/callback?authorization_request=${encodeURIComponent(AUTH_REQUEST)}`
      );
      component.ngOnDestroy();
    });

    it('AC-06: on the canonical tenant the same-device button opens the same absolute address', () => {
      createComponent({ authRequest: AUTH_REQUEST, state: 's1' }, { isCanonical: true });
      fixture.detectChanges();

      expect(component.walletRedirectUrl).toBe(`https://sandbox.dev.eudistack.net/wallet/protocol/callback?authorization_request=${encodeURIComponent(AUTH_REQUEST)}`);
      component.ngOnDestroy();
    });

    it('EC-01: does not double the slash of a wallet address ending with /', () => {
      createComponent(
        { authRequest: AUTH_REQUEST, state: 's1' },
        { isCanonical: false, resolvedEnv: { ...CUSTOM_ENV, wallet: 'https://wallet.cgcom.example.com/app//' } }
      );
      fixture.detectChanges();

      expect(qrdata()).toBe(
        `https://wallet.cgcom.example.com/app/protocol/callback?authorization_request=${encodeURIComponent(AUTH_REQUEST)}`
      );
      component.ngOnDestroy();
    });

    it('EC-02: after choosing the wallet method the QR carries the new request', () => {
      createComponent({ state: 's1' }, { isCanonical: false, resolvedEnv: CUSTOM_ENV }, of({ methods: ['x509', 'wallet'] }));
      fixture.detectChanges();
      startWalletMock().mockReturnValue(of({ authRequest: AUTH_REQUEST, expires_in: 120 }));

      component.chooseMethod('wallet');
      fixture.detectChanges();

      expect(qrdata()).toBe(
        `https://wallet.cgcom.example.com/protocol/callback?authorization_request=${encodeURIComponent(AUTH_REQUEST)}`
      );
      component.ngOnDestroy();
    });

    it('EC-01: a query or fragment in the wallet address does not swallow the request', () => {
      createComponent(
        { authRequest: AUTH_REQUEST, state: 's1' },
        { isCanonical: false, resolvedEnv: { ...CUSTOM_ENV, wallet: 'https://wallet.cgcom.example.com/app/?lang=es#home' } }
      );
      fixture.detectChanges();

      const url = new URL(qrdata());
      expect(url.origin + url.pathname).toBe('https://wallet.cgcom.example.com/app/protocol/callback');
      expect(url.searchParams.get('authorization_request')).toBe(AUTH_REQUEST);
      expect(url.searchParams.get('lang')).toBe('es');
      expect(url.hash).toBe('');
      component.ngOnDestroy();
    });

    it.each([
      ['an empty address', ''],
      ['an http: address', 'http://wallet.cgcom.example.com'],
      ['an address without scheme', 'wallet.cgcom.example.com'],
      ['an address that is not a URL', 'https://['],
    ])('ES-01: with %s the QR keeps the openid4vp:// request and there is no button', (_case, wallet) => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      createComponent({ authRequest: AUTH_REQUEST, state: 's1' }, { isCanonical: false, resolvedEnv: { ...CUSTOM_ENV, wallet } });
      fixture.detectChanges();

      expect(qrdata()).toBe(AUTH_REQUEST);
      expect(component.walletRedirectUrl).toBe('');
      expect(fixture.debugElement.query(By.css('.wallet-cta'))).toBeNull();
      // An empty address means "no wallet"; anything else configured but unusable is reported once.
      expect(warn).toHaveBeenCalledTimes(wallet ? 1 : 0);
      component.ngOnDestroy();
    });

    it('ES-01: without a wallet for the tenant the QR keeps the openid4vp:// request', () => {
      createComponent({ authRequest: AUTH_REQUEST, state: 's1' }, { isCanonical: false, resolvedEnv: null });
      fixture.detectChanges();

      expect(qrdata()).toBe(AUTH_REQUEST);
      expect(fixture.debugElement.query(By.css('.wallet-cta'))).toBeNull();
      component.ngOnDestroy();
    });

    it('ES-02: without a request no wallet address is built', () => {
      createComponent({}, { isCanonical: false, resolvedEnv: CUSTOM_ENV });

      expect(component.qrData).toBe('');
      expect(component.walletRedirectUrl).toBe('');
    });

    it('AC-05: the access code copied is still the openid4vp:// request', () => {
      Object.assign(navigator, { clipboard: { writeText: jest.fn().mockResolvedValue(undefined) } });
      createComponent({ authRequest: AUTH_REQUEST, state: 's1' }, { isCanonical: false, resolvedEnv: CUSTOM_ENV });
      fixture.detectChanges();

      component.copyAuthRequest();

      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(AUTH_REQUEST);
      component.ngOnDestroy();
    });
  });

  // --- copyAuthRequest ---

  describe('copyAuthRequest', () => {
    beforeEach(() => {
      Object.assign(navigator, {
        clipboard: { writeText: jest.fn().mockResolvedValue(undefined) }
      });
    });

    it('should copy authRequest to clipboard', () => {
      createComponent({ authRequest: 'https://verifier.example.com/oid4vp/auth?nonce=abc' });
      fixture.detectChanges();

      component.copyAuthRequest();

      expect(navigator.clipboard.writeText).toHaveBeenCalledWith('https://verifier.example.com/oid4vp/auth?nonce=abc');
    });

    it('should set copied to true then false after 2 seconds', fakeAsync(() => {
      createComponent({ authRequest: 'https://verifier.example.com/oid4vp/auth?nonce=abc' });
      fixture.detectChanges();

      component.copyAuthRequest();
      tick();
      expect(component.copied).toBe(true);

      tick(2000);
      expect(component.copied).toBe(false);
    }));

    it('should not call clipboard when authRequest is empty', () => {
      createComponent({});
      fixture.detectChanges();

      component.copyAuthRequest();

      expect(navigator.clipboard.writeText).not.toHaveBeenCalled();
    });

    it('should handle a rejected clipboard write instead of leaving it unhandled', fakeAsync(() => {
      Object.assign(navigator, {
        clipboard: { writeText: jest.fn().mockRejectedValue(new Error('NotAllowedError')) }
      });
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      createComponent({ authRequest: 'https://verifier.example.com/oid4vp/auth?nonce=abc' });
      fixture.detectChanges();

      component.copyAuthRequest();
      tick();

      expect(component.copied).toBe(false);
      expect(warn).toHaveBeenCalled();

      warn.mockRestore();
    }));
  });

  // --- openWallet ---

  describe('openWallet', () => {
    it('should open wallet in new tab when walletRedirectUrl is available', () => {
      createComponent(
        { authRequest: 'https://verifier.example.com/oid4vp/auth?nonce=abc' },
        { isCanonical: true }
      );
      fixture.detectChanges();

      const mockWindow = {} as Window;
      jest.spyOn(window, 'open').mockReturnValue(mockWindow);

      component.openWallet();

      const expectedUrl = `${window.location.origin}/wallet/protocol/callback?authorization_request=` +
        encodeURIComponent('https://verifier.example.com/oid4vp/auth?nonce=abc');
      expect(window.open).toHaveBeenCalledWith(expectedUrl, '_blank');
    });

    it('should not throw when popup is blocked (fallback to redirect)', () => {
      createComponent(
        { authRequest: 'https://verifier.example.com/oid4vp/auth?nonce=abc' },
        { isCanonical: true }
      );
      fixture.detectChanges();

      jest.spyOn(window, 'open').mockReturnValue(null);

      expect(() => component.openWallet()).not.toThrow();
      expect(window.open).toHaveBeenCalled();
    });

    it('should do nothing when walletRedirectUrl is empty', () => {
      createComponent({});
      fixture.detectChanges();

      jest.spyOn(window, 'open');

      component.openWallet();

      expect(window.open).not.toHaveBeenCalled();
    });
  });

  // --- Template rendering ---

  describe('fluid QR sizing', () => {
    function withViewport(width: number, height: number = 1600): void {
      Object.defineProperty(window, 'innerWidth', { value: width, writable: true, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: height, writable: true, configurable: true });
    }

    const originalWidth = window.innerWidth;
    const originalHeight = window.innerHeight;

    afterEach(() => {
      withViewport(originalWidth, originalHeight);
    });

    const pinnedQrSizes: Array<[string, number, number]> = [
      ['at its floor on a 1920px FHD monitor', 1920, 240],
      ['at its floor on anything narrower than 1920px', 1440, 240],
      ['at its ceiling on ultrawide viewports', 3840, 300],
    ];

    it.each(pinnedQrSizes)('should keep the QR %s', (_scenario, viewportWidth, expectedSize) => {
      withViewport(viewportWidth);
      createComponent({ authRequest: 'abc' });

      expect(component.qrSize()).toBe(expectedSize);
    });

    it('should grow the QR only above 1920px', () => {
      withViewport(2560);
      createComponent({ authRequest: 'abc' });

      expect(component.qrSize()).toBeGreaterThan(240);
      expect(component.qrSize()).toBeLessThan(300);
    });

    it('should hold the QR back on a wide but short screen', fakeAsync(() => {
      withViewport(3440, 900);
      createComponent({ authRequest: 'abc' });
      const onShortScreen = component.qrSize();

      withViewport(3440, 1600);
      window.dispatchEvent(new Event('resize'));
      tick(200);

      expect(onShortScreen).toBeLessThan(component.qrSize());
    }));

    it('should never let the content outgrow the available height', () => {
      withViewport(3840, 800);
      createComponent({ authRequest: 'abc' });

      expect(component.contentWidth()).toBeLessThan(1180);
    });

    it('should track the viewport when the window is resized', fakeAsync(() => {
      withViewport(2200);
      createComponent({ authRequest: 'abc' });
      const initialSize = component.qrSize();

      withViewport(3000);
      window.dispatchEvent(new Event('resize'));
      tick(200);

      expect(component.qrSize()).toBeGreaterThan(initialSize);
    }));
  });

  describe('template', () => {
    it('should show the QR code', () => {
      createComponent({ authRequest: 'https://verifier.example.com/oid4vp/auth?nonce=abc' });
      fixture.detectChanges();

      const qrFrame = fixture.nativeElement.querySelector('.qr-frame');
      expect(qrFrame).toBeTruthy();
    });

    it('should render the QR with scanner-friendly settings', () => {
      // Absolute wallet address, so the QR content does not depend on window.location.
      createComponent(
        { authRequest: 'openid4vp://?request_uri=r1' },
        { isCanonical: false, resolvedEnv: { issuer: '', verifier: '', wallet: 'https://wallet.example.com' } }
      );
      fixture.detectChanges();

      const mockQr = fixture.debugElement.query(By.directive(MockQRCodeComponent))?.componentInstance as MockQRCodeComponent;

      expect(mockQr.qrdata).toBe('https://wallet.example.com/protocol/callback?authorization_request=openid4vp%3A%2F%2F%3Frequest_uri%3Dr1');
      expect(mockQr.errorCorrectionLevel).toBe('L');
      expect(mockQr.margin).toBe(1);
      expect(mockQr.elementType).toBe('svg');
    });

    it('should drive the QR width from the component rather than from CSS', () => {
      createComponent({ authRequest: 'https://verifier.example.com/oid4vp/auth?nonce=abc' });
      fixture.detectChanges();

      const mockQr = fixture.debugElement.query(By.directive(MockQRCodeComponent))?.componentInstance as MockQRCodeComponent;

      expect(mockQr.width).toBe(component.qrSize());
    });

    it('should reserve enough column width for the QR plus its frame', () => {
      createComponent({ authRequest: 'https://verifier.example.com/oid4vp/auth?nonce=abc' });
      fixture.detectChanges();

      const accessColumn = fixture.nativeElement.querySelector('.access-column') as HTMLElement;

      expect(component.accessColumnMinWidth()).toBeGreaterThan(component.qrSize());
      expect(accessColumn.style.minWidth).toBe(`${component.accessColumnMinWidth()}px`);
    });

    it('should compose the contextual title from branding.name', () => {
      createComponent({ authRequest: 'https://verifier.example.com/oid4vp/auth?nonce=abc' });
      const translate = TestBed.inject(TranslateService);
      translate.setTranslation('en', { 'login.title': 'Sign in to {{name}}' });
      translate.use('en');
      theme$.next({ ...baseTheme, branding: { ...baseTheme.branding, name: 'Acme Corp' } });
      fixture.detectChanges();

      const title = fixture.nativeElement.querySelector('.signin-title');
      expect(title?.textContent).toContain('Sign in to Acme Corp');
    });

    it('should render the mobile instruction text (toggled with the QR via CSS)', () => {
      createComponent({ authRequest: 'https://verifier.example.com/oid4vp/auth?nonce=abc' });
      fixture.detectChanges();

      const mobileInstruction = fixture.nativeElement.querySelector('.mobile-instruction');
      expect(mobileInstruction).toBeTruthy();
    });

    it('should show the copy button', () => {
      createComponent({ authRequest: 'https://verifier.example.com/oid4vp/auth?nonce=abc' });
      fixture.detectChanges();

      const copyButton = fixture.nativeElement.querySelector('.copy-button');
      expect(copyButton).toBeTruthy();
    });

    it('should show the wallet CTA when walletUrl is configured', () => {
      createComponent({ authRequest: 'https://verifier.example.com/oid4vp/auth?nonce=abc' });
      theme$.next({ ...baseTheme, content: { ...baseTheme.content, walletUrl: 'https://wallet.example.com' } });
      fixture.detectChanges();

      const cta = fixture.nativeElement.querySelector('.wallet-cta');
      expect(cta).toBeTruthy();
    });

    it('should hide the wallet CTA when the wallet URL cannot be resolved (non-canonical, no resolvedEnv)', () => {
      createComponent(
        { authRequest: 'https://verifier.example.com/oid4vp/auth?nonce=abc' },
        { isCanonical: false, resolvedEnv: null }
      );
      fixture.detectChanges();

      const cta = fixture.nativeElement.querySelector('.wallet-cta');
      expect(cta).toBeNull();
    });

    it('should not show the login card when timed out', () => {
      createComponent({ authRequest: 'https://verifier.example.com/oid4vp/auth?nonce=abc' });
      fixture.detectChanges();

      component.timedOut = true;
      fixture.detectChanges();

      const loginCard = fixture.nativeElement.querySelector('.login-card');
      const timeoutCard = fixture.nativeElement.querySelector('.timeout-card');

      expect(loginCard).toBeNull();
      expect(timeoutCard).toBeTruthy();
    });
  });

  // --- Countdown ---

  describe('countdown', () => {
    it('should initialize remainingSeconds to 120', () => {
      createComponent({});
      fixture.detectChanges();

      expect(component.remainingSeconds).toBe(120);
    });

    it('should initialize countdownPercentage to 100', () => {
      createComponent({});
      fixture.detectChanges();

      expect(component.countdownPercentage).toBe(100);
    });

    it('should decrement remainingSeconds when state is provided', fakeAsync(() => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      fixture.detectChanges();

      tick(3000);
      expect(component.remainingSeconds).toBe(117);
      expect(component.countdownPercentage).toBeCloseTo(97.5, 1);

      component.ngOnDestroy();
    }));

    // Regression guard: the countdown used to decrement by exactly 1 per
    // setInterval firing. Ticking through the 30-seconds-remaining mark
    // (90s elapsed of the 120s window) must land on the exact wall-clock
    // value, not drift from missed/coalesced ticks.
    it('should be exactly 30 seconds remaining after 90 of the 120 seconds elapse', fakeAsync(() => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      fixture.detectChanges();

      tick(90_000);
      expect(component.remainingSeconds).toBe(30);
      expect(component.countdownPercentage).toBeCloseTo(25, 1);

      component.ngOnDestroy();
    }));

    // Regression guard (EUDIStack bug: countdown bar frozen at "30 seconds
    // remaining"). A tick-counting countdown ("remainingSeconds - 1" per
    // setInterval firing) silently stalls whenever the browser throttles or
    // delays timers in a backgrounded/hidden tab — exactly what happens
    // while the user looks away from this device to scan the QR with their
    // wallet. The countdown must instead be derived from wall-clock time, so
    // a single late/throttled tick still reflects the real elapsed time.
    it('should reflect real elapsed time even when the interval is throttled and fires only once after a long gap', () => {
      let now = 1_700_000_000_000;
      jest.spyOn(Date, 'now').mockImplementation(() => now);

      // Note: rxjs' timer(LOGIN_TIMEOUT_MS) also happens to schedule itself via
      // setInterval (with a 120000ms delay) — only capture the countdown's own
      // 1000ms tick, not that unrelated one.
      let intervalCallback: () => void = () => undefined;
      jest.spyOn(window, 'setInterval').mockImplementation(((cb: () => void, ms?: number) => {
        if (ms === 1000) {
          intervalCallback = cb;
        }
        return 1 as unknown as ReturnType<typeof setInterval>;
      }) as unknown as typeof setInterval);
      jest.spyOn(window, 'clearInterval').mockImplementation(() => undefined);

      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      fixture.detectChanges();

      expect(component.remainingSeconds).toBe(120);

      // 90 real seconds pass while the tab is backgrounded, but the
      // browser only lets the interval fire ONCE instead of 90 times.
      now += 90_000;
      intervalCallback();

      expect(component.remainingSeconds).toBe(30);
      expect(component.countdownPercentage).toBeCloseTo(25, 1);

      component.ngOnDestroy();
      jest.restoreAllMocks();
    });

    it('should recompute the remaining time immediately on visibilitychange, without waiting for the next tick', () => {
      let now = 1_700_000_000_000;
      jest.spyOn(Date, 'now').mockImplementation(() => now);
      jest.spyOn(window, 'setInterval').mockImplementation((() => 1) as unknown as typeof setInterval);
      jest.spyOn(window, 'clearInterval').mockImplementation(() => undefined);

      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      fixture.detectChanges();

      expect(component.remainingSeconds).toBe(120);

      now += 45_000;
      document.dispatchEvent(new Event('visibilitychange'));

      expect(component.remainingSeconds).toBe(75);

      component.ngOnDestroy();
      jest.restoreAllMocks();
    });

    it('should not clear the interval before remainingSeconds reaches 0, absent success/error/timeout', fakeAsync(() => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      fixture.detectChanges();

      tick(119_000);
      expect(component.remainingSeconds).toBe(1);
      expect(component.waitingForVerification).toBe(true);
      expect(component.timedOut).toBe(false);
      expect(component.errorMessage).toBe('');

      component.ngOnDestroy();
    }));

    it('should remove the visibilitychange listener when the countdown is cleared on destroy', () => {
      const removeSpy = jest.spyOn(document, 'removeEventListener');

      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      fixture.detectChanges();

      component.ngOnDestroy();

      expect(removeSpy).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
      removeSpy.mockRestore();
    });
  });

  // --- Timeout redirect ---

  describe('timeout redirect', () => {
    it('should set timedOut to true and stop waiting after 120 seconds', fakeAsync(() => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      fixture.detectChanges();

      tick(120_000);

      expect(component.timedOut).toBe(true);
      expect(component.waitingForVerification).toBe(false);

      component.ngOnDestroy();
      tick(3000);
    }));

    function mockLocation() {
      Object.defineProperty(window, 'location', {
        value: { href: '' },
        writable: true,
        configurable: true
      });
    }

    function abortMock(): jest.Mock {
      return TestBed.inject(LoginSessionService).abort as jest.Mock;
    }

    const RP_ERROR_REDIRECT =
      'https://marketplace.dome.example/callback?error=access_denied&error_description=login_timeout&state=s123';

    it('aborts the login at the Verifier with the state when the timeout elapses', fakeAsync(() => {
      mockLocation();
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      fixture.detectChanges();

      tick(119_999);
      expect(abortMock()).not.toHaveBeenCalled();

      tick(1);
      expect(abortMock()).toHaveBeenCalledWith('s123');

      tick(3000);
      component.ngOnDestroy();
    }));

    it('redirects to the client application returned by the Verifier 3 seconds after timeout', fakeAsync(() => {
      mockLocation();
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      abortMock().mockReturnValue(of(RP_ERROR_REDIRECT));
      fixture.detectChanges();

      tick(120_000 + 2999);
      expect(window.location.href).toBe('');

      tick(1);
      expect(window.location.href).toBe(RP_ERROR_REDIRECT);

      component.ngOnDestroy();
    }));

    it('waits for a slow Verifier response before redirecting', fakeAsync(() => {
      mockLocation();
      const response$ = new Subject<string | null>();
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      abortMock().mockReturnValue(response$);
      fixture.detectChanges();

      tick(120_000 + 5000);
      expect(window.location.href).toBe('');

      response$.next(RP_ERROR_REDIRECT);
      response$.complete();
      expect(window.location.href).toBe(RP_ERROR_REDIRECT);

      component.ngOnDestroy();
    }));

    it('never falls back to the Issuer: stays on the expired screen when the origin is unknown', fakeAsync(() => {
      mockLocation();
      const envConfig: CustomDomainEnv = {
        issuer: 'https://dome.stg.eudistack.net/issuer',
        verifier: 'https://dome.stg.eudistack.net/verifier',
        wallet: 'https://wallet.dome.eu',
      };
      createComponent({ authRequest: 'openid4vp://request', state: 's123' }, { isCanonical: false, resolvedEnv: envConfig });
      abortMock().mockReturnValue(of(null));
      fixture.detectChanges();

      tick(120_000 + 10_000);
      fixture.detectChanges();

      expect(window.location.href).toBe('');
      expect(component.timedOut).toBe(true);
      expect(component.returnUnavailable()).toBe(true);
      expect(fixture.nativeElement.querySelector('.timeout-card').textContent).toContain('login.timeoutReturnToApp');

      component.ngOnDestroy();
    }));

    it('cancels the pending redirect when the component is destroyed', fakeAsync(() => {
      mockLocation();
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      abortMock().mockReturnValue(of(RP_ERROR_REDIRECT));
      fixture.detectChanges();

      tick(120_000 + 1000);
      component.ngOnDestroy();
      tick(2000);

      expect(window.location.href).toBe('');
    }));

    it('should not redirect before timeout elapses', fakeAsync(() => {
      Object.defineProperty(window, 'location', {
        value: { href: '' },
        writable: true,
        configurable: true
      });

      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      fixture.detectChanges();

      tick(119_999);

      expect(component.timedOut).toBe(false);
      expect(window.location.href).toBe('');

      component.ngOnDestroy();
    }));

    // --- Wallet completing the login right at the timeout ---

    const RP_SUCCESS_REDIRECT = 'https://marketplace.dome.example/callback?code=abc&state=s123';

    function mockSse(): { events$: Subject<string>; isOpen: () => boolean } {
      const events$ = new Subject<string>();
      let open = false;
      (TestBed.inject(SseService).connect as jest.Mock).mockReturnValue(
        new Observable<string>(subscriber => {
          open = true;
          const sub = events$.subscribe(subscriber);
          return () => { open = false; sub.unsubscribe(); };
        })
      );
      return { events$, isOpen: () => open };
    }

    it('keeps the SSE open while aborting and closes it once the Verifier returns the error redirect', fakeAsync(() => {
      mockLocation();
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      const sse = mockSse();
      abortMock().mockReturnValue(of(RP_ERROR_REDIRECT));
      fixture.detectChanges();

      tick(120_000);
      expect(sse.isOpen()).toBe(true);

      tick(3000);
      expect(sse.isOpen()).toBe(false);
      expect(window.location.href).toBe(RP_ERROR_REDIRECT);

      component.ngOnDestroy();
    }));

    it('lets a login completed while the abort is in flight win over the error redirect', fakeAsync(() => {
      mockLocation();
      const abortResponse$ = new Subject<string | null>();
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      const sse = mockSse();
      abortMock().mockReturnValue(abortResponse$);
      fixture.detectChanges();

      tick(120_000 + 1000);
      sse.events$.next(RP_SUCCESS_REDIRECT);
      fixture.detectChanges();

      expect(component.timedOut).toBe(false);
      expect(component.showSuccess).toBe(true);

      abortResponse$.next(RP_ERROR_REDIRECT);
      abortResponse$.complete();
      tick(5000);

      expect(window.location.href).toBe(RP_SUCCESS_REDIRECT);

      component.ngOnDestroy();
    }));

    it('keeps listening when the abort finds no pending login, so a login completing late still redirects', fakeAsync(() => {
      mockLocation();
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      const sse = mockSse();
      abortMock().mockReturnValue(of(null));
      fixture.detectChanges();

      tick(120_000 + 3000 + 15_000);
      expect(sse.isOpen()).toBe(true);
      expect(component.timedOut).toBe(true);

      sse.events$.next(RP_SUCCESS_REDIRECT);
      tick(800);

      expect(window.location.href).toBe(RP_SUCCESS_REDIRECT);

      component.ngOnDestroy();
    }));

    it('stays on the expired screen, without an error, when the Verifier closes the SSE after the timeout', fakeAsync(() => {
      mockLocation();
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      const sse = mockSse();
      abortMock().mockReturnValue(of(null));
      fixture.detectChanges();

      tick(120_000 + 5000);
      sse.events$.error(new Error('SSE connection failed'));
      fixture.detectChanges();

      expect(component.errorMessage).toBe('');
      expect(component.timedOut).toBe(true);
      expect(fixture.nativeElement.querySelector('.timeout-card')).toBeTruthy();

      component.ngOnDestroy();
    }));
  });

  // --- SSE errors ---

  describe('SSE errors', () => {
    it('should show the revoked-credential message on CREDENTIAL_REVOKED', () => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      (TestBed.inject(SseService).connect as jest.Mock).mockReturnValue(
        throwError(() => new SseValidationError('CREDENTIAL_REVOKED', 'revoked'))
      );

      fixture.detectChanges();

      expect(component.errorMessage).toBe('login.errorCredentialRevoked');
      expect(component.waitingForVerification).toBe(false);
    });

    it('should show the level message on LEVEL_NOT_MET', () => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      (TestBed.inject(SseService).connect as jest.Mock).mockReturnValue(
        throwError(() => new SseValidationError('LEVEL_NOT_MET', 'level'))
      );

      fixture.detectChanges();

      expect(component.errorMessage).toBe('login.errorLevelNotMet');
      expect(component.waitingForVerification).toBe(false);
    });

    it('should keep the generic message for other validation codes', () => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      (TestBed.inject(SseService).connect as jest.Mock).mockReturnValue(
        throwError(() => new SseValidationError('SIGNATURE_INVALID', 'bad'))
      );

      fixture.detectChanges();

      expect(component.errorMessage).toBe('login.error');
    });

    it('should keep the generic message on connection failure', () => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      (TestBed.inject(SseService).connect as jest.Mock).mockReturnValue(
        throwError(() => new Error('SSE connection failed'))
      );

      fixture.detectChanges();

      expect(component.errorMessage).toBe('login.error');
    });
  });

  // --- Success state ---

  describe('showSuccess', () => {
    it('should default to false', () => {
      createComponent({});
      fixture.detectChanges();

      expect(component.showSuccess).toBe(false);
    });
  });

  // --- Skeleton ---

  describe('skeleton loader', () => {
    it('should show skeleton when theme is null', () => {
      createComponent({});
      // Do not call detectChanges yet so theme stays null
      theme$.next(null);
      fixture.detectChanges();

      const skeleton = fixture.nativeElement.querySelector('.skeleton-card');
      expect(skeleton).toBeTruthy();
    });

    it('should hide skeleton when theme is loaded', () => {
      createComponent({});
      fixture.detectChanges();

      const skeleton = fixture.nativeElement.querySelector('.skeleton-card');
      expect(skeleton).toBeNull();
    });
  });

  // --- Cleanup ---

  describe('ngOnDestroy', () => {
    it('should not throw when destroying component', () => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      fixture.detectChanges();

      expect(() => component.ngOnDestroy()).not.toThrow();
    });

    it('should clear countdown interval on destroy', fakeAsync(() => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      fixture.detectChanges();

      tick(2000);
      component.ngOnDestroy();

      // After destroy, remainingSeconds should stop changing
      const secondsAtDestroy = component.remainingSeconds;
      tick(3000);
      expect(component.remainingSeconds).toBe(secondsAtDestroy);
    }));
  });

  // --- Embedded footer conditional render (EUDISTACK-606 AC-01 / AC-02 / EC-01 / EC-04) ---

  describe('embedded footer conditional render (EUDISTACK-606)', () => {
    let localTheme$: BehaviorSubject<Theme | null>;
    let localFixture: ComponentFixture<LoginComponent>;

    function buildFooterTestBed(sanitizeEmbedHtmlImpl: jest.Mock) {
      localTheme$ = new BehaviorSubject<Theme | null>(baseTheme);
      TestBed.configureTestingModule({
        imports: [LoginComponent, TranslateModule.forRoot()],
        providers: [
          {
            provide: ActivatedRoute,
            useValue: { snapshot: { queryParamMap: convertToParamMap({}) } }
          },
          { provide: SseService, useValue: { connect: jest.fn().mockReturnValue(NEVER) } },
          {
            provide: ThemeService,
            useValue: { observeTheme: () => localTheme$.asObservable(), sanitizeEmbedHtml: sanitizeEmbedHtmlImpl }
          },
          { provide: TenantService, useValue: makeTenantService() },
          { provide: LoginSessionService, useValue: { abort: jest.fn().mockReturnValue(of(null)) } },
          { provide: LoginMethodsService, useValue: { getMethods: jest.fn().mockReturnValue(NEVER) } },
          { provide: CertificateLoginService, useValue: { login: jest.fn().mockReturnValue(NEVER), dnieAvailable: () => false } },
        ]
      }).overrideComponent(LoginComponent, {
        remove: { imports: [QRCodeComponent] },
        add: { imports: [MockQRCodeComponent] }
      });
    }

    afterEach(() => {
      jest.restoreAllMocks();
      localFixture?.destroy();
    });

    // AC-02 / EC-04 — null → .embedded-footer NOT rendered (DOM node fully absent)
    it('AC-02/EC-04: .embedded-footer is absent when footerHtml is null', () => {
      buildFooterTestBed(jest.fn().mockReturnValue(null));
      localFixture = TestBed.createComponent(LoginComponent);
      localFixture.detectChanges();

      expect(localFixture.nativeElement.querySelector('.embedded-footer')).toBeNull();
    });

    // AC-01 — SafeHtml → .embedded-footer IS rendered
    it('AC-01: .embedded-footer is present when footerHtml is a SafeHtml value', () => {
      const mockSanitize = jest.fn();
      buildFooterTestBed(mockSanitize);

      const domSanitizer = TestBed.inject(DomSanitizer);
      const safeHtml: SafeHtml = domSanitizer.bypassSecurityTrustHtml('<footer>Tenant Footer</footer>');
      // sanitizeEmbedHtml is called twice: once for headerEmbedCode, once for footerEmbedCode
      mockSanitize.mockReturnValueOnce(null).mockReturnValueOnce(safeHtml);

      localFixture = TestBed.createComponent(LoginComponent);
      localFixture.detectChanges();

      expect(localFixture.nativeElement.querySelector('.embedded-footer')).not.toBeNull();
    });

    // AC-02 — *ngIf removes node from DOM (not just hidden) when footerHtml transitions to null
    it('AC-02: .embedded-footer node is removed from DOM when footerHtml becomes null', () => {
      const mockSanitize = jest.fn();
      buildFooterTestBed(mockSanitize);

      const domSanitizer = TestBed.inject(DomSanitizer);
      const safeHtml: SafeHtml = domSanitizer.bypassSecurityTrustHtml('<footer>Footer</footer>');
      // First subscription: header=null, footer=SafeHtml
      mockSanitize.mockReturnValueOnce(null).mockReturnValueOnce(safeHtml);

      localFixture = TestBed.createComponent(LoginComponent);
      localFixture.detectChanges();
      expect(localFixture.nativeElement.querySelector('.embedded-footer')).not.toBeNull();

      // Theme update: footer embed code removed → both calls return null
      mockSanitize.mockReturnValue(null);
      localTheme$.next({ ...baseTheme, content: { ...baseTheme.content, footerEmbedCode: null } });
      localFixture.detectChanges();

      // Node must be fully absent — not just hidden (AC-02 / FR-07)
      expect(localFixture.nativeElement.querySelector('.embedded-footer')).toBeNull();
    });

    // EC-01 — empty after sanitize → null → .embedded-footer NOT rendered
    it('EC-01: .embedded-footer is absent when sanitization strips all footer content (returns null)', () => {
      buildFooterTestBed(jest.fn().mockReturnValue(null));
      localTheme$.next({ ...baseTheme, content: { ...baseTheme.content, footerEmbedCode: '<script>evil()</script>' } });
      localFixture = TestBed.createComponent(LoginComponent);
      localFixture.detectChanges();

      expect(localFixture.nativeElement.querySelector('.embedded-footer')).toBeNull();
    });

    // Coexistence — header + footer both present simultaneously
    it('both .embedded-header and .embedded-footer are present when both have SafeHtml values', () => {
      const mockSanitize = jest.fn();
      buildFooterTestBed(mockSanitize);

      const domSanitizer = TestBed.inject(DomSanitizer);
      const headerHtml: SafeHtml = domSanitizer.bypassSecurityTrustHtml('<nav>Header</nav>');
      const footerHtml: SafeHtml = domSanitizer.bypassSecurityTrustHtml('<footer>Footer</footer>');
      mockSanitize.mockReturnValueOnce(headerHtml).mockReturnValueOnce(footerHtml);

      localFixture = TestBed.createComponent(LoginComponent);
      localFixture.detectChanges();

      expect(localFixture.nativeElement.querySelector('.embedded-header')).not.toBeNull();
      expect(localFixture.nativeElement.querySelector('.embedded-footer')).not.toBeNull();
    });
  });

  // --- Embedded header conditional render (EUDISTACK-605 AC-01 / AC-02) ---

  describe('embedded header conditional render (EUDISTACK-605)', () => {
    let localTheme$: BehaviorSubject<Theme | null>;
    let localFixture: ComponentFixture<LoginComponent>;

    function buildTestBed(sanitizeEmbedHtml: jest.Mock) {
      localTheme$ = new BehaviorSubject<Theme | null>(baseTheme);
      TestBed.configureTestingModule({
        imports: [LoginComponent, TranslateModule.forRoot()],
        providers: [
          {
            provide: ActivatedRoute,
            useValue: { snapshot: { queryParamMap: convertToParamMap({}) } }
          },
          { provide: SseService, useValue: { connect: jest.fn().mockReturnValue(NEVER) } },
          {
            provide: ThemeService,
            useValue: { observeTheme: () => localTheme$.asObservable(), sanitizeEmbedHtml }
          },
          { provide: TenantService, useValue: makeTenantService() },
          { provide: LoginSessionService, useValue: { abort: jest.fn().mockReturnValue(of(null)) } },
          { provide: LoginMethodsService, useValue: { getMethods: jest.fn().mockReturnValue(NEVER) } },
          { provide: CertificateLoginService, useValue: { login: jest.fn().mockReturnValue(NEVER), dnieAvailable: () => false } },
        ]
      }).overrideComponent(LoginComponent, {
        remove: { imports: [QRCodeComponent] },
        add: { imports: [MockQRCodeComponent] }
      });
    }

    afterEach(() => {
      jest.restoreAllMocks();
      localFixture?.destroy();
    });

    // AC-02 / EC-04 — null → .embedded-header NOT rendered (DOM node fully absent)
    it('AC-02/EC-04: .embedded-header is absent when sanitizeEmbedHtml returns null', () => {
      buildTestBed(jest.fn().mockReturnValue(null));
      localFixture = TestBed.createComponent(LoginComponent);
      localFixture.detectChanges();

      expect(localFixture.nativeElement.querySelector('.embedded-header')).toBeNull();
    });

    // AC-01 — SafeHtml → .embedded-header IS rendered
    it('AC-01: .embedded-header is present when sanitizeEmbedHtml returns a SafeHtml value', () => {
      const mockSanitize = jest.fn();
      buildTestBed(mockSanitize);

      const domSanitizer = TestBed.inject(DomSanitizer);
      const safeHtml: SafeHtml = domSanitizer.bypassSecurityTrustHtml('<nav>Tenant Header</nav>');
      mockSanitize.mockReturnValue(safeHtml);

      localFixture = TestBed.createComponent(LoginComponent);
      localFixture.detectChanges();

      expect(localFixture.nativeElement.querySelector('.embedded-header')).not.toBeNull();
    });

    // AC-02 — when embedded header present, branding .header is hidden (no double logo)
    it('AC-02: branding .header is absent when embedded header is rendered', () => {
      const mockSanitize = jest.fn();
      buildTestBed(mockSanitize);

      const domSanitizer = TestBed.inject(DomSanitizer);
      const safeHtml: SafeHtml = domSanitizer.bypassSecurityTrustHtml('<nav>Tenant Header</nav>');
      mockSanitize.mockReturnValue(safeHtml);

      localTheme$.next({ ...baseTheme, branding: { ...baseTheme.branding, logoUrl: '/logo.png' } });
      localFixture = TestBed.createComponent(LoginComponent);
      localFixture.detectChanges();

      expect(localFixture.nativeElement.querySelector('.embedded-header')).not.toBeNull();
      expect(localFixture.nativeElement.querySelector('header.header')).toBeNull();
    });

    // AC-02 — when no embedded header, branding .header IS shown
    it('AC-02: branding .header is present when there is no embedded header', () => {
      buildTestBed(jest.fn().mockReturnValue(null));

      localTheme$.next({ ...baseTheme, branding: { ...baseTheme.branding, logoUrl: '/logo.png' } });
      localFixture = TestBed.createComponent(LoginComponent);
      localFixture.detectChanges();

      expect(localFixture.nativeElement.querySelector('.embedded-header')).toBeNull();
      expect(localFixture.nativeElement.querySelector('header.header')).not.toBeNull();
    });
  });
});

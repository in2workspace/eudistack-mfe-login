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
            startWallet: jest.fn().mockReturnValue(
              queryParams['authRequest'] ? of({ authRequest: queryParams['authRequest'], expires_in: 300 }) : NEVER
            ),
            startSameDeviceWallet: jest.fn().mockReturnValue(NEVER)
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

  /** A desktop asks where the wallet is first; «En mi móvil» shows the QR. */
  function showQr(): void {
    fixture.detectChanges();
    component.chooseWalletPlace('phone');
    fixture.detectChanges();
  }

  function withWidth(width: number): void {
    Object.defineProperty(window, 'innerWidth', { value: width, writable: true, configurable: true });
  }

  function sameDeviceMock(): jest.Mock {
    return TestBed.inject(LoginMethodsService).startSameDeviceWallet as jest.Mock;
  }

  function startWalletMock(): jest.Mock {
    return TestBed.inject(LoginMethodsService).startWallet as jest.Mock;
  }

  // Several suites replace window.location with a bare { href } mock. Restore the real one after
  // every test: the wallet address resolves against location.origin.
  const realLocation = Object.getOwnPropertyDescriptor(window, 'location');

  const realInnerWidth = window.innerWidth;

  afterEach(() => {
    jest.restoreAllMocks();
    fixture?.destroy();
    withWidth(realInnerWidth);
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
      showQr();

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
    it('asks where the wallet is, without asking for the methods, when the client only offers the wallet', () => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' }, { isCanonical: true });
      fixture.detectChanges();

      expect(component.step()).toBe('walletPlace');
      expect(TestBed.inject(LoginMethodsService).getMethods).not.toHaveBeenCalled();
      expect(fixture.debugElement.queryAll(By.css('app-wallet-place button'))).toHaveLength(2);

      component.chooseWalletPlace('computer');
      expect(sameDeviceMock()).toHaveBeenCalledWith('s123');
    });

    it('shows the QR of a wallet-only client on «En mi móvil»', () => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' }, { isCanonical: true });
      showQr();

      expect(component.step()).toBe('wallet');
      expect(fixture.debugElement.query(By.css('qrcode'))).toBeTruthy();
    });

    it('a wallet-only client goes to the wallet step at once on a phone', () => {
      withWidth(400);
      createComponent({ authRequest: 'openid4vp://request', state: 's123' }, { isCanonical: true });
      fixture.detectChanges();

      expect(component.step()).toBe('wallet');
    });

    it('a wallet-only client shows the QR at once when this computer cannot open the tenant wallet', () => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' }, { isCanonical: false, resolvedEnv: null });
      fixture.detectChanges();

      expect(component.step()).toBe('wallet');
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
    });

    it('offers a way out on the method selection for someone who cannot sign in', () => {
      createComponent({ state: 's123' }, {}, of({ methods: ['x509', 'wallet'] }));
      theme$.next({ ...baseTheme, content: { ...baseTheme.content, supportUrl: 'https://help.example.org' } });
      fixture.detectChanges();

      const card = fixture.debugElement.query(By.css('.support-card'));
      expect(card.query(By.css('.support-question')).nativeElement.textContent.trim()).toBe('login.support.cantSignIn');
      expect(card.query(By.css('.support-link')).attributes['href']).toBe('https://help.example.org');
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

    it('asks where the wallet is, and not for the request yet, when the wallet is the only method on a desktop layout', () => {
      createComponent({ state: 's123' }, {}, of({ methods: ['wallet'] }));
      fixture.detectChanges();

      expect(startWalletMock()).not.toHaveBeenCalled();
      expect(component.step()).toBe('walletPlace');
    });

    it('asks for the wallet request straight away when the wallet is the only method on a mobile layout', () => {
      withWidth(500);
      createComponent({ state: 's123' }, {}, of({ methods: ['wallet'] }));
      startWalletMock().mockReturnValue(of({ authRequest: 'openid4vp://request', expires_in: 120 }));
      fixture.detectChanges();

      expect(startWalletMock()).toHaveBeenCalledWith('s123');
      expect(component.step()).toBe('wallet');
    });

    it('moves the wallet step to error when the SSE reports a failure', () => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      (TestBed.inject(SseService).connect as jest.Mock).mockReturnValue(throwError(() => new Error('boom')));
      showQr();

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
        value: { href: '', origin: 'http://localhost' },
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

    it('does not show a security level notice, even when the application requires a level', () => {
      showSelection(HIGH);

      expect(fixture.debugElement.query(By.css('.level-notice'))).toBeNull();
      expect(fixture.nativeElement.textContent).not.toContain('levelNotice');
    });

    it('creates the wallet request and shows the QR with its countdown when the wallet is chosen', () => {
      showSelection();
      startWalletMock().mockReturnValue(of({ authRequest: 'openid4vp://chosen', expires_in: 120 }));

      component.chooseMethod('wallet');

      component.chooseWalletPlace('phone');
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

      component.chooseWalletPlace('phone');
      fixture.detectChanges();

      expect(component.step()).toBe('loading');
      expect(fixture.debugElement.query(By.css('.skeleton-card'))).toBeTruthy();
    });

    it('shows the error when the wallet request cannot be created', () => {
      showSelection();
      startWalletMock().mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409 })));

      component.chooseMethod('wallet');

      component.chooseWalletPlace('phone');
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

      component.chooseWalletPlace('phone');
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

      component.chooseWalletPlace('phone');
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
      (TestBed.inject(CertificateLoginService).login as jest.Mock).mockReturnValue(NEVER);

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
      component.chooseWalletPlace('phone');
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

      component.chooseWalletPlace('phone');
      fixture.detectChanges();

      expect(component.remainingSeconds).toBe(60);
      expect(component.countdownPercentage).toBe(100);
      component.ngOnDestroy();
    }));

    it('times out when the time the login has left runs out', fakeAsync(() => {
      mockLocation();
      showSelection();
      startWalletMock().mockReturnValue(of({ authRequest: 'openid4vp://chosen', expires_in: 60 }));
      component.chooseMethod('wallet');
      component.chooseWalletPlace('phone');
      fixture.detectChanges();

      tick(59_999);
      expect(component.walletCodeExpired()).toBe(false);

      tick(1);
      expect(component.walletCodeExpired()).toBe(true);
      expect(component.timedOut).toBe(false);
      expect(TestBed.inject(LoginSessionService).abort).not.toHaveBeenCalled();
      component.ngOnDestroy();
    }));

    it('keeps the time already spent when returning to the wallet after changing method', fakeAsync(() => {
      showSelection();
      startWalletMock().mockReturnValue(of({ authRequest: 'openid4vp://chosen', expires_in: 120 }));
      component.chooseMethod('wallet');
      component.chooseWalletPlace('phone');
      fixture.detectChanges();
      tick(60_000);
      component.changeMethod();
      startWalletMock().mockReturnValue(of({ authRequest: 'openid4vp://chosen', expires_in: 60 }));

      component.chooseMethod('wallet');

      component.chooseWalletPlace('phone');
      fixture.detectChanges();

      expect(component.remainingSeconds).toBe(60);
      component.ngOnDestroy();
    }));

    it('hides «Cambiar de método» on the QR when the application offers only the wallet', () => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      fixture.detectChanges();

      const links = fixture.debugElement.queryAll(By.css('.change-method')).map(l => l.nativeElement.textContent);
      expect(links.some((text: string) => text.includes('login.changeMethod'))).toBe(false);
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
      it.each([
        ['', { redirectUri: REDIRECT }],
        [' even when the Verifier says who signed in', { redirectUri: REDIRECT, displayName: 'Ana García', certificateKind: 'dnie' }],
      ])('goes straight to the application with the code%s', (_, result) => {
        mockLocation();
        showSelection();
        loginMock().mockReturnValue(of(result));

        chooseOption('dnie');

        expect(window.location.href).toBe(REDIRECT);
        expect(component.step()).toBe('validating');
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
      showQr();

      expect(qrdata()).toBe(
        `https://wallet.cgcom.example.com/protocol/callback?authorization_request=${encodeURIComponent(AUTH_REQUEST)}`
      );
      expect(new URL(qrdata()).searchParams.get('authorization_request')).toBe(AUTH_REQUEST);
      component.ngOnDestroy();
    });

    it('AC-01: the QR and the same-device button carry the same address', () => {
      createComponent({ authRequest: AUTH_REQUEST, state: 's1' }, { isCanonical: false, resolvedEnv: CUSTOM_ENV });
      showQr();

      expect(qrdata()).toBe(component.walletRedirectUrl);
      component.ngOnDestroy();
    });

    it('AC-06: on the canonical tenant the QR carries the absolute address (login origin + /wallet)', () => {
      createComponent({ authRequest: AUTH_REQUEST, state: 's1' }, { isCanonical: true });
      showQr();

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
      showQr();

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

      component.chooseWalletPlace('phone');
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
      showQr();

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

  describe('openWallet (same-device)', () => {
    const REQUEST = 'openid4vp://?client_id=x&request_uri=https://v.example.com/oid4vp/r/1';
    let assign: jest.Mock;

    beforeEach(() => {
      assign = jest.fn();
      Object.defineProperty(window, 'location', {
        value: { origin: 'http://localhost', href: 'http://localhost/', assign },
        writable: true,
        configurable: true
      });
    });

    it('asks the same-device endpoint and navigates THIS tab to the wallet with that request', () => {
      createComponent({ authRequest: 'openid4vp://qr', state: 's123' }, { isCanonical: true });
      sameDeviceMock().mockReturnValue(of({ authRequest: REQUEST, expires_in: 95 }));
      fixture.detectChanges();
      jest.spyOn(window, 'open');

      component.openWallet();

      expect(sameDeviceMock()).toHaveBeenCalledWith('s123');
      expect(assign).toHaveBeenCalledWith(`http://localhost/wallet/protocol/callback?authorization_request=${encodeURIComponent(REQUEST)}`);
      expect(window.open).not.toHaveBeenCalled();
    });

    it('does not ask twice while the request is in flight', () => {
      createComponent({ authRequest: 'openid4vp://qr', state: 's123' });
      fixture.detectChanges();

      component.openWallet();
      component.openWallet();

      expect(sameDeviceMock()).toHaveBeenCalledTimes(1);
    });

    it('does nothing without state', () => {
      createComponent({});
      fixture.detectChanges();

      component.openWallet();

      expect(sameDeviceMock()).not.toHaveBeenCalled();
    });

    it('shows the browser message when the Verifier answers 403', () => {
      createComponent({ authRequest: 'openid4vp://qr', state: 's123' });
      sameDeviceMock().mockReturnValue(throwError(() => new HttpErrorResponse({ status: 403 })));
      fixture.detectChanges();

      component.openWallet();
      fixture.detectChanges();

      expect(component.step()).toBe('error');
      expect(component.errorMessage).toBe('login.errorSameDeviceBrowser');
      expect(assign).not.toHaveBeenCalled();
      expect(component.openingWallet()).toBe(false);
    });

    it('shows the message of a wallet that is not offered when the Verifier answers 409', () => {
      createComponent({ authRequest: 'openid4vp://qr', state: 's123' });
      sameDeviceMock().mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409 })));
      fixture.detectChanges();

      component.openWallet();

      expect(component.errorMessage).toBe('login.errorWalletNotOffered');
    });

    it('goes to the expired screen when the Verifier answers 404', () => {
      createComponent({ authRequest: 'openid4vp://qr', state: 's123' });
      sameDeviceMock().mockReturnValue(throwError(() => new HttpErrorResponse({ status: 404 })));
      fixture.detectChanges();

      component.openWallet();

      expect(component.step()).toBe('expired');
    });

    it('shows the generic error for any other failure', () => {
      createComponent({ authRequest: 'openid4vp://qr', state: 's123' });
      sameDeviceMock().mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
      fixture.detectChanges();

      component.openWallet();

      expect(component.errorMessage).toBe('login.error');
    });

    describe('back with the browser after the wallet opened', () => {
      function pageShow(persisted: boolean): void {
        const event = new Event('pageshow') as PageTransitionEvent;
        Object.defineProperty(event, 'persisted', { value: persisted });
        window.dispatchEvent(event);
      }

      it('the same-device button works again when the page comes back from the cache', () => {
        createComponent({ authRequest: 'openid4vp://qr', state: 's123' });
        sameDeviceMock().mockReturnValue(of({ authRequest: REQUEST, expires_in: 95 }));
        fixture.detectChanges();
        component.openWallet();

        pageShow(true);
        component.openWallet();

        expect(component.openingWallet()).toBe(true);
        expect(sameDeviceMock()).toHaveBeenCalledTimes(2);
      });

      it('"on this computer" goes back to the question instead of the loading screen', () => {
        createComponent({ state: 's123' }, {}, of({ methods: ['x509', 'wallet'] }));
        sameDeviceMock().mockReturnValue(of({ authRequest: REQUEST, expires_in: 95 }));
        fixture.detectChanges();
        component.chooseMethod('wallet');
        component.chooseWalletPlace('computer');
        expect(component.step()).toBe('loading');

        pageShow(true);

        expect(component.openingWallet()).toBe(false);
        expect(component.step()).toBe('walletPlace');
      });

      it('a normal page load changes nothing', () => {
        createComponent({ authRequest: 'openid4vp://qr', state: 's123' });
        sameDeviceMock().mockReturnValue(of({ authRequest: REQUEST, expires_in: 95 }));
        fixture.detectChanges();
        component.openWallet();

        pageShow(false);

        expect(component.openingWallet()).toBe(true);
      });
    });
  });

  describe('where the wallet is (desktop choice)', () => {
    const REQUEST = 'openid4vp://?client_id=x&request_uri=https://v.example.com/oid4vp/r/1';

    function showChoice() {
      createComponent({ state: 's123' }, {}, of({ methods: ['x509', 'wallet'] }));
      fixture.detectChanges();
      component.chooseMethod('wallet');
      fixture.detectChanges();
    }

    function cardTitles(): string[] {
      return fixture.debugElement.queryAll(By.css('app-wallet-place .method-option .method-title'))
        .map(el => el.nativeElement.textContent.trim());
    }

    beforeEach(() => {
      window.localStorage.clear();
      Object.defineProperty(window, 'location', {
        value: { origin: 'http://localhost', href: 'http://localhost/', assign: jest.fn() },
        writable: true,
        configurable: true
      });
    });

    afterEach(() => window.localStorage.clear());

    it('shows two equal cards and does not create any request yet', () => {
      showChoice();

      expect(component.step()).toBe('walletPlace');
      const cards = fixture.debugElement.queryAll(By.css('app-wallet-place button.method-option'));
      expect(cards).toHaveLength(2);
      expect(cardTitles()).toEqual(['login.place.computer.title', 'login.place.phone.title']);
      expect(fixture.nativeElement.textContent).not.toContain('login.place.computer.last');
      expect(startWalletMock()).not.toHaveBeenCalled();
      expect(sameDeviceMock()).not.toHaveBeenCalled();
      expect(fixture.debugElement.query(By.css('qrcode'))).toBeNull();
    });

    describe('on a custom domain with no usable wallet address', () => {
      function chooseWalletWithout(wallet: string | undefined) {
        const env = { issuer: '', verifier: '', wallet } as CustomDomainEnv;
        createComponent({ state: 's123' }, { isCanonical: false, resolvedEnv: env }, of({ methods: ['x509', 'wallet'] }));
        fixture.detectChanges();
        startWalletMock().mockReturnValue(of({ authRequest: REQUEST, expires_in: 120 }));
        component.chooseMethod('wallet');
        fixture.detectChanges();
      }

      it('skips the question and shows the QR with the openid4vp:// request', () => {
        chooseWalletWithout(undefined);

        expect(component.step()).toBe('wallet');
        expect(startWalletMock()).toHaveBeenCalledWith('s123');
        expect(sameDeviceMock()).not.toHaveBeenCalled();
        expect(fixture.debugElement.query(By.css('qrcode')).componentInstance.qrdata).toBe(REQUEST);
        component.ngOnDestroy();
      });

      it('also skips it when the address is not https', () => {
        chooseWalletWithout('http://wallet.example.com');

        expect(component.step()).toBe('wallet');
        expect(fixture.debugElement.query(By.css('qrcode')).componentInstance.qrdata).toBe(REQUEST);
        component.ngOnDestroy();
      });

      it('offers no way back to the question', () => {
        chooseWalletWithout(undefined);

        expect(fixture.nativeElement.textContent).not.toContain('login.place.change');
        component.ngOnDestroy();
      });
    });

    describe('by what the user holds, not by the window width', () => {
      const realMatchMedia = window.matchMedia;
      const realScreen = Object.getOwnPropertyDescriptor(window, 'screen');

      function holding(touch: boolean, width: number, height: number): void {
        window.matchMedia = jest.fn((query: string) => ({ matches: touch && query === '(pointer: coarse)' })) as unknown as typeof window.matchMedia;
        Object.defineProperty(window, 'screen', { value: { width, height }, configurable: true });
      }

      afterEach(() => {
        window.matchMedia = realMatchMedia;
        if (realScreen) {
          Object.defineProperty(window, 'screen', realScreen);
        }
      });

      it('a phone turned sideways does not ask, and offers to open the wallet here', () => {
        holding(true, 390, 844);
        withWidth(900);
        showChoice();

        expect(component.step()).not.toBe('walletPlace');
        expect(component.sameDeviceFirst()).toBe(true);
        expect(startWalletMock()).toHaveBeenCalled();
        expect(fixture.debugElement.query(By.css('app-wallet-place'))).toBeNull();
      });

      it('a tablet asks, and names this device as a tablet', () => {
        holding(true, 820, 1180);
        withWidth(1180);
        showChoice();

        expect(component.step()).toBe('walletPlace');
        expect(cardTitles()).toEqual(['login.place.tablet.title', 'login.place.phone.title']);
      });

      it('a computer asks, and names this device as a computer', () => {
        holding(false, 1440, 900);
        withWidth(1440);
        showChoice();

        expect(cardTitles()).toEqual(['login.place.computer.title', 'login.place.phone.title']);
      });
    });

    it('puts the last place first with its mark, and still asks', () => {
      window.localStorage.setItem('eudistack.login.walletPlace', 'phone');
      showChoice();

      expect(cardTitles()).toEqual(['login.place.phone.title', 'login.place.computer.title']);
      const text = fixture.nativeElement.textContent;
      expect(text).toContain('login.place.phone.last');
      expect(text).not.toContain('login.place.computer.last');
      expect(component.step()).toBe('walletPlace');
    });

    it('ignores a stored value it does not know', () => {
      window.localStorage.setItem('eudistack.login.walletPlace', 'tablet');
      showChoice();

      expect(cardTitles()).toEqual(['login.place.computer.title', 'login.place.phone.title']);
    });

    it('still works when the storage is blocked', () => {
      jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
      jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
      showChoice();

      expect(() => component.chooseWalletPlace('phone')).not.toThrow();
      expect(startWalletMock()).toHaveBeenCalledWith('s123');
    });

    it('"On this computer" saves the choice, asks for a same-device request and navigates this tab', () => {
      showChoice();
      sameDeviceMock().mockReturnValue(of({ authRequest: REQUEST, expires_in: 95 }));

      fixture.debugElement.queryAll(By.css('app-wallet-place button.method-option'))[0].nativeElement.click();

      expect(window.localStorage.getItem('eudistack.login.walletPlace')).toBe('computer');
      expect(sameDeviceMock()).toHaveBeenCalledWith('s123');
      expect(window.location.assign).toHaveBeenCalledWith(expect.stringContaining('/wallet/protocol/callback?authorization_request='));
      expect(startWalletMock()).not.toHaveBeenCalled();
      expect(TestBed.inject(SseService).connect).not.toHaveBeenCalled();
    });

    it('"On my phone" saves the choice, shows the QR and keeps the SSE', () => {
      showChoice();
      startWalletMock().mockReturnValue(of({ authRequest: 'openid4vp://qr', expires_in: 200 }));

      fixture.debugElement.queryAll(By.css('app-wallet-place button.method-option'))[1].nativeElement.click();
      fixture.detectChanges();

      expect(window.localStorage.getItem('eudistack.login.walletPlace')).toBe('phone');
      expect(startWalletMock()).toHaveBeenCalledWith('s123');
      expect(TestBed.inject(SseService).connect).toHaveBeenCalledWith('s123');
      expect(sameDeviceMock()).not.toHaveBeenCalled();
      expect(component.step()).toBe('wallet');
      expect(fixture.debugElement.query(By.css('qrcode'))).toBeTruthy();
      component.ngOnDestroy();
    });

    it('«Change where the wallet is» goes back to the choice and stops the QR wait', () => {
      showChoice();
      startWalletMock().mockReturnValue(of({ authRequest: 'openid4vp://qr', expires_in: 200 }));
      component.chooseWalletPlace('phone');
      fixture.detectChanges();

      const link = fixture.debugElement.queryAll(By.css('.change-method'))
        .find(l => l.nativeElement.textContent.includes('login.place.change'));
      link!.nativeElement.click();
      fixture.detectChanges();

      expect(component.step()).toBe('walletPlace');
      expect(component.waitingForVerification).toBe(false);
      expect(fixture.debugElement.query(By.css('qrcode'))).toBeNull();
    });

    it('shows the help link of the tenant on the choice', () => {
      createComponent({ state: 's123' }, {}, of({ methods: ['x509', 'wallet'] }));
      theme$.next({ ...baseTheme, content: { ...baseTheme.content, supportUrl: 'https://help.example.com' } });
      fixture.detectChanges();
      component.chooseMethod('wallet');
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('.support-card a')?.getAttribute('href')).toBe('https://help.example.com');
    });

    it('on a mobile layout there is no question: the QR request is made and the button uses the same-device flow', () => {
      withWidth(500);
      createComponent({ state: 's123' }, {}, of({ methods: ['x509', 'wallet'] }));
      startWalletMock().mockReturnValue(of({ authRequest: 'openid4vp://qr', expires_in: 200 }));
      sameDeviceMock().mockReturnValue(of({ authRequest: REQUEST, expires_in: 95 }));
      fixture.detectChanges();

      component.chooseMethod('wallet');
      fixture.detectChanges();

      expect(component.step()).toBe('wallet');
      expect(fixture.debugElement.query(By.css('app-wallet-place'))).toBeNull();

      fixture.nativeElement.querySelector('.wallet-cta').click();
      expect(sameDeviceMock()).toHaveBeenCalledWith('s123');
      expect(window.location.assign).toHaveBeenCalled();
      component.ngOnDestroy();
    });

    it('shows the error of the same-device request with the existing error card', () => {
      showChoice();
      sameDeviceMock().mockReturnValue(throwError(() => new HttpErrorResponse({ status: 403 })));

      component.chooseWalletPlace('computer');
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('.error-card'))).toBeTruthy();
      expect(component.errorMessage).toBe('login.errorSameDeviceBrowser');
    });
  });

  describe('countdown visibility', () => {
    it('shows the remaining time only in the last 60 seconds', fakeAsync(() => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      showQr();
      expect(fixture.nativeElement.querySelector('.countdown-section')).toBeNull();

      tick(239_000);
      fixture.detectChanges();
      expect(component.remainingSeconds).toBe(61);
      expect(fixture.nativeElement.querySelector('.countdown-section')).toBeNull();

      tick(1000);
      fixture.detectChanges();
      expect(component.remainingSeconds).toBe(60);
      expect(fixture.nativeElement.querySelector('.countdown-section')).toBeTruthy();
      expect(component.countdownPercentage).toBe(100);

      tick(30_000);
      fixture.detectChanges();
      expect(component.countdownPercentage).toBeCloseTo(50, 1);
      component.ngOnDestroy();
    }));

    it('uses expires_in of the Verifier as the total time', fakeAsync(() => {
      createComponent({ state: 's123' }, {}, of({ methods: ['x509', 'wallet'] }));
      startWalletMock().mockReturnValue(of({ authRequest: 'openid4vp://qr', expires_in: 95 }));
      fixture.detectChanges();
      component.chooseMethod('wallet');
      component.chooseWalletPlace('phone');
      fixture.detectChanges();

      expect(component.remainingSeconds).toBe(95);
      expect(fixture.nativeElement.querySelector('.countdown-section')).toBeNull();
      component.ngOnDestroy();
    }));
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
      withWidth(500);
      createComponent({ authRequest: 'https://verifier.example.com/oid4vp/auth?nonce=abc' });
      theme$.next({ ...baseTheme, content: { ...baseTheme.content, walletUrl: 'https://wallet.example.com' } });
      fixture.detectChanges();

      const cta = fixture.nativeElement.querySelector('.wallet-cta');
      expect(cta).toBeTruthy();
    });

    it('should hide the wallet CTA on a desktop layout: the QR view is cross-device only', () => {
      createComponent({ authRequest: 'https://verifier.example.com/oid4vp/auth?nonce=abc' });
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('.wallet-cta')).toBeNull();
    });

    it('should hide the wallet CTA when the wallet URL cannot be resolved (non-canonical, no resolvedEnv)', () => {
      withWidth(500);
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
    it('should initialize remainingSeconds to 300', () => {
      createComponent({});
      fixture.detectChanges();

      expect(component.remainingSeconds).toBe(300);
    });

    it('should initialize countdownPercentage to 100', () => {
      createComponent({});
      fixture.detectChanges();

      expect(component.countdownPercentage).toBe(100);
    });

    it('should decrement remainingSeconds when state is provided', fakeAsync(() => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      showQr();

      tick(3000);
      expect(component.remainingSeconds).toBe(297);
      expect(component.countdownPercentage).toBe(100);

      component.ngOnDestroy();
    }));

    // Regression guard: the countdown used to decrement by exactly 1 per
    // setInterval firing. Ticking through the 30-seconds-remaining mark
    // (270s elapsed of the 300s window) must land on the exact wall-clock
    // value, not drift from missed/coalesced ticks.
    it('should be exactly 30 seconds remaining after 270 of the 300 seconds elapse', fakeAsync(() => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      showQr();

      tick(270_000);
      expect(component.remainingSeconds).toBe(30);
      expect(component.countdownPercentage).toBeCloseTo(50, 1);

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
      // setInterval (with a 300000ms delay) — only capture the countdown's own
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
      showQr();

      expect(component.remainingSeconds).toBe(300);

      // 270 real seconds pass while the tab is backgrounded, but the
      // browser only lets the interval fire ONCE instead of 270 times.
      now += 270_000;
      intervalCallback();

      expect(component.remainingSeconds).toBe(30);
      expect(component.countdownPercentage).toBeCloseTo(50, 1);

      component.ngOnDestroy();
      jest.restoreAllMocks();
    });

    it('should recompute the remaining time immediately on visibilitychange, without waiting for the next tick', () => {
      let now = 1_700_000_000_000;
      jest.spyOn(Date, 'now').mockImplementation(() => now);
      jest.spyOn(window, 'setInterval').mockImplementation((() => 1) as unknown as typeof setInterval);
      jest.spyOn(window, 'clearInterval').mockImplementation(() => undefined);

      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      showQr();

      expect(component.remainingSeconds).toBe(300);

      now += 225_000;
      document.dispatchEvent(new Event('visibilitychange'));

      expect(component.remainingSeconds).toBe(75);

      component.ngOnDestroy();
      jest.restoreAllMocks();
    });

    it('should not clear the interval before remainingSeconds reaches 0, absent success/error/timeout', fakeAsync(() => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      showQr();

      tick(299_000);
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

  describe('wallet code expiry (UX CGCOM, punto 2)', () => {
    function mockLocation() {
      Object.defineProperty(window, 'location', { value: { href: '' }, writable: true, configurable: true });
    }

    it('when the code expires it stays on the page: no abort and no return to the application', fakeAsync(() => {
      mockLocation();
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      fixture.detectChanges();

      tick(299_999);
      expect(component.walletCodeExpired()).toBe(false);

      tick(1);
      fixture.detectChanges();
      expect(component.walletCodeExpired()).toBe(true);
      expect(component.waitingForVerification).toBe(false);
      expect(component.timedOut).toBe(false);
      expect(TestBed.inject(LoginSessionService).abort).not.toHaveBeenCalled();
      expect(window.location.href).toBe('');
      expect(fixture.nativeElement.textContent).toContain('login.walletCodeExpired');

      tick(10_000);
      expect(window.location.href).toBe('');
      component.ngOnDestroy();
    }));

    it('«Generar un código nuevo» asks the Verifier for a new wallet code for the same login', fakeAsync(() => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      fixture.detectChanges();
      tick(300_000);
      startWalletMock().mockReturnValue(of({ authRequest: 'openid4vp://new', expires_in: 120 }));

      component.regenerateWalletCode();
      fixture.detectChanges();

      expect(startWalletMock()).toHaveBeenCalledWith('s123');
      expect(component.walletCodeExpired()).toBe(false);
      expect(component.step()).toBe('wallet');
      component.ngOnDestroy();
    }));

    it('a login already gone (404 on the new code) goes to the expired screen as before', fakeAsync(() => {
      mockLocation();
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      fixture.detectChanges();
      tick(300_000);
      startWalletMock().mockReturnValue(throwError(() => new HttpErrorResponse({ status: 404 })));

      component.regenerateWalletCode();
      tick(3000);

      expect(component.step()).toBe('expired');
      expect(component.timedOut).toBe(true);
      component.ngOnDestroy();
    }));
  });

  describe('SSE errors', () => {
    it('should show the revoked-credential message on CREDENTIAL_REVOKED', () => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      (TestBed.inject(SseService).connect as jest.Mock).mockReturnValue(
        throwError(() => new SseValidationError('CREDENTIAL_REVOKED', 'revoked'))
      );

      showQr();

      expect(component.errorMessage).toBe('login.errorCredentialRevoked');
      expect(component.waitingForVerification).toBe(false);
    });

    it('should show the level message on LEVEL_NOT_MET', () => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      (TestBed.inject(SseService).connect as jest.Mock).mockReturnValue(
        throwError(() => new SseValidationError('LEVEL_NOT_MET', 'level'))
      );

      showQr();

      expect(component.errorMessage).toBe('login.errorLevelNotMet');
      expect(component.waitingForVerification).toBe(false);
    });

    it('should keep the generic message for other validation codes', () => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      (TestBed.inject(SseService).connect as jest.Mock).mockReturnValue(
        throwError(() => new SseValidationError('SIGNATURE_INVALID', 'bad'))
      );

      showQr();

      expect(component.errorMessage).toBe('login.error');
    });

    it('should keep the generic message on connection failure', () => {
      createComponent({ authRequest: 'openid4vp://request', state: 's123' });
      (TestBed.inject(SseService).connect as jest.Mock).mockReturnValue(
        throwError(() => new Error('SSE connection failed'))
      );

      showQr();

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

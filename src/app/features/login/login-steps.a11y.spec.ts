import { Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateLoader, TranslateModule, TranslateService } from '@ngx-translate/core';
import { axe, toHaveNoViolations } from 'jest-axe';
import { of } from 'rxjs';
import es from '../../../assets/i18n/es.json';
import { CertificateErrorComponent } from './certificate-error/certificate-error.component';
import { CertificateStepComponent } from './certificate-step/certificate-step.component';
import { CertificateValidatingComponent } from './certificate-validating/certificate-validating.component';
import { CertificateNotCompletedComponent } from './certificate-not-completed/certificate-not-completed.component';
import { MethodSelectionComponent } from './method-selection/method-selection.component';

expect.extend(toHaveNoViolations);

const COMPONENT_RULES = { rules: { region: { enabled: false } } };

describe('Accessibility of the login steps', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        TranslateModule.forRoot({
          loader: { provide: TranslateLoader, useValue: { getTranslation: () => of(es) } },
        }),
      ],
    }).compileComponents();
    TestBed.inject(TranslateService).use('es');
  });

  async function render<T>(component: Type<T>, inputs: Record<string, unknown> = {}): Promise<ComponentFixture<T>> {
    const fixture = TestBed.createComponent(component);
    Object.entries(inputs).forEach(([name, value]) => fixture.componentRef.setInput(name, value));
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  }

  it('method selection, with both methods', async () => {
    const fixture = await render(MethodSelectionComponent, {
      methods: ['x509', 'wallet'],
    });

    expect(await axe(fixture.nativeElement, COMPONENT_RULES)).toHaveNoViolations();
  });

  it('method selection, with the DNIe or chip card next to the certificate on this computer', async () => {
    const fixture = await render(MethodSelectionComponent, { methods: ['x509', 'dnie', 'wallet'] });

    expect(await axe(fixture.nativeElement, COMPONENT_RULES)).toHaveNoViolations();
  });

  it('method selection, names each option by its title and describes it by its text', async () => {
    const fixture = await render(MethodSelectionComponent, { methods: ['x509', 'dnie', 'wallet'] });
    const element: HTMLElement = fixture.nativeElement;
    const textOf = (ids: string | null) =>
      (ids ?? '').split(' ').map(id => element.querySelector(`#${id}`)?.textContent?.trim()).join(' ');

    const options = Array.from(element.querySelectorAll('button.method-option')).map(button => ({
      name: textOf(button.getAttribute('aria-labelledby')),
      description: textOf(button.getAttribute('aria-describedby')),
    }));

    expect(options).toEqual([
      { name: es['login.certificate.standard.title'], description: es['login.certificate.standard.desc'] },
      { name: es['login.certificate.dnie.title'], description: es['login.certificate.dnie.desc'] },
      { name: es['login.methods.wallet.title'], description: es['login.methods.wallet.desc'] },
    ]);
    expect(element.querySelector('.method-select')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('certificate step, when the certificate is the only method', async () => {
    const fixture = await render(CertificateStepComponent);

    expect(await axe(fixture.nativeElement, COMPONENT_RULES)).toHaveNoViolations();
  });

  it.each(['standard', 'dnie'])('identification not completed from the %s option', async (channel) => {
    const fixture = await render(CertificateNotCompletedComponent, { channel, offersOtherChannel: true });

    expect(await axe(fixture.nativeElement, COMPONENT_RULES)).toHaveNoViolations();
  });

  it('certificate validation in progress', async () => {
    const fixture = await render(CertificateValidatingComponent);

    expect(await axe(fixture.nativeElement, COMPONENT_RULES)).toHaveNoViolations();
  });

  it.each(['certificate_revoked', 'level_not_met', 'trust_validation_unavailable'])(
    'certificate error %s, with the change of method',
    async (reason) => {
      const fixture = await render(CertificateErrorComponent, { reason, canChangeMethod: true });

      expect(await axe(fixture.nativeElement, COMPONENT_RULES)).toHaveNoViolations();
    },
  );
});

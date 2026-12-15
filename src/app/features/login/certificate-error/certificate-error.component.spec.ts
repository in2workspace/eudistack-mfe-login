import { TestBed } from '@angular/core/testing';
import { TranslateLoader, TranslateModule, TranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import ca from '../../../../assets/i18n/ca.json';
import en from '../../../../assets/i18n/en.json';
import es from '../../../../assets/i18n/es.json';
import { CertificateErrorComponent } from './certificate-error.component';

const TRANSLATIONS: Record<string, Record<string, string>> = { es, en, ca };

describe('CertificateErrorComponent', () => {
  async function reasonText(language: string, reason: string): Promise<string> {
    await TestBed.configureTestingModule({
      imports: [
        CertificateErrorComponent,
        TranslateModule.forRoot({
          loader: { provide: TranslateLoader, useValue: { getTranslation: (lang: string) => of(TRANSLATIONS[lang]) } },
        }),
      ],
    }).compileComponents();
    TestBed.inject(TranslateService).use(language);
    const fixture = TestBed.createComponent(CertificateErrorComponent);
    fixture.componentRef.setInput('reason', reason);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture.nativeElement.querySelector('.step-text').textContent.trim();
  }

  it.each([
    ['es', 'Este certificado es de una entidad o es un sello, no de una persona. Usa tu certificado personal. '
      + 'Para elegir otro, cierra el navegador y vuelve a empezar.'],
    ['en', 'This certificate belongs to an entity or is a seal, not a person. Use your personal certificate. '
      + 'To choose another one, close the browser and start again.'],
    ['ca', 'Aquest certificat és d\'una entitat o és un segell, no d\'una persona. Fes servir el teu certificat '
      + 'personal. Per triar-ne un altre, tanca el navegador i torna a començar.'],
  ])('shows certificate_not_natural_person in %s as a seal or entity certificate', async (language, expected) => {
    const text = await reasonText(language, 'certificate_not_natural_person');

    expect(text).toBe(expected);
    expect(text).not.toMatch(/representa/i);
  });

  it.each([
    ['es', 'Este certificado es de representante. Sirve para actuar en nombre de una entidad, no para entrar aquí. '
      + 'Usa tu certificado personal, sin representación. Para elegir otro, cierra el navegador y vuelve a empezar.'],
    ['en', 'This is a representative certificate. It is for acting on behalf of an entity, not for signing in here. '
      + 'Use your personal certificate, without representation. To choose another one, close the browser and start '
      + 'again.'],
    ['ca', 'Aquest certificat és de representant. Serveix per actuar en nom d\'una entitat, no per entrar aquí. '
      + 'Fes servir el teu certificat personal, sense representació. Per triar-ne un altre, tanca el navegador i '
      + 'torna a començar.'],
  ])('shows certificate_representative in %s', async (language, expected) => {
    expect(await reasonText(language, 'certificate_representative')).toBe(expected);
  });
});

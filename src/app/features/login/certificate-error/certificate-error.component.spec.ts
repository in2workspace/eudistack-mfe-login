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
    ['es', 'Es un sello o un certificado de entidad, no de una persona. Necesitas tu certificado personal. '
      + 'Para elegir otro, cierra el navegador y vuelve a empezar.'],
    ['en', 'This is a seal or an entity certificate, not a person\'s. You need your personal certificate. '
      + 'To choose another one, close the browser and start again.'],
    ['ca', 'És un segell o un certificat d\'entitat, no d\'una persona. Necessites el teu certificat personal. '
      + 'Per triar-ne un altre, tanca el navegador i torna a començar.'],
  ])('shows certificate_not_natural_person in %s as a seal or entity certificate', async (language, expected) => {
    const text = await reasonText(language, 'certificate_not_natural_person');

    expect(text).toBe(expected);
    expect(text).not.toMatch(/representa/i);
  });
});

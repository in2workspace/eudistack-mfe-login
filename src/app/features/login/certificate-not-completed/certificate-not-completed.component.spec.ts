import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { CertificateNotCompletedComponent } from './certificate-not-completed.component';

describe('CertificateNotCompletedComponent', () => {
  const PIN_WARNING = 'Si falló el PIN, no insistas: 3 fallos bloquean la tarjeta.';
  const HELP = 'Ayuda · Código 12';

  function render(channel: 'standard' | 'dnie', texts: Record<string, string> = {}) {
    TestBed.configureTestingModule({ imports: [CertificateNotCompletedComponent, TranslateModule.forRoot()] });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('es', texts);
    translate.use('es');
    const fixture = TestBed.createComponent(CertificateNotCompletedComponent);
    fixture.componentRef.setInput('channel', channel);
    fixture.componentRef.setInput('offersOtherChannel', true);
    fixture.detectChanges();
    return fixture;
  }

  const definedTexts = {
    'login.certificate.notCompleted.pinWarning': PIN_WARNING,
    'login.certificate.notCompleted.help': HELP,
  };

  it('warns about the PIN when the DNIe or chip card did not complete and the warning is defined', () => {
    const fixture = render('dnie', definedTexts);

    expect(fixture.debugElement.query(By.css('.pin-warning')).nativeElement.textContent.trim()).toBe(PIN_WARNING);
  });

  it('does not warn about the PIN when the certificate on this computer did not complete', () => {
    const fixture = render('standard', definedTexts);

    expect(fixture.debugElement.query(By.css('.pin-warning'))).toBeNull();
  });

  it('shows neither the PIN warning nor the help while their texts are not defined', () => {
    const fixture = render('dnie');

    expect(fixture.debugElement.query(By.css('.pin-warning'))).toBeNull();
    expect(fixture.debugElement.query(By.css('.help'))).toBeNull();
  });

  it('shows the help when its text is defined', () => {
    const fixture = render('standard', definedTexts);

    expect(fixture.debugElement.query(By.css('.help')).nativeElement.textContent.trim()).toBe(HELP);
  });
});

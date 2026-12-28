import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { httpLoaderFactory } from './translate-loader.factory';
import { I18N_VERSION } from './generated/i18n-version';

/** EUD-409: the texts are asked for with the build identifier of their content. */
describe('httpLoaderFactory', () => {
  let http: HttpTestingController;
  let client: HttpClient;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    client = TestBed.inject(HttpClient);
  });

  afterEach(() => http.verify());

  it('asks for the texts of a language at their usual path, with the build identifier', () => {
    let result: unknown;
    httpLoaderFactory(client)
      .getTranslation('es')
      .subscribe((texts) => (result = texts));

    const request = http.expectOne(`./assets/i18n/es.json?v=${I18N_VERSION}`);
    expect(request.request.method).toBe('GET');
    request.flush({ login: { methods: { title: 'Elige cómo entrar' } } });

    expect(result).toEqual({ login: { methods: { title: 'Elige cómo entrar' } } });
  });

  it('uses the same identifier for every language', () => {
    httpLoaderFactory(client).getTranslation('ca').subscribe();

    http.expectOne(`./assets/i18n/ca.json?v=${I18N_VERSION}`).flush({});
  });

  it('the identifier is a hash of the texts, not the package version', () => {
    expect(I18N_VERSION).toMatch(/^[0-9a-f]{16}$/);
  });
});

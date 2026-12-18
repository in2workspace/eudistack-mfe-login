import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { CertificateLoginService } from './certificate-login.service';
import { TenantService } from './tenant.service';
import { environment } from '../../../environments/environment';

function jsonResponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) };
}

describe('CertificateLoginService', () => {
  let service: CertificateLoginService;
  let fetchMock: jest.Mock;
  const originalBaseUrl = environment.cert_base_url;
  const originalLegacyBaseUrl = environment.legacy_cert_base_url;

  beforeEach(() => {
    fetchMock = jest.fn();
    global.fetch = fetchMock;
    TestBed.configureTestingModule({
      providers: [{ provide: TenantService, useValue: { tenant: () => 'cgcom' } }]
    });
    service = TestBed.inject(CertificateLoginService);
  });

  afterEach(() => {
    environment.cert_base_url = originalBaseUrl;
    environment.legacy_cert_base_url = originalLegacyBaseUrl;
  });

  it('should POST the state as a form and the tenant in the query, with CORS and credentials', async () => {
    environment.cert_base_url = 'https://{tenant}-cert.stg.eudistack.net/verifier/';
    fetchMock.mockResolvedValue(jsonResponse(200, { redirect_uri: 'https://portal.example.com/cb?code=c1&state=s1' }));

    await firstValueFrom(service.login('s1'));

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://cgcom-cert.stg.eudistack.net/verifier/api/login/certificate?tenant=cgcom');
    expect(init).toEqual(expect.objectContaining({ method: 'POST', mode: 'cors', credentials: 'include' }));
    expect(init.body).toBeInstanceOf(URLSearchParams);
    expect(init.body.toString()).toBe('state=s1');
  });

  it('should send a CORS simple request, so the browser asks for the certificate on a single connection', async () => {
    environment.cert_base_url = 'https://secure.stg.eudistack.net/verifier';
    environment.legacy_cert_base_url = 'https://secure-d.stg.eudistack.net/verifier';
    fetchMock.mockResolvedValue(jsonResponse(200, { redirect_uri: 'https://portal.example.com/cb?code=c1&state=s1' }));

    await firstValueFrom(service.login('s1', 'dnie'));
    await firstValueFrom(service.login('s1', 'standard'));

    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init.headers).toBeUndefined();
      expect(init.body).toBeInstanceOf(URLSearchParams);
    }
  });

  it('should encode the tenant in the query', async () => {
    environment.cert_base_url = 'https://secure.stg.eudistack.net/verifier';
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: TenantService, useValue: { tenant: () => 'a&b=c' } }]
    });
    fetchMock.mockResolvedValue(jsonResponse(200, { redirect_uri: 'https://portal.example.com/cb?code=c1&state=s1' }));

    await firstValueFrom(TestBed.inject(CertificateLoginService).login('s1'));

    expect(fetchMock.mock.calls[0][0]).toBe('https://secure.stg.eudistack.net/verifier/api/login/certificate?tenant=a%26b%3Dc');
  });

  it('should POST to the DNIe address of the tenant when the DNIe channel is chosen', async () => {
    environment.cert_base_url = 'https://secure.stg.eudistack.net/verifier';
    environment.legacy_cert_base_url = 'https://{tenant}-d.stg.eudistack.net/verifier/';
    fetchMock.mockResolvedValue(jsonResponse(200, { redirect_uri: 'https://portal.example.com/cb?code=c1&state=s1' }));

    await firstValueFrom(service.login('s1', 'dnie'));

    expect(fetchMock.mock.calls[0][0]).toBe('https://cgcom-d.stg.eudistack.net/verifier/api/login/certificate?tenant=cgcom');
  });

  it('should POST to the usual address when no channel is given', async () => {
    environment.cert_base_url = 'https://secure.stg.eudistack.net/verifier';
    environment.legacy_cert_base_url = 'https://secure-d.stg.eudistack.net/verifier';
    fetchMock.mockResolvedValue(jsonResponse(200, { redirect_uri: 'https://portal.example.com/cb?code=c1&state=s1' }));

    await firstValueFrom(service.login('s1'));

    expect(fetchMock.mock.calls[0][0]).toBe('https://secure.stg.eudistack.net/verifier/api/login/certificate?tenant=cgcom');
  });

  it('should offer the DNIe when its address is configured', () => {
    environment.legacy_cert_base_url = 'https://secure-d.stg.eudistack.net/verifier';

    expect(service.dnieAvailable()).toBe(true);
  });

  it.each([
    ['empty', ''],
    ['blank', '  '],
    ['missing', undefined],
    ['left unsubstituted by the deployment', '${LEGACY_CERT_BASE_URL}'],
  ])('should not offer the DNIe when its address is %s', (_, value) => {
    environment.legacy_cert_base_url = value;

    expect(service.dnieAvailable()).toBe(false);
  });

  it('should not call any address through the DNIe channel when its address is not configured', async () => {
    environment.legacy_cert_base_url = '${LEGACY_CERT_BASE_URL}';

    const result = await firstValueFrom(service.login('s1', 'dnie'));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result).toEqual({ reason: 'trust_validation_unavailable' });
  });

  it('should emit the redirect URI when the login is completed', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { redirect_uri: 'https://portal.example.com/cb?code=c1&state=s1' }));

    const result = await firstValueFrom(service.login('s1'));

    expect(result).toEqual({ redirectUri: 'https://portal.example.com/cb?code=c1&state=s1' });
  });

  it('should emit who signed in and with which kind of certificate when the Verifier says so', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, {
      redirect_uri: 'https://portal.example.com/cb?code=c1&state=s1',
      display_name: ' Ana García ',
      certificate_kind: 'dnie',
    }));

    const result = await firstValueFrom(service.login('s1'));

    expect(result).toEqual({
      redirectUri: 'https://portal.example.com/cb?code=c1&state=s1',
      displayName: 'Ana García',
      certificateKind: 'dnie',
    });
  });

  it.each([
    ['an unknown kind of certificate', { display_name: 'Ana García', certificate_kind: 'other' }, { displayName: 'Ana García' }],
    ['a blank name', { display_name: '  ', certificate_kind: 'personal' }, { certificateKind: 'personal' }],
    ['a name that is not text', { display_name: 42 }, {}],
  ])('should leave out %s', async (_, fields, expected) => {
    fetchMock.mockResolvedValue(jsonResponse(200, { redirect_uri: 'https://portal.example.com/cb?code=c1&state=s1', ...fields }));

    const result = await firstValueFrom(service.login('s1'));

    expect(result).toEqual({ redirectUri: 'https://portal.example.com/cb?code=c1&state=s1', ...expected });
  });

  it.each([
    [403, 'certificate_not_natural_person'],
    [403, 'certificate_representative'],
    [403, 'certificate_revoked'],
    [403, 'level_not_met'],
    [404, 'login_not_found'],
    [503, 'trust_validation_unavailable'],
    [400, 'invalid_request'],
    [500, 'internal_error'],
  ])('should emit the code of a %i response (%s)', async (status, reason) => {
    fetchMock.mockResolvedValue(jsonResponse(status, { type: reason }));

    const result = await firstValueFrom(service.login('s1'));

    expect(result).toEqual({ reason });
  });

  it('should treat a network error as certificate_missing, which is what a cancelled certificate picker produces', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    const result = await firstValueFrom(service.login('s1'));

    expect(result).toEqual({ reason: 'certificate_missing' });
  });

  it('should treat an unknown code as internal_error', async () => {
    fetchMock.mockResolvedValue(jsonResponse(403, { type: 'something_new' }));

    const result = await firstValueFrom(service.login('s1'));

    expect(result).toEqual({ reason: 'internal_error' });
  });

  it.each([
    [400, 'invalid_request'],
    [415, 'invalid_request'],
    [429, 'trust_validation_unavailable'],
    [503, 'trust_validation_unavailable'],
    [403, 'internal_error'],
    [502, 'internal_error'],
  ])('should take the reason of a %i response without a JSON body from its status (%s)', async (status, reason) => {
    fetchMock.mockResolvedValue({ ok: false, status, json: () => Promise.reject(new SyntaxError('not json')) });

    const result = await firstValueFrom(service.login('s1'));

    expect(result).toEqual({ reason });
  });

  it('should treat a success response without redirect_uri as internal_error', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, {}));

    const result = await firstValueFrom(service.login('s1'));

    expect(result).toEqual({ reason: 'internal_error' });
  });

  it('should not call the certificate address when it is not configured', async () => {
    environment.cert_base_url = '';

    const result = await firstValueFrom(service.login('s1'));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result).toEqual({ reason: 'trust_validation_unavailable' });
  });

  it('should abort the call when the subscription is cancelled', () => {
    fetchMock.mockReturnValue(new Promise(() => undefined));

    service.login('s1').subscribe().unsubscribe();

    const signal: AbortSignal = fetchMock.mock.calls[0][1].signal;
    expect(signal.aborted).toBe(true);
  });

  it('should remove every trailing slash of the certificate address', async () => {
    environment.cert_base_url = 'https://{tenant}-cert.stg.eudistack.net/verifier///';
    fetchMock.mockResolvedValue(jsonResponse(200, { redirect_uri: 'https://portal.example.com/cb' }));

    await firstValueFrom(service.login('s1'));

    expect(fetchMock.mock.calls[0][0]).toBe('https://cgcom-cert.stg.eudistack.net/verifier/api/login/certificate?tenant=cgcom');
  });

  it('should emit the error when the call cannot be prepared', async () => {
    environment.cert_base_url = 'https://{tenant}-cert.stg.eudistack.net/verifier';
    const failure = new Error('no tenant');
    jest.spyOn(TestBed.inject(TenantService), 'tenant').mockImplementation(() => { throw failure; });

    await expect(firstValueFrom(service.login('s1'))).rejects.toBe(failure);
  });
});

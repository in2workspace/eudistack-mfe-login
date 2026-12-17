import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { TenantService } from './tenant.service';

export const CERTIFICATE_LOGIN_REASONS = [
  'certificate_missing',
  'certificate_not_qualified',
  'certificate_not_natural_person',
  'certificate_representative',
  'certificate_expired',
  'certificate_revoked',
  'trust_validation_unavailable',
  'level_not_met',
  'login_not_found',
  'invalid_request',
  'internal_error',
] as const;

export type CertificateLoginReason = typeof CERTIFICATE_LOGIN_REASONS[number];

export type CertificateChannel = 'standard' | 'dnie';

export const CERTIFICATE_KINDS = ['dnie', 'personal', 'entity_linked'] as const;

export type CertificateKind = typeof CERTIFICATE_KINDS[number];

export interface CertificateLoginSuccess {
  redirectUri: string;
  displayName?: string;
  certificateKind?: CertificateKind;
}

export type CertificateLoginResult =
  | CertificateLoginSuccess
  | { reason: CertificateLoginReason };

const TENANT_PLACEHOLDER = '{tenant}';
const UNSUBSTITUTED_VARIABLE = '${';

@Injectable({ providedIn: 'root' })
export class CertificateLoginService {
  private readonly tenantService = inject(TenantService);

  dnieAvailable(): boolean {
    return this.configuredBaseUrl('dnie') !== '';
  }

  login(state: string, channel: CertificateChannel = 'standard'): Observable<CertificateLoginResult> {
    return new Observable<CertificateLoginResult>(subscriber => {
      const controller = new AbortController();
      this.post(state, channel, controller.signal).then(
        result => {
          subscriber.next(result);
          subscriber.complete();
        },
        error => subscriber.error(error),
      );
      return () => controller.abort();
    });
  }

  private async post(state: string, channel: CertificateChannel, signal: AbortSignal): Promise<CertificateLoginResult> {
    const baseUrl = this.baseUrl(channel);
    if (!baseUrl) {
      return { reason: 'trust_validation_unavailable' };
    }

    let response: Response;
    try {
      response = await fetch(`${baseUrl}/api/login/certificate`, {
        method: 'POST',
        mode: 'cors',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Tenant': this.tenantService.tenant() },
        body: JSON.stringify({ state }),
        signal,
      });
    } catch {
      return { reason: 'certificate_missing' };
    }

    const body = await response.json().catch(() => null);
    if (response.ok && typeof body?.redirect_uri === 'string') {
      return this.toSuccess(body);
    }
    return { reason: this.toReason(body?.type, response.status) };
  }

  private baseUrl(channel: CertificateChannel): string {
    let url = this.configuredBaseUrl(channel).replaceAll(TENANT_PLACEHOLDER, this.tenantService.tenant());
    while (url.endsWith('/')) {
      url = url.slice(0, -1);
    }
    return url;
  }

  private configuredBaseUrl(channel: CertificateChannel): string {
    if (channel === 'standard') {
      return environment.cert_base_url ?? '';
    }
    const legacy = environment.legacy_cert_base_url ?? '';
    return legacy.includes(UNSUBSTITUTED_VARIABLE) ? '' : legacy.trim();
  }

  private toSuccess(body: Record<string, unknown>): CertificateLoginSuccess {
    const success: CertificateLoginSuccess = { redirectUri: body['redirect_uri'] as string };
    const displayName = typeof body['display_name'] === 'string' ? body['display_name'].trim() : '';
    if (displayName) {
      success.displayName = displayName;
    }
    const kind = CERTIFICATE_KINDS.find(known => known === body['certificate_kind']);
    if (kind) {
      success.certificateKind = kind;
    }
    return success;
  }

  private toReason(type: unknown, status: number): CertificateLoginReason {
    const known = CERTIFICATE_LOGIN_REASONS.find(reason => reason === type);
    if (known) {
      return known;
    }
    if (status === 400 || status === 415) {
      return 'invalid_request';
    }
    if (status === 429 || status === 503) {
      return 'trust_validation_unavailable';
    }
    return 'internal_error';
  }
}

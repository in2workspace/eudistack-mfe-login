import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export type LoginMethod = 'wallet' | 'x509';

export interface LoginMethods {
  methods: LoginMethod[];
  essential_level?: string;
}

export interface WalletRequest {
  authRequest: string;
  expires_in: number;
}

@Injectable({ providedIn: 'root' })
export class LoginMethodsService {
  private readonly http = inject(HttpClient);

  getMethods(state: string): Observable<LoginMethods> {
    return this.http.get<LoginMethods>(`${environment.api_base_url}/api/login/methods`, { params: { state } });
  }

  startWallet(state: string): Observable<WalletRequest> {
    return this.http.post<WalletRequest>(`${environment.api_base_url}/api/login/wallet`, null, { params: { state } });
  }

  /**
   * Same-device request: the wallet opens on the device of this browser and returns to it.
   * It needs the `__Host-sso-tx` cookie of the login, so the UI and the Verifier must share
   * the origin. Each call returns a new request; the QR request stays valid in parallel.
   */
  startSameDeviceWallet(state: string): Observable<WalletRequest> {
    return this.http.post<WalletRequest>(`${environment.api_base_url}/api/login/wallet/same-device`, null, {
      params: { state },
      withCredentials: true
    });
  }
}

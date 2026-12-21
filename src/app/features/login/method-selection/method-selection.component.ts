import { Component, computed, CUSTOM_ELEMENTS_SCHEMA, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { LoginMethod } from '../../../core/services/login-methods.service';

export type LoginOption = LoginMethod | 'dnie';

const METHOD_ICONS: Record<LoginOption, string> = {
  x509: 'id-card-outline',
  dnie: 'card-outline',
  wallet: 'wallet-outline',
};

@Component({
  selector: 'app-method-selection',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './method-selection.component.html',
  styleUrls: ['./method-selection.component.scss'],
  schemas: [CUSTOM_ELEMENTS_SCHEMA]
})
export class MethodSelectionComponent {
  readonly methods = input.required<LoginOption[]>();
  readonly levelNoticeKey = input<string | null>(null);
  readonly methodChosen = output<LoginOption>();
  readonly backToApplication = output<void>();
  readonly offersDnie = computed(() => this.methods().includes('dnie'));

  textKey(method: LoginOption): string {
    if (method === 'dnie') return 'login.certificate.dnie';
    if (method === 'x509' && this.offersDnie()) return 'login.certificate.standard';
    return `login.methods.${method}`;
  }

  icon(method: LoginOption): string {
    return method === 'x509' && this.offersDnie() ? 'desktop-outline' : METHOD_ICONS[method];
  }
}

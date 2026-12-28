import { afterNextRender, Component, computed, ElementRef, inject, input, output, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { CertificateChannel } from '../../../core/services/certificate-login.service';

const PIN_WARNING_KEY = 'login.certificate.notCompleted.pinWarning';
const HELP_KEY = 'login.certificate.notCompleted.help';

@Component({
  selector: 'app-certificate-not-completed',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './certificate-not-completed.component.html',
  styleUrls: ['./certificate-not-completed.component.scss']
})
export class CertificateNotCompletedComponent {
  readonly channel = input.required<CertificateChannel>();
  readonly offersOtherChannel = input(false);
  readonly retry = output<CertificateChannel>();
  readonly exit = output<void>();

  readonly otherChannel = computed<CertificateChannel>(() => this.channel() === 'dnie' ? 'standard' : 'dnie');

  private readonly translate = inject(TranslateService);
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');

  constructor() {
    afterNextRender(() => this.title().nativeElement.focus());
  }

  pinWarning(): string | null {
    return this.channel() === 'dnie' ? this.optionalText(PIN_WARNING_KEY) : null;
  }

  help(): string | null {
    return this.optionalText(HELP_KEY);
  }

  private optionalText(key: string): string | null {
    const text = this.translate.instant(key);
    return typeof text === 'string' && text && text !== key ? text : null;
  }
}

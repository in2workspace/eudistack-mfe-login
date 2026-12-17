import { afterNextRender, Component, ElementRef, input, output, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { CertificateKind } from '../../../core/services/certificate-login.service';

@Component({
  selector: 'app-certificate-signed-in',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './certificate-signed-in.component.html',
  styleUrls: ['./certificate-signed-in.component.scss']
})
export class CertificateSignedInComponent {
  readonly displayName = input.required<string>();
  readonly certificateKind = input<CertificateKind | undefined>(undefined);
  readonly continued = output<void>();
  readonly notMe = output<void>();

  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');

  constructor() {
    afterNextRender(() => this.title().nativeElement.focus());
  }
}

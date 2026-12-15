import { Component, computed, CUSTOM_ELEMENTS_SCHEMA, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

export type WalletPlace = 'computer' | 'phone';

const PLACES: WalletPlace[] = ['computer', 'phone'];

const PLACE_ICONS: Record<WalletPlace, string> = {
  computer: 'desktop-outline',
  phone: 'phone-portrait-outline',
};

/** Asks where the user keeps the digital wallet. Both choices have the same size and weight. */
@Component({
  selector: 'app-wallet-place',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './wallet-place.component.html',
  styleUrls: ['./wallet-place.component.scss'],
  schemas: [CUSTOM_ELEMENTS_SCHEMA]
})
export class WalletPlaceComponent {
  /** The place the user chose last time in this browser, or `null`. It goes first. */
  readonly lastPlace = input<WalletPlace | null>(null);
  readonly placeChosen = output<WalletPlace>();
  readonly placeIcons = PLACE_ICONS;

  readonly places = computed<WalletPlace[]>(() => {
    const last = this.lastPlace();
    return last ? [last, ...PLACES.filter(place => place !== last)] : PLACES;
  });
}

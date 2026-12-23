import { Component, computed, CUSTOM_ELEMENTS_SCHEMA, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { DeviceKind } from '../../../core/device/device-kind';

export type WalletPlace = 'computer' | 'phone';

const PLACES: WalletPlace[] = ['computer', 'phone'];

/** `computer` is this device: on a tablet it is named and drawn as a tablet. */
type PlaceText = WalletPlace | 'tablet';

const PLACE_ICONS: Record<PlaceText, string> = {
  computer: 'desktop-outline',
  tablet: 'tablet-portrait-outline',
  phone: 'phone-portrait-outline',
};

/**
 * Asks where the user keeps the digital wallet: this device or the phone. Both choices have the same size and
 * weight. This device is named for what it is (a computer or a tablet). A phone never gets this question.
 */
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
  /** What the user holds. */
  readonly device = input<DeviceKind>('computer');
  readonly placeChosen = output<WalletPlace>();
  readonly placeIcons = PLACE_ICONS;

  /** The key of the texts and icon of a place. */
  textOf(place: WalletPlace): PlaceText {
    return place === 'computer' && this.device() === 'tablet' ? 'tablet' : place;
  }

  readonly places = computed<WalletPlace[]>(() => {
    const last = this.lastPlace();
    return last ? [last, ...PLACES.filter(place => place !== last)] : PLACES;
  });
}

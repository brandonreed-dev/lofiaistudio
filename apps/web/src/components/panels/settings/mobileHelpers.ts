import type { MobileHostInfo, MobilePairing } from '@lofiaistudio/shared';

/**
 * The words the Mobile card prints.
 *
 * Pure and tested, because this is the only place the product explains a split that is easy to
 * get wrong: the phone is a **client**, the computer does the work, and the credential is shown
 * exactly once. A UI that implied otherwise ("enable mobile") would be promising something the
 * build cannot do.
 */

/** Why pairing is unavailable, or `null` when it is available. */
export function pairingBlocker(host: MobileHostInfo | undefined): string | null {
  if (!host) return 'The Studio did not report where it can be reached.';
  return host.pairable ? null : (host.reason ?? 'This Studio cannot be paired right now.');
}

/**
 * The three steps, in the order the user has to do them.
 *
 * The token is deliberately not interpolated here: it is a secret, and a string built for
 * display is exactly how one ends up in a log or a bug report. The card shows it in its own
 * field with its own copy control.
 */
export function pairingChecklist(pairing: MobilePairing): string[] {
  const url = pairing.host.urls[0];
  return [
    url
      ? `On the device, open ${url} in the browser — same network as this computer.`
      : 'On the device, open this Studio’s LAN address in the browser — same network as this computer.',
    `Sign in, and use the device token below when asked for a credential. Its name is “${pairing.label}”.`,
    'Add the page to your home screen for an app-like window. The native app uses the same address and token when it ships; until then the PWA is the supported phone client.',
  ];
}

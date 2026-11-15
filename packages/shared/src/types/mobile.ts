/**
 * Phone and tablet access.
 *
 * The Studio's server cannot run on iOS or Android — it needs `node:sqlite`, a writable
 * filesystem and three native modules — so a mobile client is a **client**: it reaches a
 * Studio running on a computer over the LAN, and authenticates with a credential the user
 * holds (a session or a `lofi_` API token), never with the per-launch transport token that
 * only exists on that machine. `docs/context/mobile.md` states the split in full.
 */

/** Where a paired client can reach this Studio. */
export interface MobileHostInfo {
  /** True when the server is bound to every interface (`LOFIAISTUDIO_LAN`). */
  lanMode: boolean;
  port: number;
  /** IPv4 LAN addresses a device on the same network can use, sorted. */
  addresses: string[];
  /** `http://<address>:<port>` — what the phone's browser is opened on, one per address. */
  urls: string[];
  /** True when pairing can mint a credential right now. */
  pairable: boolean;
  /** Why pairing is unavailable, in the words the Settings card prints. Absent when `pairable`. */
  reason?: string;
}

/** The one-time result of pairing a device. The raw token is never shown again. */
export interface MobilePairing {
  token: string;
  label: string;
  host: MobileHostInfo;
}

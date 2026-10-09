import { lookup } from 'dns/promises';
import { isIP } from 'net';
import { selfOrigin } from './selfOrigin.js';
import { launchToken, TRANSPORT_TOKEN_HEADER } from './transportSecurity.js';

/**
 * SSRF guard for outbound skill requests.
 *
 * `executeHttpSkillRequest` fetches a URL that comes from a skill definition —
 * including skills that arrive inside a shared or imported workflow — so it must
 * not be usable to reach the machine's own services. Blocked: loopback, private,
 * link-local (which covers the `169.254.169.254` cloud-metadata address), CGNAT,
 * unique-local, multicast and reserved ranges, for IPv4 and IPv6.
 *
 * The app's **own** origin is allowed, because `resolveSkillFetchUrl` turns a
 * legacy `/api/...` skill endpoint into a self-call and that has to keep working.
 * Such a request also carries the launch token, since the API it calls is guarded.
 *
 * Redirects are followed by hand so every hop is validated: a public URL that
 * 302s to `http://169.254.169.254/` must not be followed.
 *
 * Known limit: the address is validated by a DNS lookup and `fetch` then performs
 * its own, so a name whose answer changes in between could still land on a blocked
 * address. True pinning needs an `undici` `Agent` (a new dependency); the
 * pre-flight check plus manual redirects close the practical holes.
 */

/** Redirects followed before giving up. */
const MAX_REDIRECTS = 5;

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/** Raised when a URL targets an address the server must not reach. */
export class BlockedTargetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BlockedTargetError';
  }
}

function ipv4Octets(address: string): number[] {
  return address.split('.').map((part) => Number.parseInt(part, 10));
}

function isBlockedIpv4(address: string): boolean {
  const [a = -1, b = -1] = ipv4Octets(address);
  if (a < 0 || b < 0) return true;
  if (a === 0) return true; // 0.0.0.0/8 "this network"
  if (a === 10) return true; // private
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local, incl. cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // private
  if (a === 192 && b === 168) return true; // private
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 192 && b === 0) return true; // IETF protocol assignments / TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a >= 224) return true; // multicast, reserved, broadcast
  return false;
}

/** Expand an IPv6 literal into its eight 16-bit groups, or `undefined`. */
function ipv6Groups(address: string): number[] | undefined {
  const [head, tail] = address.split('::');
  const headGroups = head ? head.split(':').filter(Boolean) : [];
  const tailGroups = tail ? tail.split(':').filter(Boolean) : [];
  if (address.includes('::') && headGroups.length + tailGroups.length > 7) return undefined;
  const fill = address.includes('::') ? 8 - headGroups.length - tailGroups.length : 0;
  const groups = [...headGroups, ...Array.from({ length: fill }, () => '0'), ...tailGroups];
  if (groups.length !== 8) return undefined;
  const parsed = groups.map((group) => Number.parseInt(group || '0', 16));
  return parsed.some((value) => Number.isNaN(value)) ? undefined : parsed;
}

function isBlockedIpv6(address: string): boolean {
  const groups = ipv6Groups(address.toLowerCase());
  if (!groups) return true;
  const [first = 0, second = 0] = groups;

  /** The IPv4 address an IPv4-compatible/-mapped/NAT64 literal carries. */
  const embeddedIpv4 = (): string | undefined => {
    if (!groups.slice(0, 5).every((value) => value === 0)) return undefined;
    if (groups[5] !== 0 && groups[5] !== 0xffff) return undefined;
    const [high = 0, low = 0] = [groups[6] ?? 0, groups[7] ?? 0];
    return `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`;
  };

  const embedded = embeddedIpv4();
  if (embedded && isBlockedIpv4(embedded)) return true;

  // 64:ff9b::/96 NAT64
  if (first === 0x64 && second === 0xff9b) {
    const [high = 0, low = 0] = [groups[6] ?? 0, groups[7] ?? 0];
    if (isBlockedIpv4(`${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`)) return true;
  }
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique-local
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((first & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (first === 0x2002) return true; // 6to4
  return false;
}

/** Whether an IP literal (or an unresolved value) is off limits. */
export function isBlockedAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return isBlockedIpv4(address);
  if (version === 6) return isBlockedIpv6(address);
  return true;
}

/** The app's own origin, which skills may call (see the note at the top). */
function isSelfOrigin(url: URL): boolean {
  try {
    return url.origin.toLowerCase() === new URL(selfOrigin()).origin.toLowerCase();
  } catch {
    return false;
  }
}

/**
 * Validate a URL's scheme and every address its host resolves to, returning the
 * parsed URL so callers can reuse it. Throws `BlockedTargetError` when the target
 * is off limits or cannot be resolved.
 */
export async function assertFetchableUrl(rawUrl: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new BlockedTargetError(`Not a valid absolute URL: ${rawUrl}`);
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new BlockedTargetError(`Unsupported protocol: ${url.protocol}`);
  }
  if (isSelfOrigin(url)) return url;

  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  let addresses: string[];
  if (isIP(hostname)) {
    addresses = [hostname];
  } else {
    try {
      addresses = (await lookup(hostname, { all: true })).map((entry) => entry.address);
    } catch {
      throw new BlockedTargetError(`Cannot resolve host: ${hostname}`);
    }
  }

  // Every answer must be public: a name that resolves to both a public and a
  // private address could otherwise be steered onto the private one.
  const blocked = addresses.filter(isBlockedAddress);
  if (addresses.length === 0) throw new BlockedTargetError(`Cannot resolve host: ${hostname}`);
  if (blocked.length > 0) {
    throw new BlockedTargetError(
      `Refusing to fetch ${hostname}: it resolves to a private, loopback or link-local address (${blocked.join(', ')})`,
    );
  }
  return url;
}

/** Request headers, adding the launch token when the target is this app's API. */
function headersFor(url: URL, headers: RequestInit['headers']): Record<string, string> {
  const merged = { ...(headers as Record<string, string> | undefined) };
  if (isSelfOrigin(url)) merged[TRANSPORT_TOKEN_HEADER] = launchToken();
  return merged;
}

/** `fetch` with the SSRF guard applied to the target *and* to every redirect hop. */
export async function safeFetch(rawUrl: string, init: RequestInit = {}): Promise<Response> {
  let url = await assertFetchableUrl(rawUrl);

  for (let hop = 0; ; hop += 1) {
    const response = await fetch(url, {
      ...init,
      headers: headersFor(url, init.headers),
      redirect: 'manual',
    });

    const location = REDIRECT_STATUSES.has(response.status) ? response.headers.get('location') : null;
    if (!location) return response;

    // Validate the next hop before following it; never leave a body dangling.
    await response.body?.cancel();
    if (hop >= MAX_REDIRECTS) {
      throw new BlockedTargetError(`Too many redirects (limit ${MAX_REDIRECTS})`);
    }
    url = await assertFetchableUrl(new URL(location, url).toString());
  }
}


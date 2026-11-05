/**
 * The social platforms the Socials panel lists, and the ones this build can
 * actually connect to.
 *
 * **Why a table rather than a union plus a switch.** The panel must render a tile,
 * a colour and a reason for a platform it cannot use — the rule
 * `docs/refactor/06-conventions.md` §8 sets ("a control is rendered only when it
 * can act") applied to a *directory*. `IMPLEMENTED_CHANNEL_PLATFORMS` and
 * `CLOUD_PROVIDERS[].implemented` are the same shape for the same reason: an
 * unimplemented entry is listed and explains itself, rather than being absent (so a
 * reader arriving from the design knows why) or present (so they waste a key).
 *
 * **Why only two are implemented.** The other six split into three kinds of obstacle, and the
 * `blocker` text says which — a tile that claims "impossible" about something merely gated is the
 * same failure as inventing a metric:
 *
 *  - **Audit-gated:** YouTube and TikTok. Signing in works from loopback (Google's installed-app flow
 *    takes a loopback redirect; TikTok's Login Kit needs an HTTPS one), but content from an unaudited
 *    client is restricted — YouTube limits uploads from an unaudited project, TikTok pins them to
 *    private — and TikTok also needs the local file uploaded rather than fetched.
 *  - **Not from loopback:** Facebook, Instagram and LinkedIn. Meta *fetches* the media it publishes
 *    ("must be hosted on a publicly accessible server"), and all three require an HTTPS redirect URI
 *    that a loopback-only build cannot receive.
 *
 * **X was in a category of its own and is now implemented.** It documents a PIN-based OAuth 1.0a flow
 * *"for X apps that cannot access or embed a web browser"*, so the callback was never the obstacle:
 * the user pastes a seven-digit PIN back into the dialog, and `services/social/xClient.ts` signs every
 * request with HMAC-SHA1. What it needs is an X developer account with write access.
 *
 * Each row records which, in `blocker`, and `socialPlatformBlocker()` is what the panel renders
 * instead of a Connect button.
 *
 * **Why the credential fields live here.** Every platform asks for a different
 * shape of secret, so a single generic "OAuth token" field (the mock's) would be a
 * field that means something different per row and is correct for none. The dialog
 * renders `def.credentials` — the `credentialFields(platform)` precedent from the
 * chat channels.
 *
 * Read by the server (endpoints, validation) *and* the web panel (labels,
 * colours, the connect dialog), so the two cannot disagree about what a platform
 * needs — `emailProviders.ts` is the same arrangement.
 */

export const SOCIAL_PLATFORMS = [
  'bluesky',
  'reddit',
  'x',
  'youtube',
  'facebook',
  'instagram',
  'linkedin',
  'tiktok',
] as const;

export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

/**
 * A field the connect dialog asks for — and the **name it travels under**.
 *
 * `draftPayload` posts `spec.field` verbatim and the server reads exactly these keys
 * (`SocialAccountInput`), so this union is a wire contract rather than a display vocabulary: `label`
 * is the half a user reads, and `field` is the half a service can act on. Bluesky's secret used to
 * be declared here as `appPassword` while the service read `appSecret`, so a correct app password
 * arrived under a key nothing consumed and was refused as blank.
 */
export type SocialCredentialField =
  'handle' | 'appSecret' | 'clientId' | 'clientSecret' | 'username' | 'password' | 'instanceUrl' | 'tokenSecret';

export interface SocialCredentialSpec {
  field: SocialCredentialField;
  label: string;
  /**
   * A secret is write-only: masked on every read, and **blank on save means
   * "unchanged"** rather than "erase" (`docs/refactor/06-conventions.md` §7).
   */
  secret: boolean;
  required: boolean;
  placeholder?: string;
  hint?: string;
}

export interface SocialPlatformDef {
  id: SocialPlatform;
  label: string;
  /**
   * The protocol family, which is what decides how a client talks to it.
   *
   * - `atproto` — Bluesky: a session per call, no app registration.
   * - `oauth-password` — Reddit: a script app plus the account's own password, no redirect.
   * - `oauth-pin` — X: OAuth 1.0a with a PIN the user pastes back, so no browser callback either.
   * - `oauth-redirect` — needs an HTTPS callback this build cannot receive.
   */
  kind: 'atproto' | 'oauth-password' | 'oauth-pin' | 'oauth-redirect';
  /** Longest post body the platform accepts. Absent = not documented here. */
  postLimitChars?: number;
  /** Whether the platform reports a follower count at all. */
  reportsFollowers: boolean;
  credentials: readonly SocialCredentialSpec[];
  /**
   * A destination the account has to name before anything can be published.
   *
   * Reddit is the reason this exists: a submission goes to a **subreddit** (or to your own
   * profile as `u/name`), and there is no sensible default — guessing one would publish to
   * a stranger's community. Bluesky has no equivalent, so it declares none.
   */
  target?: { label: string; hint: string; placeholder?: string };
  implemented: boolean;
  /** Why this build cannot use the platform. Present exactly when `implemented` is false. */
  blocker?: string;
}

/** The Bluesky field set: a handle and an app password. No app registration, no callback. */
const BLUESKY_CREDENTIALS: readonly SocialCredentialSpec[] = [
  {
    field: 'handle',
    label: 'Handle',
    secret: false,
    required: true,
    placeholder: '@lofi.bsky.social',
    hint: 'Your Bluesky handle, including the leading @.',
  },
  {
    // The field name is the one the account stores and the service reads (`appSecret`); the label is
    // Bluesky's own word for it. Declaring a different name here is how the dialog once posted a key
    // no reader consumed.
    field: 'appSecret',
    label: 'App password',
    secret: true,
    required: true,
    placeholder: 'xxxx-xxxx-xxxx-xxxx',
    hint: 'Bluesky → Settings → App passwords. Create one; your main password is never used.',
  },
];

/**
 * The Reddit field set: a "script" app plus the account it acts as.
 *
 * The **password is used once** to obtain a refresh token and is never stored — only
 * the refresh token is (`socialAccountService`). Reddit's script apps are the one app
 * type that needs no redirect URI, which is what makes this reachable from loopback.
 */
const REDDIT_CREDENTIALS: readonly SocialCredentialSpec[] = [
  {
    field: 'clientId',
    label: 'Client ID',
    secret: false,
    required: true,
    hint: 'From a “script” app at reddit.com/prefs/apps.',
  },
  { field: 'clientSecret', label: 'Client secret', secret: true, required: true },
  { field: 'username', label: 'Reddit username', secret: false, required: true },
  {
    field: 'password',
    label: 'Reddit password',
    secret: true,
    required: true,
    hint: 'Used once to obtain a token. Never stored on the account.',
  },
];

/**
 * The X field set: the user's own OAuth 1.0a app, and nothing else.
 *
 * Only the **consumer key and secret** are asked for. The token pair cannot be typed in — OAuth 1.0a
 * needs a request-token round trip — so `POST /api/social/x/authorize` mints the authorisation URL,
 * the user approves on X, and the PIN they are shown comes back through
 * `POST /api/social/x/complete`, which stores `accessToken` + `tokenSecret`. That is why the two
 * token fields are absent here: they are produced, not entered.
 */
const X_CREDENTIALS: readonly SocialCredentialSpec[] = [
  {
    field: 'clientId',
    label: 'Consumer key',
    secret: false,
    required: true,
    hint: 'From your app at developer.x.com → Keys and tokens. Not a secret.',
  },
  {
    field: 'clientSecret',
    label: 'Consumer secret',
    secret: true,
    required: true,
    hint: 'The app’s API key secret. Stored encrypted; used to sign every request.',
  },
];

/**
 * The platform table.
 *
 * `reportsFollowers` is not cosmetic: the panel's audience figure sums only the
 * accounts that report one and captions the coverage, because Reddit reports karma
 * rather than followers and a `0` there would be a claim, not a measurement.
 */
export const SOCIAL_PLATFORM_DEFS: readonly SocialPlatformDef[] = [
  {
    id: 'bluesky',
    label: 'Bluesky',
    kind: 'atproto',
    postLimitChars: 300,
    reportsFollowers: true,
    credentials: BLUESKY_CREDENTIALS,
    implemented: true,
  },
  {
    id: 'reddit',
    label: 'Reddit',
    kind: 'oauth-password',
    // A Reddit *submission* is a title (≤300) plus a body; the limit here is the title,
    // which is the part a composer can overflow.
    postLimitChars: 300,
    reportsFollowers: false,
    credentials: REDDIT_CREDENTIALS,
    target: {
      label: 'Subreddit',
      hint: 'Where posts go — `r/name`, or `u/yourname` to post to your own profile.',
      placeholder: 'r/lofiaistudio',
    },
    implemented: true,
  },
  {
    id: 'x',
    label: 'X (Twitter)',
    kind: 'oauth-pin',
    postLimitChars: 280,
    reportsFollowers: true,
    credentials: X_CREDENTIALS,
    implemented: true,
  },
  {
    id: 'youtube',
    label: 'YouTube',
    kind: 'oauth-redirect',
    postLimitChars: 5000,
    reportsFollowers: true,
    credentials: [],
    implemented: false,
    blocker:
      'Signing in is not the obstacle: Google’s installed-app flow takes a loopback redirect, so the token can be minted here. What blocks it is YouTube’s compliance audit — uploads from an unaudited project are restricted — plus the quota an upload costs.',
  },
  {
    id: 'facebook',
    label: 'Meta / Facebook',
    kind: 'oauth-redirect',
    postLimitChars: 63206,
    reportsFollowers: true,
    credentials: [],
    implemented: false,
    blocker: 'Meta’s OAuth needs a public HTTPS redirect URI, and this build only binds to loopback.',
  },
  {
    id: 'instagram',
    label: 'Instagram',
    kind: 'oauth-redirect',
    postLimitChars: 2200,
    reportsFollowers: true,
    credentials: [],
    implemented: false,
    blocker:
      'Meta fetches the media it publishes, so the image has to sit on a publicly accessible server at the moment of the attempt — a loopback build cannot serve one. Its OAuth also needs a public HTTPS redirect URI.',
  },
  {
    id: 'linkedin',
    label: 'LinkedIn',
    kind: 'oauth-redirect',
    postLimitChars: 3000,
    reportsFollowers: true,
    credentials: [],
    implemented: false,
    blocker: 'LinkedIn’s OAuth needs a public HTTPS redirect URI, and its posting scope needs app review.',
  },
  {
    id: 'tiktok',
    label: 'TikTok',
    kind: 'oauth-redirect',
    postLimitChars: 2200,
    reportsFollowers: true,
    credentials: [],
    implemented: false,
    blocker:
      'TikTok posts the local file (FILE_UPLOAD), so this is not the public-media-URL problem. Two gates remain: Login Kit needs a registered HTTPS redirect, and content from an unaudited client is restricted to private viewing until the app passes TikTok’s audit.',
  },
];

/** The platforms this build can connect to and publish on. */
export const IMPLEMENTED_SOCIAL_PLATFORMS: readonly SocialPlatform[] = SOCIAL_PLATFORM_DEFS.filter(
  (def) => def.implemented,
).map((def) => def.id);

/** The table is the single source of truth, so it cannot disagree with itself. */
const DEFS_BY_ID = new Map<SocialPlatform, SocialPlatformDef>(SOCIAL_PLATFORM_DEFS.map((def) => [def.id, def]));

/** True for a string the union knows — the guard a route uses on a request body. */
export function isSocialPlatform(value: unknown): value is SocialPlatform {
  return typeof value === 'string' && (SOCIAL_PLATFORMS as readonly string[]).includes(value);
}

/** The row for a platform, or `undefined` for one the union does not know. */
export function socialPlatformDef(platform: SocialPlatform): SocialPlatformDef | undefined {
  return DEFS_BY_ID.get(platform);
}

/** True when this build can connect and publish on the platform. */
export function isSocialPlatformImplemented(platform: SocialPlatform): boolean {
  return DEFS_BY_ID.get(platform)?.implemented === true;
}

/**
 * The fields the connect dialog renders for a platform.
 *
 * Empty for an unimplemented platform — there is no credential shape to ask for,
 * which is why the panel shows the blocker instead of a form.
 */
export function socialCredentialFields(platform: SocialPlatform): readonly SocialCredentialSpec[] {
  return DEFS_BY_ID.get(platform)?.credentials ?? [];
}

/** The secret subset: the fields masked on read and skipped when blank on save. */
export function socialSecretFields(platform: SocialPlatform): readonly SocialCredentialField[] {
  return socialCredentialFields(platform)
    .filter((spec) => spec.secret)
    .map((spec) => spec.field);
}

/** Why this build cannot use a platform; `undefined` when it can. */
export function socialPlatformBlocker(platform: SocialPlatform): string | undefined {
  return DEFS_BY_ID.get(platform)?.blocker;
}

/** The longest post body the platform accepts, when it is documented here. */
export function socialPostLimit(platform: SocialPlatform): number | undefined {
  return DEFS_BY_ID.get(platform)?.postLimitChars;
}

/** Whether the platform reports a follower count (Reddit reports karma instead). */
export function socialReportsFollowers(platform: SocialPlatform): boolean {
  return DEFS_BY_ID.get(platform)?.reportsFollowers === true;
}

/**
 * The destination a platform needs before anything can be published, or `undefined`.
 *
 * The connect dialog renders it, and the composer refuses a target account that has none —
 * because a Reddit submission with no subreddit cannot be published at all, and defaulting
 * one would post into a community nobody chose.
 */
export function socialTargetSpec(platform: SocialPlatform): SocialPlatformDef['target'] {
  return DEFS_BY_ID.get(platform)?.target;
}

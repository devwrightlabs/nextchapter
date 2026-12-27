export interface PiInitConfig {
  version: '2.0';
  sandbox?: true;
}

export interface PiUser {
  uid: string;
  username: string;
}

export interface SandboxDetectContext {
  hostname?: string;
  referrer?: string;
  ancestorOrigins?: readonly string[] | ArrayLike<string>;
}

function isSandboxOrigin(raw: string | undefined | null): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.hostname === 'sandbox.minepi.com';
  } catch {
    return false;
  }
}

export function isPiSandbox(ctx?: SandboxDetectContext): boolean {
  const hostname =
    ctx?.hostname ??
    (typeof window !== 'undefined' && window.location ? window.location.hostname : '');
  if (hostname === 'sandbox.minepi.com') return true;

  const referrer =
    ctx?.referrer ?? (typeof document !== 'undefined' ? document.referrer : '');
  if (isSandboxOrigin(referrer)) return true;

  const ancestors =
    ctx?.ancestorOrigins ??
    (typeof window !== 'undefined' && window.location ? window.location.ancestorOrigins : undefined);
  if (ancestors && typeof ancestors.length === 'number') {
    for (let i = 0; i < ancestors.length; i++) {
      if (isSandboxOrigin(ancestors[i])) return true;
    }
  }
  return false;
}

export function getPiInitConfig(ctx?: SandboxDetectContext): PiInitConfig {
  return isPiSandbox(ctx) ? { version: '2.0', sandbox: true } : { version: '2.0' };
}

let initialized = false;

export function initPiSdk(): boolean {
  if (typeof window === 'undefined') return false;
  const Pi = (window as unknown as { Pi?: { init?: (cfg: PiInitConfig) => void } }).Pi;
  if (!Pi || typeof Pi.init !== 'function') return false;
  if (!initialized) {
    Pi.init(getPiInitConfig());
    initialized = true;
  }
  return true;
}

export async function signInWithPi(): Promise<{ user: PiUser; accessToken: string }> {
  const Pi =
    typeof window !== 'undefined'
      ? (window as unknown as {
          Pi?: {
            authenticate?: (
              scopes: string[],
              onIncompletePaymentFound: (payment: unknown) => void
            ) => Promise<{ user: PiUser; accessToken: string }>;
          };
        }).Pi
      : null;

  if (!Pi || typeof Pi.authenticate !== 'function') {
    throw new Error(
      'Open NextChapter inside Pi Browser or Pi Developer Portal Sandbox to sign in with Pi.'
    );
  }
  initPiSdk();
  const auth = await Promise.race([
    Pi.authenticate(['username'], () => {
      // Incomplete payments are completed non-custodially by the Pi payment callbacks.
    }),
    new Promise<never>((_, reject) => {
      window.setTimeout(() => {
        reject(new Error('Pi sign-in did not finish. Open NextChapter inside Pi Browser and try Sign in with Pi again.'));
      }, 12000);
    }),
  ]);
  // Server-side verification: the Pages Worker checks the token with Pi Platform GET /v2/me.
  // Fail closed: only the server-verified user is accepted. The SDK user is never trusted on its own.
  const verified = await verifyPiAccessToken(auth.accessToken);
  return { user: verified, accessToken: auth.accessToken };
}

const VERIFY_UNAVAILABLE = 'Pi sign-in could not be verified right now. Please try signing in with Pi again.';

/**
 * POST the Pi accessToken to /api/auth/pi for server-side verification.
 * Returns the verified user. Throws when verification is unavailable (network error, 404, 405),
 * when the server rejects the token (401), or when verification fails (502).
 */
export async function verifyPiAccessToken(accessToken: string): Promise<PiUser> {
  let res: Response;
  try {
    res = await fetch('/api/auth/pi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ accessToken }),
    });
  } catch {
    throw new Error(VERIFY_UNAVAILABLE);
  }
  if (res.status === 404 || res.status === 405) throw new Error(VERIFY_UNAVAILABLE);
  const data = (await res.json().catch(() => null)) as
    | { verified?: boolean; user?: { uid?: string; username?: string } }
    | null;
  if (res.ok && data?.verified && data.user?.uid && data.user?.username) {
    return { uid: data.user.uid, username: data.user.username };
  }
  throw new Error('We could not verify your Pi sign-in. Please try signing in with Pi again.');
}

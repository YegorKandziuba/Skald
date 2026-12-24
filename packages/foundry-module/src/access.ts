// Why the browser may keep this Foundry page from reaching the Skald app on the game master's computer.
//
// Chrome, Edge and the other Chromium browsers let a site connect to programs on the computer (localhost) or the
// home network only with the user's permission, and only a secure (https) site may ask for it: a Foundry opened
// by http:// on a server is refused without a question, so the module never reaches the app. A site that asked
// and was told "Block" stays blocked too. The connection just fails either way; this tells the game master why.

/** What keeps the page from the app: an http page, or a permission the user refused. */
export type AccessProblem = { kind: 'insecure'; origin: string } | { kind: 'denied' };

const LOOPBACK = /^(localhost|.*\.localhost|127(?:\.\d+){3}|::1)$/i;
const PRIVATE = /^(10(?:\.\d+){3}|192\.168(?:\.\d+){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d+){2}|169\.254(?:\.\d+){2}|f[cd][0-9a-f]*:.*|fe80:.*|.*\.local)$/i;

const hostOf = (url: string) => {
  try { return new URL(url).hostname.replace(/^\[|\]$/g, ''); } catch { return ''; }
};
export const isLoopback = (host: string) => LOOPBACK.test(host);
const isLocal = (host: string) => isLoopback(host) || PRIVATE.test(host);

/** The app is on this computer or the home network, and the page is not from this computer: the browser has a say. */
export function restricted(appUrl: string, page: Location = location): boolean {
  const target = hostOf(appUrl);
  return !!target && isLocal(target) && !isLoopback(page.hostname.replace(/^\[|\]$/g, ''));
}

/**
 * Why the browser keeps this page from `appUrl`, if it is one of the reasons above (null: none seen; the app may
 * simply not be running). Only a Foundry opened from elsewhere is restricted: one on this very computer is not.
 */
export async function accessProblem(appUrl: string, page: Location = location): Promise<AccessProblem | null> {
  if (!restricted(appUrl, page)) return null;
  const target = hostOf(appUrl);
  if (!window.isSecureContext) return { kind: 'insecure', origin: page.origin };
  // An https page asks once; the answer is kept. Chrome names the permission by the kind of address.
  const names = isLoopback(target) ? ['loopback-network', 'local-network-access'] : ['local-network', 'local-network-access'];
  for (const name of names) {
    try {
      const state = await navigator.permissions.query({ name } as unknown as PermissionDescriptor);
      return state.state === 'denied' ? { kind: 'denied' } : null;
    } catch { /* this browser has no such permission: try the next name */ }
  }
  return null;
}

/** The browser's flags page for the quick fix (Edge has its own address for it). */
export const flagsPage = () => `${/\bEdg\//.test(navigator.userAgent) ? 'edge' : 'chrome'}://flags/#unsafely-treat-insecure-origin-as-secure`;

// Who may talk to the console.
//
// - Only this computer and the home network (Wi-Fi/LAN): addresses from the internet and from VPNs such as
//   Radmin (26.x.x.x, not a private range) are refused.
// - A page from some other site open in the game master's browser must not drive the deck or read the library:
//   requests that carry another site's Origin are refused (only this computer and home-network pages,
//   such as the console itself and Foundry, are trusted).
import { isIP } from 'node:net';
import type { FastifyInstance } from 'fastify';

/** Loopback or a private-network address (IPv4, IPv6, IPv4 mapped into IPv6). */
export function isHomeAddress(raw: string | undefined): boolean {
  if (!raw) return false;
  const ip = raw.startsWith('::ffff:') ? raw.slice(7) : raw;
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number) as [number, number];
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  if (isIP(ip) === 6) {
    const low = ip.toLowerCase();
    return low === '::1' || low.startsWith('fc') || low.startsWith('fd') || low.startsWith('fe80:');
  }
  return false;
}

/** A page origin we trust: this computer or the home network (console, Foundry), by name or address. */
export function isTrustedOrigin(origin: string | undefined): boolean {
  if (!origin || origin === 'null') return !origin; // "null" comes from sandboxed or file pages
  try {
    const host = new URL(origin).hostname.replace(/^\[|\]$/g, '');
    if (host === 'localhost' || host.endsWith('.localhost')) return true;
    return isIP(host) ? isHomeAddress(host) : false;
  } catch {
    return false;
  }
}

/** The origin of a page address ("https://vtt.example.com/game" → "https://vtt.example.com"), or null. */
export function originOf(url: string): string | null {
  try { return url.trim() ? new URL(url.trim()).origin : null; } catch { return null; }
}

/**
 * `extraOrigins`: pages trusted besides this computer and the home network — the Foundry the game master
 * plays in when it runs on a server (upload mode). Trusted pages may also read the deck's files (CORS):
 * the module downloads tracks from here to upload them into Foundry.
 */
export function registerGuard(app: FastifyInstance, log: (msg: string) => void, extraOrigins: string[] = []) {
  app.addHook('onRequest', async (req, reply) => {
    const ip = req.socket.remoteAddress;
    if (!isHomeAddress(ip)) {
      log(`Отклонено подключение не из домашней сети: ${ip} ${req.method} ${req.url}`);
      return reply.code(403).send({ error: 'Пульт доступен только с этого компьютера и из домашней сети' });
    }
    const origin = req.headers.origin;
    if (origin !== undefined && !isTrustedOrigin(origin) && !extraOrigins.includes(origin)) {
      log(`Отклонён запрос со стороннего сайта: ${origin} ${req.method} ${req.url}`);
      return reply.code(403).send({ error: 'Запрос со стороннего сайта отклонён' });
    }
    if (origin && origin !== 'null') {
      reply.header('Access-Control-Allow-Origin', origin);
      reply.header('Vary', 'Origin');
      if (req.method === 'OPTIONS') {
        // Preflight, including Chrome's check before a public site reaches this computer.
        reply.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE');
        reply.header('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] ?? 'content-type');
        if (req.headers['access-control-request-private-network']) reply.header('Access-Control-Allow-Private-Network', 'true');
        return reply.code(204).send();
      }
    }
  });
}

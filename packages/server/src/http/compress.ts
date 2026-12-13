// Packed answers: the library list, waveforms and other JSON leave packed (Brotli, or gzip for an older browser)
// when the browser says it can unpack them. A library of 3000 tracks is 2.3 MB as text and about 70 KB packed,
// which is what a phone over Wi-Fi notices. Files (audio, covers, the console's own scripts) are not touched here:
// audio and pictures are packed already, and the console's scripts come packed from the build.
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';
import type { FastifyInstance, FastifyReply } from 'fastify';

const brotliAsync = promisify(brotliCompress);
const gzipAsync = promisify(gzip);
/** Smaller answers are not worth packing. */
const MIN_BYTES = 1024;
const PACKABLE = /json|text\/|javascript|svg/;

/** The packing the browser accepts, Brotli first; null when it accepts neither (or the request is not from a browser). */
export function pickEncoding(accept: string | undefined): 'br' | 'gzip' | null {
  if (!accept) return null;
  const ok = new Set<string>();
  for (const part of accept.toLowerCase().split(',')) {
    const [name, ...params] = part.trim().split(';');
    const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
    if (name && (!q || Number(q.slice(2)) > 0)) ok.add(name.trim());
  }
  return ok.has('br') ? 'br' : ok.has('gzip') ? 'gzip' : null;
}

function varyOnEncoding(reply: FastifyReply) {
  const vary = reply.getHeader('vary');
  const list = (Array.isArray(vary) ? vary.join(',') : String(vary ?? '')).toLowerCase();
  if (!vary) reply.header('vary', 'Accept-Encoding');
  else if (!list.includes('accept-encoding') && list.trim() !== '*') reply.header('vary', `${String(vary)}, Accept-Encoding`);
}

export function registerCompression(app: FastifyInstance) {
  app.addHook('onSend', async (req, reply, payload) => {
    // Streams are files; something already packed stays as it is.
    if (typeof payload !== 'string' && !Buffer.isBuffer(payload)) return payload;
    if (reply.getHeader('content-encoding')) return payload;
    if (!PACKABLE.test(String(reply.getHeader('content-type') ?? ''))) return payload;
    const size = Buffer.byteLength(payload);
    if (size < MIN_BYTES) return payload;
    varyOnEncoding(reply);
    const encoding = pickEncoding(req.headers['accept-encoding']);
    if (!encoding) return payload;
    // Quality 4 of 11: nearly the size of the best, at a small part of the time (a few milliseconds for the library).
    const packed = encoding === 'br'
      ? await brotliAsync(payload, { params: { [constants.BROTLI_PARAM_QUALITY]: 4, [constants.BROTLI_PARAM_SIZE_HINT]: size } })
      : await gzipAsync(payload, { level: 6 });
    reply.header('content-encoding', encoding);
    reply.removeHeader('content-length');
    return packed;
  });
}

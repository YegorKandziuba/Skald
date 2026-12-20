// The import of the world's playlists takes in sounds the deck's library lacks: the game master's client downloads
// each one from Foundry (its own server, The Forge, any address Foundry plays) and sends it as it is to the deck
// app on this computer. Two at a time; nothing in Foundry changes.
import type { SoundFetchItem } from '@skald/shared';

const PARALLEL = 2;

interface Job { token: string; item: SoundFetchItem }

export class SoundFetcher {
  #queue: Job[] = [];
  #active = 0;

  constructor(private readonly send: (msg: unknown) => void, private readonly httpBase: () => string) {}

  request(token: string, items: SoundFetchItem[]) {
    // Said at once: the deck knows this module can download (an older one stays silent).
    this.send({ type: 'foundry.sounds.ack', token });
    this.#queue.push(...items.map((item) => ({ token, item })));
    this.#work();
  }

  /** The link to the deck dropped: the import there has failed these already. */
  reset() {
    this.#queue = [];
  }

  #work() {
    while (this.#active < PARALLEL && this.#queue.length) {
      const job = this.#queue.shift()!;
      this.#active++;
      void this.#fetch(job).finally(() => { this.#active--; this.#work(); });
    }
  }

  async #fetch({ token, item }: Job) {
    try {
      // The same address Foundry itself plays the sound from.
      const res = await fetch(new URL(item.src, document.baseURI));
      if (!res.ok) throw new Error(`Foundry ответил ${res.status}`);
      const body = await res.blob();
      const sent = await fetch(new URL(`api/foundry/sounds/${encodeURIComponent(token)}/${encodeURIComponent(item.key)}`, this.httpBase()), {
        method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body,
      });
      // The deck says itself what went wrong on its side.
      if (!sent.ok && sent.status !== 400) throw new Error(`приложение ответило ${sent.status}`);
    } catch (err) {
      const message = (err as Error).message || String(err);
      console.warn(`Skald | не скачал ${item.src} из Foundry:`, message);
      this.send({ type: 'foundry.sounds.failed', token, key: item.key, error: message });
    }
  }
}

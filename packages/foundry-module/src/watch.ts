// Waiting for the Skald app while it is not running.
//
// Every connection that fails leaves a red line in the browser's console, and a page cannot prevent it: with the app
// off, the console filled up with them. A shared worker has a console of its own, so it knocks instead of the page:
// often, unseen, and the page connects only when the app has answered.
import { restricted } from './access.ts';

/** The worker knocks this often. */
const KNOCK_MS = 3000;
/** And the first time after this: an app that is just closing still answers for a moment. */
const FIRST_KNOCK_MS = 1000;
/** Set once the worker has reached the app in this browser. */
const PROVEN_KEY = 'skald.watch';

// The worker is told an address to knock at (null: stop), says "ready" when it runs and "up" each time it gets through.
const SOURCE = `onconnect = (e) => {
  const page = e.ports[0];
  let run = 0, timer;
  const knock = (url, mine) => {
    let ws;
    const again = () => { if (mine === run) timer = setTimeout(knock, ${KNOCK_MS}, url, mine); };
    try { ws = new WebSocket(url); } catch { return; }
    ws.onopen = () => { ws.close(); if (mine === run) page.postMessage('up'); };
    ws.onclose = again;
  };
  page.onmessage = ({ data }) => { run++; clearTimeout(timer); if (data) timer = setTimeout(knock, ${FIRST_KNOCK_MS}, data, run); };
  page.postMessage('ready');
};`;

export class AppWatch {
  #port: MessagePort | null = null;
  #ready = false;
  #proven = false;

  /** `onUp`: the app answered. */
  constructor(private readonly url: () => string, private readonly onUp: () => void) {
    try { this.#proven = localStorage.getItem(PROVEN_KEY) === '1'; } catch { /* no storage */ }
    try {
      const src = URL.createObjectURL(new Blob([SOURCE], { type: 'text/javascript' }));
      this.#port = new SharedWorker(src).port;
      this.#port.onmessage = ({ data }: MessageEvent<unknown>) => {
        if (data === 'ready') { this.#ready = true; URL.revokeObjectURL(src); }
        if (data === 'up') { this.#prove(); this.onUp(); }
      };
    } catch { /* no shared workers here (some phones, a strict server): the page knocks by itself */ }
  }

  /**
   * Whether the worker can be left to find the app. A Foundry opened from elsewhere needs the browser's permission to
   * reach this computer, and a worker cannot ask for it or may be refused even so: there it has to have got through once.
   */
  get reliable() { return this.#ready && (this.#proven || !restricted(this.url())); }
  get proven() { return this.#proven; }

  start() { this.#port?.postMessage(this.url()); }
  stop() { this.#port?.postMessage(null); }

  #prove() {
    if (this.#proven) return;
    this.#proven = true;
    try { localStorage.setItem(PROVEN_KEY, '1'); } catch { /* no storage */ }
  }
}

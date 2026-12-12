// Upload mode (Foundry runs on a server or The Forge): the game master's client downloads each ready track from
// the deck app on this computer and uploads it into Foundry with Foundry's own file upload, then tells the deck
// where Foundry put it. Two files at a time; loop clips jump the queue, a loop is waiting for them.
import type { UploadItem } from '@skald/shared';

const PARALLEL = 2;

/** Foundry's file picker class (v13+), with the static browse/createDirectory/upload helpers. */
function filePicker(): any {
  return (foundry.applications as any).apps?.FilePicker?.implementation ?? (globalThis as any).FilePicker;
}

/** Where uploads go: The Forge has its own storage, everything else uses the server's Data folder. */
function storageSource(): string {
  return (globalThis as any).ForgeVTT?.usingTheForge ? 'forgevtt' : 'data';
}

export class Uploader {
  #queue: UploadItem[] = [];
  #active = 0;
  #generation = 0;
  /** Uploaded and failed since this page loaded (for the panel). */
  done = 0;
  failed = 0;
  onChange: (() => void) | null = null;

  constructor(private readonly send: (msg: unknown) => void, private readonly httpBase: () => string) {}

  /** Files queued here or being uploaded right now. */
  get busy() { return this.#queue.length + this.#active; }

  /** The deck says which folder is its own: make sure it exists and report what is already in it. */
  async configure(folder: string) {
    this.reset();
    const source = storageSource();
    await this.#ensureDir(source, folder);
    await this.#ensureDir(source, `${folder}/loops`);
    const files: Record<string, string> = {};
    try {
      const listing = await filePicker().browse(source, folder);
      for (const p of listing.files as string[]) files[decodeURIComponent(p.split('/').pop() ?? p)] = p;
    } catch (err) {
      console.warn('Skald | не удалось прочитать папку в Foundry', err);
    }
    this.send({ type: 'foundry.storage', files });
  }

  request(items: UploadItem[]) {
    for (const it of items) {
      if (this.#queue.some((q) => q.key === it.key)) continue;
      // A loop clip is awaited by a loop that is about to start: it goes first.
      if (it.key.startsWith('f:')) this.#queue.unshift(it);
      else this.#queue.push(it);
    }
    this.#work();
  }

  /** The link to the deck dropped: whatever was queued will be asked for again. */
  reset() {
    this.#queue = [];
    this.#generation++;
    this.onChange?.();
  }

  #work() {
    while (this.#active < PARALLEL && this.#queue.length) {
      const item = this.#queue.shift()!;
      const generation = this.#generation;
      this.#active++;
      void this.#upload(item, generation).finally(() => {
        this.#active--;
        this.onChange?.();
        this.#work();
      });
    }
    this.onChange?.();
  }

  async #upload(item: UploadItem, generation: number) {
    try {
      const res = await fetch(new URL(item.url, this.httpBase()));
      if (!res.ok) throw new Error(`приложение ответило ${res.status}`);
      const file = new File([await res.blob()], item.name, { type: 'audio/ogg' });
      const reply = await filePicker().upload(storageSource(), item.dir, file, {}, { notify: false });
      if (!reply?.path) throw new Error(reply?.message || 'Foundry не принял файл');
      this.done++;
      if (generation === this.#generation) this.send({ type: 'foundry.uploaded', key: item.key, path: reply.path });
    } catch (err) {
      this.failed++;
      const message = (err as Error).message || String(err);
      console.warn(`Skald | не загрузил ${item.name} в Foundry:`, message);
      if (generation === this.#generation) this.send({ type: 'foundry.uploadFailed', key: item.key, error: message });
    }
  }

  async #ensureDir(source: string, dir: string) {
    try {
      await filePicker().browse(source, dir);
    } catch {
      try { await filePicker().createDirectory(source, dir, {}); } catch (err) { console.warn(`Skald | не удалось создать папку ${dir}`, err); }
    }
  }
}

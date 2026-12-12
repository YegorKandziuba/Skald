// A small job queue with a fixed concurrency and de-duplication by key.
export class JobQueue {
  #pending: { key: string; run: () => Promise<void> }[] = [];
  #keys = new Set<string>();
  #active = 0;
  done = 0;
  failed = 0;

  constructor(private readonly concurrency: number, private readonly onChange: () => void = () => {}) {}

  get queued() { return this.#pending.length; }
  get active() { return this.#active; }

  push(key: string, run: () => Promise<void>) {
    if (this.#keys.has(key)) return;
    this.#keys.add(key);
    this.#pending.push({ key, run });
    this.onChange();
    this.#pump();
  }

  #pump() {
    while (this.#active < this.concurrency && this.#pending.length) {
      const job = this.#pending.shift()!;
      this.#active++;
      job.run()
        .then(() => { this.done++; })
        .catch(() => { this.failed++; })
        .finally(() => {
          this.#active--;
          this.#keys.delete(job.key);
          this.onChange();
          this.#pump();
        });
    }
  }
}

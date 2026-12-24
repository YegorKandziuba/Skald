// A small job queue with a fixed concurrency and de-duplication by key.
export class JobQueue {
  #pending: { key: string; run: () => Promise<void> }[] = [];
  #keys = new Set<string>();
  #active = 0;
  #closed = false;
  #idle: (() => void)[] = [];
  done = 0;
  failed = 0;

  constructor(private readonly concurrency: number, private readonly onChange: () => void = () => {}) {}

  get queued() { return this.#pending.length; }
  get active() { return this.#active; }

  push(key: string, run: () => Promise<void>) {
    if (this.#closed || this.#keys.has(key)) return;
    this.#keys.add(key);
    this.#pending.push({ key, run });
    this.onChange();
    this.#pump();
  }

  /** Take no more jobs and forget the waiting ones; resolves once those under way have ended. */
  close(): Promise<void> {
    this.#closed = true;
    this.#pending = [];
    return this.#active === 0 ? Promise.resolve() : new Promise((done) => this.#idle.push(done));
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
          if (this.#active === 0) for (const done of this.#idle.splice(0)) done();
        });
    }
  }
}

/** At most `limit` tasks at once; the rest wait their turn in order. `idle()` resolves once none run or wait. */
export class Limiter {
  #active = 0;
  #waiting: (() => void)[] = [];
  #idle: (() => void)[] = [];

  constructor(private readonly limit: number) {}

  /** Running and waiting tasks. */
  get busy() { return this.#active + this.#waiting.length; }

  async run<T>(task: () => Promise<T>): Promise<T> {
    // A finished task hands its place straight to the next one, so a newcomer never slips past the limit.
    if (this.#active >= this.limit) await new Promise<void>((go) => this.#waiting.push(go));
    else this.#active++;
    try {
      return await task();
    } finally {
      const next = this.#waiting.shift();
      if (next) next();
      else if (--this.#active === 0) for (const done of this.#idle.splice(0)) done();
    }
  }

  idle(): Promise<void> {
    return this.busy === 0 ? Promise.resolve() : new Promise((done) => this.#idle.push(done));
  }
}

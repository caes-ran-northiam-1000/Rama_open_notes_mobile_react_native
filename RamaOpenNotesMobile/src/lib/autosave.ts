export type AutosaveWriter<P extends object> = (patch: Partial<P>) => void | Promise<void>;

/**
 * Coalesces field patches and serializes their writes without owning timers or I/O.
 * A failed write leaves every unsaved field pending for the next flush.
 */
export class PendingAutosave<P extends object> {
  private pending: Partial<P> = {};
  private inFlight: Promise<void> | null = null;

  get hasPending(): boolean {
    return Object.keys(this.pending).length > 0;
  }

  get snapshot(): Partial<P> {
    return { ...this.pending };
  }

  enqueue(patch: Partial<P>): void {
    if (Object.keys(patch).length) Object.assign(this.pending, patch);
  }

  flush(write: AutosaveWriter<P>): Promise<void> {
    if (this.inFlight) return this.inFlight;
    if (!this.hasPending) return Promise.resolve();

    const patch = { ...this.pending };
    let result: Promise<void>;
    try {
      // Apply synchronous store updates before returning, but settle only after
      // the writer's durable work completes.
      result = Promise.resolve(write(patch)).then(() => {
        for (const key of Object.keys(patch) as (keyof P)[]) {
          // An edit made during the write must remain pending.
          if (Object.is(this.pending[key], patch[key])) delete this.pending[key];
        }
      });
    } catch (error) {
      result = Promise.reject(error);
    }

    this.inFlight = result;
    const clear = () => { if (this.inFlight === result) this.inFlight = null; };
    void result.then(clear, clear);
    return result;
  }
}

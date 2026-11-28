/** Wait for every started write before throwing the first rejection in job order. */
export async function settleAll(jobs: readonly PromiseLike<unknown>[]): Promise<void> {
  const results = await Promise.allSettled(jobs);
  for (const result of results) {
    if (result.status === "rejected") throw result.reason;
  }
}

/** Serializes persistence runs without letting a rejected run poison the queue. */
export class PersistenceQueue {
  private tail: Promise<void> = Promise.resolve();

  enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.tail.then(operation);
    this.tail = result.then(() => undefined, () => undefined);
    return result;
  }

  whenIdle(): Promise<void> {
    return this.tail;
  }
}

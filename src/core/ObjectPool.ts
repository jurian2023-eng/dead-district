/**
 * Generic object pool. Objects are created up-front (or lazily up to `max`)
 * and recycled to avoid GC spikes on mobile browsers.
 */
export class ObjectPool<T> {
  private free: T[] = [];
  private created = 0;
  readonly active = new Set<T>();

  constructor(
    private readonly factory: () => T,
    private readonly reset: (obj: T) => void,
    readonly max: number,
    prewarm = 0,
  ) {
    for (let i = 0; i < Math.min(prewarm, max); i++) {
      this.free.push(factory());
      this.created++;
    }
  }

  /** Returns a pooled object, or null when the pool is exhausted. */
  acquire(): T | null {
    let obj = this.free.pop();
    if (!obj) {
      if (this.created >= this.max) return null;
      obj = this.factory();
      this.created++;
    }
    this.active.add(obj);
    return obj;
  }

  release(obj: T): void {
    if (!this.active.delete(obj)) return;
    this.reset(obj);
    this.free.push(obj);
  }

  releaseAll(): void {
    for (const o of [...this.active]) this.release(o);
  }

  get activeCount(): number {
    return this.active.size;
  }
  get totalCreated(): number {
    return this.created;
  }
}

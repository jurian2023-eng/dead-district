/**
 * Uniform-grid spatial hash for dynamic circle entities (zombies).
 * Rebuilt every simulation step: O(n) insert, ~O(k) neighbourhood queries.
 * Uses flat arrays to avoid per-frame allocations.
 */
export interface HashItem {
  x: number;
  z: number;
  radius: number;
}

export class SpatialHash<T extends HashItem> {
  private cells = new Map<number, T[]>();
  private pool: T[][] = [];
  private readonly inv: number;

  constructor(readonly cellSize = 2) {
    this.inv = 1 / cellSize;
  }

  private key(cx: number, cz: number): number {
    return ((cx + 32768) << 16) | ((cz + 32768) & 0xffff);
  }

  clear(): void {
    for (const arr of this.cells.values()) {
      arr.length = 0;
      this.pool.push(arr);
    }
    this.cells.clear();
  }

  insert(item: T): void {
    const k = this.key(Math.floor(item.x * this.inv), Math.floor(item.z * this.inv));
    let arr = this.cells.get(k);
    if (!arr) {
      arr = this.pool.pop() ?? [];
      this.cells.set(k, arr);
    }
    arr.push(item);
  }

  /** Collect items whose cell overlaps the query circle into `out`. Returns out. */
  query(x: number, z: number, r: number, out: T[]): T[] {
    out.length = 0;
    const minX = Math.floor((x - r) * this.inv), maxX = Math.floor((x + r) * this.inv);
    const minZ = Math.floor((z - r) * this.inv), maxZ = Math.floor((z + r) * this.inv);
    for (let cx = minX; cx <= maxX; cx++) {
      for (let cz = minZ; cz <= maxZ; cz++) {
        const arr = this.cells.get(this.key(cx, cz));
        if (arr) for (let i = 0; i < arr.length; i++) out.push(arr[i]);
      }
    }
    return out;
  }
}

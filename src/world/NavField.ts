import type { CollisionWorld } from './CollisionWorld';

/**
 * Flow-field navigation. A Dijkstra distance field is computed from the player's cell over a
 * walkability grid derived from the static collision world. Every zombie then samples the
 * gradient at its own cell – O(1) per agent, so hundreds of agents path around obstacles cheaply.
 */
export class NavField {
  readonly cols: number;
  readonly rows: number;
  readonly blocked: Uint8Array;
  readonly dist: Float32Array;
  readonly dirX: Float32Array;
  readonly dirZ: Float32Array;
  private heap: Int32Array;
  private heapKeys: Float32Array;
  private heapSize = 0;
  private targetCell = -1;
  readonly minX: number;
  readonly minZ: number;

  constructor(private readonly world: CollisionWorld, readonly cellSize = 1, agentRadius = 0.45) {
    const b = world.bounds;
    this.minX = b.minX;
    this.minZ = b.minZ;
    this.cols = Math.ceil((b.maxX - b.minX) / cellSize);
    this.rows = Math.ceil((b.maxZ - b.minZ) / cellSize);
    const n = this.cols * this.rows;
    this.blocked = new Uint8Array(n);
    this.dist = new Float32Array(n);
    this.dirX = new Float32Array(n);
    this.dirZ = new Float32Array(n);
    this.heap = new Int32Array(n * 4);
    this.heapKeys = new Float32Array(n * 4);
    for (let r = 0; r < this.rows; r++)
      for (let c = 0; c < this.cols; c++) {
        const x = this.minX + (c + 0.5) * cellSize, z = this.minZ + (r + 0.5) * cellSize;
        this.blocked[r * this.cols + c] = this.world.overlaps(x, z, agentRadius) ? 1 : 0;
      }
  }

  cellOf(x: number, z: number): number {
    const c = Math.floor((x - this.minX) / this.cellSize);
    const r = Math.floor((z - this.minZ) / this.cellSize);
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return -1;
    return r * this.cols + c;
  }

  isWalkable(x: number, z: number): boolean {
    const i = this.cellOf(x, z);
    return i >= 0 && this.blocked[i] === 0;
  }

  /** Distance (path length in metres) from a point to the current target; Infinity if unreachable. */
  distanceAt(x: number, z: number): number {
    const i = this.cellOf(x, z);
    return i < 0 ? Infinity : this.dist[i];
  }

  /** Recompute the field towards (x,z). Skips work if the target cell did not change. */
  update(x: number, z: number, force = false): boolean {
    let start = this.cellOf(x, z);
    if (start < 0) return false;
    if (this.blocked[start]) start = this.nearestFree(start);
    if (start < 0 || (start === this.targetCell && !force)) return false;
    this.targetCell = start;
    const { cols, rows, dist, blocked } = this;
    dist.fill(Infinity);
    dist[start] = 0;
    this.heapSize = 0;
    this.push(start, 0);
    while (this.heapSize > 0) {
      const d0 = this.heapKeys[0];
      const cur = this.pop();
      if (d0 > dist[cur]) continue;
      const cr = (cur / cols) | 0, cc = cur - cr * cols;
      for (let dr = -1; dr <= 1; dr++)
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const nr = cr + dr, nc = cc + dc;
          if (nr < 0 || nc < 0 || nr >= rows || nc >= cols) continue;
          const ni = nr * cols + nc;
          if (blocked[ni]) continue;
          if (dr && dc && (blocked[cr * cols + nc] || blocked[nr * cols + cc])) continue; // no corner cutting
          const nd = d0 + (dr && dc ? Math.SQRT2 : 1);
          if (nd < dist[ni]) {
            dist[ni] = nd;
            this.push(ni, nd);
          }
        }
    }
    // gradient: point each cell to its lowest-distance neighbour
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        this.dirX[i] = this.dirZ[i] = 0;
        if (blocked[i] || dist[i] === Infinity || dist[i] === 0) continue;
        let best = dist[i], bx = 0, bz = 0;
        for (let dr = -1; dr <= 1; dr++)
          for (let dc = -1; dc <= 1; dc++) {
            if (!dr && !dc) continue;
            const nr = r + dr, nc = c + dc;
            if (nr < 0 || nc < 0 || nr >= rows || nc >= cols) continue;
            const ni = nr * cols + nc;
            if (blocked[ni]) continue;
            if (dr && dc && (blocked[r * cols + nc] || blocked[nr * cols + c])) continue;
            if (dist[ni] < best) {
              best = dist[ni];
              bx = dc;
              bz = dr;
            }
          }
        const l = Math.hypot(bx, bz) || 1;
        this.dirX[i] = bx / l;
        this.dirZ[i] = bz / l;
      }
    return true;
  }

  private nearestFree(i: number): number {
    const cr = (i / this.cols) | 0, cc = i - cr * this.cols;
    for (let rad = 1; rad < 6; rad++)
      for (let dr = -rad; dr <= rad; dr++)
        for (let dc = -rad; dc <= rad; dc++) {
          const r = cr + dr, c = cc + dc;
          if (r < 0 || c < 0 || r >= this.rows || c >= this.cols) continue;
          const j = r * this.cols + c;
          if (!this.blocked[j]) return j;
        }
    return -1;
  }

  private push(i: number, k: number): void {
    let n = this.heapSize++;
    const h = this.heap, hk = this.heapKeys;
    while (n > 0) {
      const p = (n - 1) >> 1;
      if (hk[p] <= k) break;
      h[n] = h[p];
      hk[n] = hk[p];
      n = p;
    }
    h[n] = i;
    hk[n] = k;
  }

  private pop(): number {
    const h = this.heap, hk = this.heapKeys;
    const top = h[0];
    const last = --this.heapSize;
    const li = h[last], lk = hk[last];
    let n = 0;
    for (;;) {
      let c = 2 * n + 1;
      if (c >= last) break;
      if (c + 1 < last && hk[c + 1] < hk[c]) c++;
      if (hk[c] >= lk) break;
      h[n] = h[c];
      hk[n] = hk[c];
      n = c;
    }
    h[n] = li;
    hk[n] = lk;
    return top;
  }
}

export interface SpatialItem {
  numericId: number;
  x: number;
  z: number;
}

/**
 * Uniform 2D Spatial Partitioning Grid for Server-Light Area-of-Interest (AOI) management.
 * Default cell size 20m -> 3x3 neighborhood covers 60m x 60m around each player.
 */
export class SpatialGrid<T extends SpatialItem> {
  private readonly cellSize: number;
  private readonly cells = new Map<string, Map<number, T>>();
  private readonly entityCell = new Map<number, string>();

  constructor(cellSize = 20) {
    this.cellSize = cellSize;
  }

  cellCoords(x: number, z: number): { cx: number; cz: number; key: string } {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    return { cx, cz, key: `${cx}:${cz}` };
  }

  upsert(item: T): void {
    const { key } = this.cellCoords(item.x, item.z);
    const prevKey = this.entityCell.get(item.numericId);
    if (prevKey && prevKey !== key) {
      const prevBucket = this.cells.get(prevKey);
      if (prevBucket) {
        prevBucket.delete(item.numericId);
        if (prevBucket.size === 0) this.cells.delete(prevKey);
      }
    }
    let bucket = this.cells.get(key);
    if (!bucket) {
      bucket = new Map<number, T>();
      this.cells.set(key, bucket);
    }
    bucket.set(item.numericId, item);
    this.entityCell.set(item.numericId, key);
  }

  remove(numericId: number): void {
    const prevKey = this.entityCell.get(numericId);
    if (!prevKey) return;
    const bucket = this.cells.get(prevKey);
    if (bucket) {
      bucket.delete(numericId);
      if (bucket.size === 0) this.cells.delete(prevKey);
    }
    this.entityCell.delete(numericId);
  }

  queryNeighborhood(x: number, z: number, cellRadius = 1): T[] {
    const { cx, cz } = this.cellCoords(x, z);
    const result: T[] = [];
    for (let dx = -cellRadius; dx <= cellRadius; dx++) {
      for (let dz = -cellRadius; dz <= cellRadius; dz++) {
        const bucket = this.cells.get(`${cx + dx}:${cz + dz}`);
        if (!bucket) continue;
        for (const item of bucket.values()) {
          result.push(item);
        }
      }
    }
    return result;
  }

  getActiveCellCount(): number {
    return this.cells.size;
  }

  clear(): void {
    this.cells.clear();
    this.entityCell.clear();
  }
}

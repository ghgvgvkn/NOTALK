// GEOSPATIAL INDEX — the thing that makes dispatch scale like Uber.
//
// Instead of scanning every driver in the country, we bucket drivers into map
// cells and, when a request arrives, only look at the pickup's cell and the
// rings of cells around it — expanding outward until we have enough candidates.
// Lookup becomes O(nearby drivers), not O(whole fleet).
//
// `GridIndex` divides the map into fixed metric squares ("rectangles") — the
// simplest real spatial index, dependency-free so the engine stays portable.
// It exposes the SAME interface Uber's H3 uses, so production swaps in an
// H3Index backed by h3-js with zero changes to the matcher:
//     cellOf(p)      → h3.latLngToCell(p.lat, p.lng, RES)      // RES 8 ≈ 0.7 km²
//     shell(p, k)    → h3.gridRingUnsafe(h3.latLngToCell(...), k)
// H3's hexagons give uniform neighbor distances (no corner/edge distortion the
// square grid has); the ring-expansion dispatch logic is identical either way.

import type { LatLng } from '../domain/types.ts';

const M_PER_DEG_LAT = 111_320;

export interface SpatialIndex {
  readonly cellSizeM: number;
  /** Stable id of the cell a point falls in. */
  cellOf(p: LatLng): string;
  /** The cell ids exactly k rings out from the point (k=0 → the point's own cell). */
  shell(center: LatLng, k: number): string[];
}

/** Equirectangular square grid, addressed as "col:row". */
export class GridIndex implements SpatialIndex {
  readonly cellSizeM: number;
  private readonly mPerDegLng: number;

  constructor(cellSizeM = 500, refLat = 31.95 /* Amman */) {
    this.cellSizeM = cellSizeM;
    this.mPerDegLng = M_PER_DEG_LAT * Math.cos((refLat * Math.PI) / 180);
  }

  private colRow(p: LatLng): { c: number; r: number } {
    return {
      c: Math.floor((p.lng * this.mPerDegLng) / this.cellSizeM),
      r: Math.floor((p.lat * M_PER_DEG_LAT) / this.cellSizeM),
    };
  }

  cellOf(p: LatLng): string {
    const { c, r } = this.colRow(p);
    return `${c}:${r}`;
  }

  shell(center: LatLng, k: number): string[] {
    const { c, r } = this.colRow(center);
    if (k === 0) return [`${c}:${r}`];
    const out: string[] = [];
    for (let dc = -k; dc <= k; dc++) {
      for (let dr = -k; dr <= k; dr++) {
        if (Math.max(Math.abs(dc), Math.abs(dr)) === k) out.push(`${c + dc}:${r + dr}`);
      }
    }
    return out;
  }
}

export interface CandidateOpts {
  /** Stop expanding rings once this many candidates are found. */
  want: number;
  /** Never expand past this ground radius. */
  radiusM: number;
}

/**
 * Keeps online drivers bucketed by cell. `candidates()` expands rings from the
 * pickup and returns nearby driver ids without ever touching the far fleet.
 */
export class DriverSpatialIndex {
  private readonly idx: SpatialIndex;
  private readonly buckets = new Map<string, Set<string>>();
  private readonly cellOfDriver = new Map<string, string>();

  constructor(idx: SpatialIndex = new GridIndex()) {
    this.idx = idx;
  }

  upsert(driverId: string, p: LatLng): void {
    const cell = this.idx.cellOf(p);
    const prev = this.cellOfDriver.get(driverId);
    if (prev === cell) return;
    if (prev) this.buckets.get(prev)?.delete(driverId);
    let bucket = this.buckets.get(cell);
    if (!bucket) { bucket = new Set(); this.buckets.set(cell, bucket); }
    bucket.add(driverId);
    this.cellOfDriver.set(driverId, cell);
  }

  remove(driverId: string): void {
    const prev = this.cellOfDriver.get(driverId);
    if (prev) {
      this.buckets.get(prev)?.delete(driverId);
      this.cellOfDriver.delete(driverId);
    }
  }

  get size(): number { return this.cellOfDriver.size; }

  candidates(pickup: LatLng, opts: CandidateOpts): string[] {
    const maxK = Math.max(0, Math.ceil(opts.radiusM / this.idx.cellSizeM));
    const found = new Set<string>();
    for (let k = 0; k <= maxK; k++) {
      for (const cell of this.idx.shell(pickup, k)) {
        const bucket = this.buckets.get(cell);
        if (bucket) for (const id of bucket) found.add(id);
      }
      if (found.size >= opts.want) break;
    }
    return [...found];
  }
}

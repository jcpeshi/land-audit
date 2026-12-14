/**
 * Topology engine for the SHP parcel layer.
 *
 * Goals (audit-friendly, low false positives):
 *  A. Repair geometry first: remove duplicate vertices, snap-close rings, drop degenerate/duplicate rings,
 *     "make valid" (even-odd union) before any topology test. Multipart polygons / holes are handled properly.
 *  B. Ignore tiny slivers (< area tolerance, default 0.5 sq.m).
 *  C. Use a buffer (snap) tolerance: shapes thinner than the tolerance are precision noise, not errors.
 *  D. Overlap only when interiors really intersect (or one polygon lies on another); touching edges are ignored.
 *  E. Gaps only when an enclosed unassigned void is larger than tolerance (and narrow enough to be a digitising gap,
 *     not a road / pond / open land).
 *  F. Invalid geometry = genuine self-intersection, duplicate ring, unclosed ring, bow-tie, corrupt geometry.
 *     Valid multipart polygons are NOT invalid.
 *  G. Every finding gets a severity: Critical / Major / Minor / Ignored (below tolerance).
 *
 * All measurements are done in a local metric frame (metres) so tolerances mean the same for UTM or lat/long layers.
 */
import polygonClipping from 'polygon-clipping';
import type { Polygon, MultiPolygon } from 'polygon-clipping';
import type {
  ShpRecord,
  ShpTopologyIssue,
  ShpTopologyAuditResult,
  TopologyOptions,
  TopologySeverityLevel,
  TopologySummaryRow,
} from '../types';

type Pt = [number, number];

export const DEFAULT_TOPOLOGY_OPTIONS: TopologyOptions = {
  areaToleranceSqM: 0.5,
  bufferToleranceM: 0.25,
  maxGapWidthM: 3,
};

const SQM_PER_ACRE = 4046.8564224;
const SLIVER_VOID_MAX_WIDTH_M = 1.0; // enclosed voids narrower than this are "sliver voids", wider are "boundary gaps"

// ---------------------------------------------------------------------------------------------
// Small geometry helpers (metric frame)
// ---------------------------------------------------------------------------------------------

function signedArea(ring: Pt[]): number {
  let a = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % n];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

function ringPerimeter(ring: Pt[]): number {
  let l = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % n];
    l += Math.hypot(q[0] - p[0], q[1] - p[1]);
  }
  return l;
}

function pointInRing(pt: Pt, ring: Pt[]): boolean {
  let inside = false;
  const x = pt[0];
  const y = pt[1];
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function distPointSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function distPointRing(p: Pt, ring: Pt[]): number {
  let best = Infinity;
  for (let i = 0, n = ring.length; i < n; i++) {
    const d = distPointSegment(p, ring[i], ring[(i + 1) % n]);
    if (d < best) best = d;
  }
  return best;
}

function cross(o: Pt, a: Pt, b: Pt): number {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

/** True only for a proper crossing (segments pass through each other); touching / collinear overlap is not a crossing. */
function segmentsProperlyCross(p1: Pt, p2: Pt, p3: Pt, p4: Pt): boolean {
  const d1 = cross(p3, p4, p1);
  const d2 = cross(p3, p4, p2);
  const d3 = cross(p1, p2, p3);
  const d4 = cross(p1, p2, p4);
  const eps = 1e-9;
  return ((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) && ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps));
}

type Seg = { a: Pt; b: Pt; minX: number; maxX: number; minY: number; maxY: number; idx: number };

function ringSegments(ring: Pt[]): Seg[] {
  const segs: Seg[] = [];
  for (let i = 0, n = ring.length; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    segs.push({
      a, b,
      minX: Math.min(a[0], b[0]), maxX: Math.max(a[0], b[0]),
      minY: Math.min(a[1], b[1]), maxY: Math.max(a[1], b[1]),
      idx: i,
    });
  }
  return segs;
}

/** Sort-and-sweep self intersection test for one closed ring (implicit closing edge). */
function ringSelfIntersects(ring: Pt[]): boolean {
  const n = ring.length;
  if (n < 4) return false;
  const segs = ringSegments(ring).sort((s, t) => s.minX - t.minX);
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    for (let j = i + 1; j < segs.length; j++) {
      const t = segs[j];
      if (t.minX > s.maxX) break;
      if (t.minY > s.maxY || t.maxY < s.minY) continue;
      const diff = Math.abs(s.idx - t.idx);
      if (diff === 1 || diff === n - 1) continue; // adjacent edges share a vertex
      if (segmentsProperlyCross(s.a, s.b, t.a, t.b)) return true;
    }
  }
  return false;
}

function closeRing(ring: Pt[]): Pt[] {
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] === last[0] && first[1] === last[1]) return ring;
  return [...ring, [first[0], first[1]]];
}

function mpArea(mp: MultiPolygon): number {
  let total = 0;
  for (const poly of mp) {
    poly.forEach((ring, i) => {
      const a = Math.abs(signedArea(ring.slice(0, -1) as Pt[]));
      total += i === 0 ? a : -a;
    });
  }
  return Math.max(0, total);
}

function mpPerimeter(mp: MultiPolygon): number {
  let total = 0;
  for (const poly of mp) for (const ring of poly) total += ringPerimeter(ring.slice(0, -1) as Pt[]);
  return total;
}

function mpBbox(mp: MultiPolygon): [number, number, number, number] {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const poly of mp) for (const ring of poly) for (const p of ring) {
    if (p[0] < minX) minX = p[0];
    if (p[1] < minY) minY = p[1];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] > maxY) maxY = p[1];
  }
  return [minX, minY, maxX, maxY];
}

// ---------------------------------------------------------------------------------------------
// Local metric frame
// ---------------------------------------------------------------------------------------------

interface Frame {
  x0: number;
  y0: number;
  kx: number; // metres per source unit along x
  ky: number;
}

function buildFrame(records: ShpRecord[]): Frame {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const r of records) {
    const b = r.geometry?.bbox;
    if (!b) continue;
    if (b[0] < minX) minX = b[0];
    if (b[1] < minY) minY = b[1];
    if (b[2] > maxX) maxX = b[2];
    if (b[3] > maxY) maxY = b[3];
  }
  if (!isFinite(minX)) return { x0: 0, y0: 0, kx: 1, ky: 1 };
  const projected = Math.max(Math.abs(minX), Math.abs(maxX), Math.abs(minY), Math.abs(maxY)) > 360;
  if (projected) return { x0: minX, y0: minY, kx: 1, ky: 1 };
  const latRad = (((minY + maxY) / 2) * Math.PI) / 180;
  return { x0: minX, y0: minY, kx: 111320 * Math.cos(latRad), ky: 111320 };
}

const toMetric = (p: Pt, f: Frame): Pt => [Math.round((p[0] - f.x0) * f.kx * 1000) / 1000, Math.round((p[1] - f.y0) * f.ky * 1000) / 1000];

function bboxToSource(b: [number, number, number, number], f: Frame): [number, number, number, number] {
  return [b[0] / f.kx + f.x0, b[1] / f.ky + f.y0, b[2] / f.kx + f.x0, b[3] / f.ky + f.y0];
}

// ---------------------------------------------------------------------------------------------
// Per-record preparation (validate + repair)
// ---------------------------------------------------------------------------------------------

interface Prepared {
  rec: ShpRecord;
  lpm: string;
  mp: MultiPolygon | null; // repaired, valid geometry in metric frame
  areaSqM: number;
  bbox: [number, number, number, number];
  outerRings: Pt[][];
}

export interface EngineIssueSink {
  actionable: ShpTopologyIssue[];
  ignored: ShpTopologyIssue[];
}

function legacySeverity(level: TopologySeverityLevel): ShpTopologyIssue['severity'] {
  return level === 'CRITICAL' ? 'CRITICAL' : level === 'MAJOR' ? 'WARNING' : 'INFO';
}

function pushIssue(sink: EngineIssueSink, issue: Omit<ShpTopologyIssue, 'severity'> & { level: TopologySeverityLevel }) {
  const full: ShpTopologyIssue = { ...issue, severity: legacySeverity(issue.level) };
  if (issue.level === 'IGNORED') sink.ignored.push(full);
  else sink.actionable.push(full);
}

function ringSignature(ring: Pt[]): string {
  return ring
    .map(p => `${p[0].toFixed(2)},${p[1].toFixed(2)}`)
    .sort()
    .join('|');
}

function prepareRecord(rec: ShpRecord, frame: Frame, opt: TopologyOptions, sink: EngineIssueSink, clip: typeof polygonClipping): Prepared | null {
  const lpm = rec.lpmNo || `Record #${rec.recordIndex}`;
  const srcBbox = rec.geometry?.bbox;
  const pts = rec.geometry?.points;
  const base = { primaryLpm: lpm, affectedLpms: [lpm] };

  if (!pts || pts.length === 0) {
    // points not kept in memory for this record -> nothing to validate
    if (rec.geometry && rec.geometry.numPoints > 0) return null;
    pushIssue(sink, {
      ...base, id: `geom-empty-${rec.id}`, type: 'CORRUPT_GEOMETRY', level: 'CRITICAL', errorType: 'Corrupt Geometry',
      title: `Corrupt / Empty Geometry on LPM ${lpm}`,
      description: `LPM ${lpm} has no coordinate points (empty or null polygon geometry).`,
      recommendation: 'Digitize or rebuild the parcel boundary in QGIS / ArcGIS.',
    });
    return null;
  }

  // Split into rings using the part index table (a multipart polygon is NOT one ring!)
  const partStarts = rec.geometry?.parts && rec.geometry.parts.length > 0 ? rec.geometry.parts : [0];
  const rawRings: Pt[][] = [];
  for (let i = 0; i < partStarts.length; i++) {
    const start = partStarts[i];
    const end = i + 1 < partStarts.length ? partStarts[i + 1] : pts.length;
    if (end > start) rawRings.push(pts.slice(start, end).map(p => toMetric(p as Pt, frame)));
  }

  const cleanRings: Pt[][] = [];
  const seenSignatures = new Set<string>();
  let duplicateRings = 0;
  let unclosedRings = 0;
  let maxUnclosedGap = 0;
  let degenerateDropped = 0;

  for (const raw of rawRings) {
    // 1. remove consecutive duplicate vertices (auto-repair, not reported)
    let ring: Pt[] = [];
    for (const p of raw) {
      const prev = ring[ring.length - 1];
      if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 0.001) ring.push(p);
    }
    if (ring.length < 2) { degenerateDropped++; continue; }

    // 2. closure check against the snap tolerance
    const first = ring[0];
    const last = ring[ring.length - 1];
    const gap = Math.hypot(first[0] - last[0], first[1] - last[1]);
    if (gap > 0.001) {
      if (gap > opt.bufferToleranceM) {
        unclosedRings++;
        if (gap > maxUnclosedGap) maxUnclosedGap = gap;
      }
      // closed for analysis (repair)
    } else {
      ring = ring.slice(0, -1); // drop explicit closing vertex, add back uniformly later
    }
    if (gap > 0.001 && gap <= opt.bufferToleranceM) {
      // snap closing: nothing to drop, ring is implicitly closed
    }
    if (ring.length < 3) { degenerateDropped++; continue; }
    {
      // collinear / zero-extent rings are degenerate. (A bow-tie has ~0 shoelace area but real extent, so test the bbox.)
      let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
      for (const p of ring) { if (p[0] < bx0) bx0 = p[0]; if (p[0] > bx1) bx1 = p[0]; if (p[1] < by0) by0 = p[1]; if (p[1] > by1) by1 = p[1]; }
      const minDim = Math.min(bx1 - bx0, by1 - by0);
      if (minDim < 0.001 || (Math.abs(signedArea(ring)) < 1e-6 && !ringSelfIntersects(ring))) { degenerateDropped++; continue; }
    }

    // 3. duplicate rings inside the same feature
    const sig = ringSignature(ring);
    if (seenSignatures.has(sig)) { duplicateRings++; continue; }
    seenSignatures.add(sig);

    cleanRings.push(ring);
  }

  if (unclosedRings > 0) {
    pushIssue(sink, {
      ...base, id: `geom-unclosed-${rec.id}`, type: 'UNCLOSED_RING', level: 'CRITICAL', errorType: 'Unclosed Ring',
      title: `Unclosed Polygon Ring on LPM ${lpm}`, bbox: srcBbox,
      description: `${unclosedRings} ring(s) do not close: the end vertex is up to ${maxUnclosedGap.toFixed(2)} m from the start (tolerance ${opt.bufferToleranceM} m).`,
      recommendation: 'Snap the closing vertex to the first vertex in QGIS / ArcGIS.',
    });
  }
  if (duplicateRings > 0) {
    pushIssue(sink, {
      ...base, id: `geom-duprings-${rec.id}`, type: 'DUPLICATE_RING', level: 'MAJOR', errorType: 'Duplicate Ring',
      title: `${duplicateRings} Duplicate Ring(s) on LPM ${lpm}`, bbox: srcBbox,
      description: `The feature contains ${duplicateRings} ring(s) that exactly repeat another ring of the same feature.`,
      recommendation: 'Delete the repeated ring (QGIS: Delete duplicate geometries / Fix geometries).',
    });
  }
  if (cleanRings.length === 0) {
    pushIssue(sink, {
      ...base, id: `geom-corrupt-${rec.id}`, type: 'CORRUPT_GEOMETRY', level: 'CRITICAL', errorType: 'Corrupt Geometry',
      title: `Corrupt Geometry on LPM ${lpm}`, bbox: srcBbox,
      description: `No valid ring could be built (${degenerateDropped} degenerate ring(s) with fewer than 3 distinct vertices or zero area).`,
      recommendation: 'Re-digitize the parcel boundary.',
    });
    return null;
  }

  // 4. self-intersection / bow-tie detection per ring
  let selfIntersectingRings = 0;
  for (const r of cleanRings) if (ringSelfIntersects(r)) selfIntersectingRings++;

  // 5. outer / hole classification by containment depth (orientation independent)
  const info = cleanRings.map((r, i) => ({ r, i, area: Math.abs(signedArea(r)) }));
  const depth = (k: number): number => {
    let d = 0;
    const probe = info[k].r[0];
    for (let m = 0; m < info.length; m++) {
      if (m === k) continue;
      if (info[m].area > info[k].area && pointInRing(probe, info[m].r)) d++;
    }
    return d;
  };
  const outers: number[] = [];
  const holes: { k: number; parent: number }[] = [];
  info.forEach((_, k) => {
    const d = depth(k);
    if (d % 2 === 0) outers.push(k);
    else {
      let parent = -1;
      let parentArea = Infinity;
      for (const o of outers) {
        // parent = smallest outer ring containing this ring
        if (info[o].area < parentArea && info[o].area > info[k].area && pointInRing(info[k].r[0], info[o].r)) {
          parent = o;
          parentArea = info[o].area;
        }
      }
      holes.push({ k, parent });
    }
  });
  // holes may be visited before their outer; resolve parent again after all outers known
  for (const h of holes) {
    if (h.parent !== -1) continue;
    let parentArea = Infinity;
    for (const o of outers) {
      if (info[o].area < parentArea && info[o].area > info[h.k].area && pointInRing(info[h.k].r[0], info[o].r)) {
        h.parent = o;
        parentArea = info[o].area;
      }
    }
  }

  const polys: Polygon[] = outers.map(o => {
    const rings: Pt[][] = [closeRing(info[o].r)];
    for (const h of holes) if (h.parent === o) rings.push(closeRing(info[h.k].r));
    return rings as unknown as Polygon;
  });

  // 6. Make valid: even-odd union repairs bow-ties / self-intersections and normalises the geometry
  let mp: MultiPolygon | null = null;
  try {
    mp = clip.union(polys as unknown as Polygon) as MultiPolygon;
  } catch {
    mp = null;
  }
  if (!mp || mp.length === 0) {
    pushIssue(sink, {
      ...base, id: `geom-corrupt-${rec.id}`, type: 'CORRUPT_GEOMETRY', level: 'CRITICAL', errorType: 'Corrupt Geometry',
      title: `Corrupt Geometry on LPM ${lpm}`, bbox: srcBbox,
      description: 'The geometry could not be repaired / processed by the geometry engine.',
      recommendation: 'Run "Fix geometries" in QGIS or re-digitize the parcel.',
    });
    return null;
  }

  const repairedArea = mpArea(mp);
  const rawSigned = cleanRings.reduce((s, r) => s + Math.abs(signedArea(r)), 0);

  if (selfIntersectingRings > 0) {
    // size of the offending lobes: difference between true (even-odd) area and the shoelace area
    const lobeArea = Math.abs(rawSigned - repairedArea) / 2 + 0; // 0 when only touching precision artefacts
    const lobeSqM = Math.max(lobeArea, 0);
    const level: TopologySeverityLevel =
      lobeSqM < opt.areaToleranceSqM ? 'IGNORED' : lobeSqM / Math.max(repairedArea, 1e-9) > 0.05 || lobeSqM > 100 ? 'CRITICAL' : 'MAJOR';
    pushIssue(sink, {
      ...base, id: `geom-self-intersect-${rec.id}`, type: 'SELF_INTERSECTING', level, errorType: 'Self-Intersection (Bow-tie)',
      title: `Self-Intersecting / Bow-Tie Geometry on LPM ${lpm}`, bbox: srcBbox, areaSqM: Number(lobeSqM.toFixed(3)),
      areaAcres: Number((lobeSqM / SQM_PER_ACRE).toFixed(5)),
      description: `${selfIntersectingRings} ring(s) cross themselves (bow-tie / figure-8). Affected area ≈ ${lobeSqM.toFixed(2)} sq.m. The geometry was repaired automatically before running overlap / gap checks.`,
      recommendation: 'Fix the crossing vertices or run "Make Valid" in QGIS.',
    });
  }

  // 7. Sliver polygon (record level)
  const outerRings: Pt[][] = mp.map(poly => (poly[0].slice(0, -1) as Pt[]));
  const perim = mpPerimeter(mp);
  if (repairedArea < opt.areaToleranceSqM) {
    pushIssue(sink, {
      ...base, id: `geom-sliver-${rec.id}`, type: 'SLIVER_POLYGON', level: 'IGNORED', errorType: 'Sliver Polygon',
      title: `Tiny polygon (${repairedArea.toFixed(3)} sq.m) on LPM ${lpm} - below tolerance`, bbox: srcBbox, areaSqM: Number(repairedArea.toFixed(3)),
      areaAcres: Number((repairedArea / SQM_PER_ACRE).toFixed(6)),
      description: `Polygon area ${repairedArea.toFixed(3)} sq.m is smaller than the tolerance of ${opt.areaToleranceSqM} sq.m, so it is ignored.`,
      recommendation: 'No action required.',
    });
  } else if (perim > 0 && repairedArea < 100) {
    const q = (4 * Math.PI * repairedArea) / (perim * perim);
    const width = (2 * repairedArea) / perim;
    if (q < 0.1 && width < 1.0) {
      pushIssue(sink, {
        ...base, id: `geom-sliver-${rec.id}`, type: 'SLIVER_POLYGON', level: 'MINOR', errorType: 'Sliver Polygon',
        title: `Sliver Polygon on LPM ${lpm}`, bbox: srcBbox, areaSqM: Number(repairedArea.toFixed(3)),
        areaAcres: Number((repairedArea / SQM_PER_ACRE).toFixed(6)),
        description: `Needle-like polygon: area ${repairedArea.toFixed(2)} sq.m, average width ${width.toFixed(2)} m (thinness ${(q * 100).toFixed(2)}%).`,
        recommendation: 'Check whether this sliver should be merged into the adjoining parcel.',
      });
    }
  }

  return { rec, lpm, mp, areaSqM: repairedArea, bbox: mpBbox(mp), outerRings };
}

// ---------------------------------------------------------------------------------------------
// Overlaps
// ---------------------------------------------------------------------------------------------

function edgesCross(a: Prepared, b: Prepared, tol: number): boolean {
  const lox = Math.max(a.bbox[0], b.bbox[0]) - tol;
  const hix = Math.min(a.bbox[2], b.bbox[2]) + tol;
  const loy = Math.max(a.bbox[1], b.bbox[1]) - tol;
  const hiy = Math.min(a.bbox[3], b.bbox[3]) + tol;
  const collect = (p: Prepared): Seg[] => {
    const out: Seg[] = [];
    for (const poly of p.mp!) for (const ring of poly) {
      for (let i = 0; i < ring.length - 1; i++) {
        const s: Pt = ring[i] as Pt;
        const e: Pt = ring[i + 1] as Pt;
        const minX = Math.min(s[0], e[0]), maxX = Math.max(s[0], e[0]);
        const minY = Math.min(s[1], e[1]), maxY = Math.max(s[1], e[1]);
        if (maxX < lox || minX > hix || maxY < loy || minY > hiy) continue;
        out.push({ a: s, b: e, minX, maxX, minY, maxY, idx: i });
      }
    }
    return out;
  };
  const sa = collect(a);
  const sb = collect(b);
  for (const s of sa) for (const t of sb) {
    if (t.maxX < s.minX || t.minX > s.maxX || t.maxY < s.minY || t.minY > s.maxY) continue;
    if (segmentsProperlyCross(s.a, s.b, t.a, t.b)) return true;
  }
  return false;
}

function insideOrOnBoundary(p: Pt, other: Prepared, tol: number): 'in' | 'on' | 'out' {
  for (const poly of other.mp!) {
    const outer = poly[0].slice(0, -1) as Pt[];
    if (distPointRing(p, outer) <= tol) return 'on';
    if (pointInRing(p, outer)) {
      let inHole = false;
      for (let h = 1; h < poly.length; h++) {
        const hole = poly[h].slice(0, -1) as Pt[];
        if (distPointRing(p, hole) <= tol) return 'on';
        if (pointInRing(p, hole)) { inHole = true; break; }
      }
      if (!inHole) return 'in';
    }
  }
  return 'out';
}

function needsClipping(a: Prepared, b: Prepared, tol: number): boolean {
  if (edgesCross(a, b, tol)) return true;
  // no edge crossings: either disjoint/touching, or one lies on / inside the other (including identical copies)
  const sample = (p: Prepared): Pt[] => {
    const pts: Pt[] = [];
    for (const poly of p.mp!) for (const ring of poly) for (let i = 0; i < ring.length - 1; i++) {
      const a = ring[i] as Pt;
      const b = ring[i + 1] as Pt;
      pts.push(a);
      pts.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); // edge midpoints catch aligned (rectilinear) overlaps
    }
    return pts;
  };
  const test = (src: Prepared, dst: Prepared): { anyIn: boolean; allInOrOn: boolean } => {
    const pts = sample(src);
    const step = Math.max(1, Math.floor(pts.length / 80));
    let anyIn = false;
    let allInOrOn = true;
    for (let i = 0; i < pts.length; i += step) {
      const r = insideOrOnBoundary(pts[i], dst, 0.001); // exact-boundary test; thin overlaps are measured by the clipper and then ignored if below tolerance
      if (r === 'in') anyIn = true;
      if (r === 'out') allInOrOn = false;
    }
    return { anyIn, allInOrOn };
  };
  const ab = test(a, b);
  if (ab.anyIn || ab.allInOrOn) return true;
  const ba = test(b, a);
  return ba.anyIn || ba.allInOrOn;
}

function overlapLevel(areaSqM: number, smallerParcelSqM: number): TopologySeverityLevel {
  const frac = smallerParcelSqM > 0 ? areaSqM / smallerParcelSqM : 0;
  if (areaSqM >= 100 || frac >= 0.2) return 'CRITICAL';
  if (areaSqM >= 10 || frac >= 0.05) return 'MAJOR';
  return 'MINOR';
}

function detectOverlaps(prepared: Prepared[], opt: TopologyOptions, frame: Frame, sink: EngineIssueSink, clip: typeof polygonClipping) {
  const items = prepared.filter(p => p.mp && p.areaSqM > 0).sort((a, b) => a.bbox[0] - b.bbox[0]);
  const tol = opt.bufferToleranceM;
  const seenPairs = new Set<string>();

  for (let i = 0; i < items.length; i++) {
    const A = items[i];
    for (let j = i + 1; j < items.length; j++) {
      const B = items[j];
      if (B.bbox[0] > A.bbox[2]) break; // sorted by minX: nothing further can reach A
      if (B.bbox[1] > A.bbox[3] || B.bbox[3] < A.bbox[1]) continue;
      if (A.lpm === B.lpm) continue; // repeated LPM numbers are reported as "duplicate LPM", not as overlap
      const key = A.lpm < B.lpm ? `${A.lpm}__${B.lpm}` : `${B.lpm}__${A.lpm}`;
      if (seenPairs.has(key)) continue;

      let inter: MultiPolygon = [];
      try {
        if (!needsClipping(A, B, tol)) continue;
        inter = clip.intersection(A.mp as unknown as Polygon, B.mp as unknown as Polygon) as MultiPolygon;
      } catch {
        continue; // never let one bad pair break the whole audit
      }
      if (!inter || inter.length === 0) continue;
      const area = mpArea(inter);
      if (area <= 0) continue;
      seenPairs.add(key);

      const perim = mpPerimeter(inter);
      const width = perim > 0 ? (2 * area) / perim : 0;
      const belowTol = area < opt.areaToleranceSqM || width < tol;
      const level: TopologySeverityLevel = belowTol ? 'IGNORED' : overlapLevel(area, Math.min(A.areaSqM, B.areaSqM));
      const bboxSrc = bboxToSource(mpBbox(inter), frame);
      pushIssue(sink, {
        id: `overlap-${A.lpm}-${B.lpm}`,
        type: 'OVERLAP', level, errorType: 'Overlap',
        title: `Spatial Boundary Overlap: LPM ${A.lpm} ⟷ LPM ${B.lpm}`,
        primaryLpm: A.lpm, secondaryLpm: B.lpm, affectedLpms: [A.lpm, B.lpm],
        areaSqM: Number(area.toFixed(3)), areaAcres: Number((area / SQM_PER_ACRE).toFixed(5)),
        description: belowTol
          ? `Overlap of ${area.toFixed(3)} sq.m (average width ${width.toFixed(2)} m) is below the tolerance (${opt.areaToleranceSqM} sq.m / ${tol} m) and is treated as coordinate-precision noise.`
          : `LPM ${A.lpm} and LPM ${B.lpm} share ${area.toFixed(2)} sq.m (${(area / SQM_PER_ACRE).toFixed(4)} Ac) of interior area (${((area / Math.min(A.areaSqM, B.areaSqM)) * 100).toFixed(1)}% of the smaller parcel).`,
        recommendation: belowTol ? 'No action required.' : 'Verify the common boundary in the field and correct one of the parcels in the GIS layer.',
        bbox: bboxSrc,
      });
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Gaps / sliver voids
// ---------------------------------------------------------------------------------------------

function unionAll(mps: MultiPolygon[], clip: typeof polygonClipping): MultiPolygon {
  if (mps.length === 0) return [];
  if (mps.length === 1) return mps[0];
  const mid = mps.length >> 1;
  const left = unionAll(mps.slice(0, mid), clip);
  const right = unionAll(mps.slice(mid), clip);
  return clip.union(left as unknown as Polygon, right as unknown as Polygon) as MultiPolygon;
}

function detectGaps(prepared: Prepared[], opt: TopologyOptions, frame: Frame, sink: EngineIssueSink, clip: typeof polygonClipping) {
  const valid = prepared.filter(p => p.mp && p.areaSqM > 0);
  if (valid.length < 2) return;
  let merged: MultiPolygon;
  try {
    merged = unionAll(valid.map(p => p.mp as MultiPolygon), clip);
  } catch (e) {
    console.warn('Topology: could not dissolve the layer for gap detection', e);
    return;
  }

  let n = 0;
  for (const poly of merged) {
    for (let h = 1; h < poly.length; h++) {
      const holeRing = poly[h].slice(0, -1) as Pt[];
      const area = Math.abs(signedArea(holeRing));
      if (area <= 0) continue;
      const perim = ringPerimeter(holeRing);
      const width = perim > 0 ? (2 * area) / perim : 0;
      const tol = opt.bufferToleranceM;
      n++;

      let level: TopologySeverityLevel;
      let errorType: string;
      let note = '';
      if (area < opt.areaToleranceSqM || width < tol) {
        level = 'IGNORED'; errorType = 'Boundary Gap';
        note = `Void of ${area.toFixed(3)} sq.m (average width ${width.toFixed(2)} m) is below tolerance - coordinate precision noise.`;
      } else if (width > opt.maxGapWidthM) {
        level = 'IGNORED'; errorType = 'Boundary Gap';
        note = `Enclosed open space of ${area.toFixed(1)} sq.m (average width ${width.toFixed(1)} m) is wider than ${opt.maxGapWidthM} m - treated as road / tank / open land, not a digitising gap.`;
      } else {
        errorType = width <= SLIVER_VOID_MAX_WIDTH_M ? 'Sliver Void' : 'Boundary Gap';
        level = area >= 100 ? 'CRITICAL' : area >= 20 ? 'MAJOR' : 'MINOR';
      }

      // which parcels surround this void?
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of holeRing) {
        if (p[0] < minX) minX = p[0];
        if (p[1] < minY) minY = p[1];
        if (p[0] > maxX) maxX = p[0];
        if (p[1] > maxY) maxY = p[1];
      }
      const around: string[] = [];
      const probe = holeRing.filter((_, i) => i % Math.max(1, Math.floor(holeRing.length / 20)) === 0);
      for (const p of valid) {
        if (p.bbox[0] > maxX + tol || p.bbox[2] < minX - tol || p.bbox[1] > maxY + tol || p.bbox[3] < minY - tol) continue;
        const touches = p.outerRings.some(r => probe.some(q => distPointRing(q, r) <= tol * 2));
        if (touches && !around.includes(p.lpm)) around.push(p.lpm);
        if (around.length >= 8) break;
      }
      const lead = around[0] || '---';
      const label = errorType === 'Sliver Void' ? 'Sliver Void' : 'Boundary Gap';
      pushIssue(sink, {
        id: `gap-${n}-${lead}`,
        type: 'GAP_OR_SLIVER', level, errorType,
        title: `${label} (${area.toFixed(1)} sq.m) between LPM ${around.slice(0, 4).join(', ') || '---'}`,
        primaryLpm: lead, secondaryLpm: around[1], affectedLpms: around,
        areaSqM: Number(area.toFixed(3)), areaAcres: Number((area / SQM_PER_ACRE).toFixed(5)),
        description: note || `Enclosed unassigned void of ${area.toFixed(2)} sq.m (${(area / SQM_PER_ACRE).toFixed(4)} Ac), average width ${width.toFixed(2)} m, completely surrounded by parcels${around.length ? ` (${around.join(', ')})` : ''}.`,
        recommendation: level === 'IGNORED' ? 'No action required.' : 'Check whether the void should be merged into a neighbouring parcel or recorded as a separate survey number.',
        bbox: bboxToSource([minX, minY, maxX, maxY], frame),
      });
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------------------------

const ERROR_TYPE_ORDER = [
  'Overlap',
  'Boundary Gap',
  'Sliver Void',
  'Sliver Polygon',
  'Self-Intersection (Bow-tie)',
  'Duplicate Ring',
  'Unclosed Ring',
  'Corrupt Geometry',
];

export function buildTopologySummary(actionable: ShpTopologyIssue[], ignored: ShpTopologyIssue[]): TopologySummaryRow[] {
  const levelName: Record<TopologySeverityLevel, TopologySummaryRow['severity']> = {
    CRITICAL: 'Critical', MAJOR: 'Major', MINOR: 'Minor', IGNORED: 'Ignored (Below Tolerance)',
  };
  const order: TopologySeverityLevel[] = ['CRITICAL', 'MAJOR', 'MINOR', 'IGNORED'];
  const all = [...actionable, ...ignored];
  const rows: TopologySummaryRow[] = [];
  for (const et of ERROR_TYPE_ORDER) {
    let any = false;
    for (const lvl of order) {
      const group = all.filter(i => (i.errorType || '') === et && (i.level || 'MINOR') === lvl);
      if (group.length === 0) continue;
      any = true;
      const sqm = group.reduce((s, i) => s + (i.areaSqM || 0), 0);
      rows.push({
        errorType: et,
        count: group.length,
        totalAreaSqM: Number(sqm.toFixed(2)),
        totalAreaAcres: Number((sqm / SQM_PER_ACRE).toFixed(4)),
        severity: levelName[lvl],
      });
    }
    if (!any) rows.push({ errorType: et, count: 0, totalAreaSqM: 0, totalAreaAcres: 0, severity: 'None' });
  }
  return rows;
}

// ---------------------------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------------------------

export function runTopologyAudit(
  records: ShpRecord[],
  options: Partial<TopologyOptions> = {},
  clip: typeof polygonClipping = polygonClipping
): ShpTopologyAuditResult {
  const opt: TopologyOptions = { ...DEFAULT_TOPOLOGY_OPTIONS };
  (Object.keys(options) as (keyof TopologyOptions)[]).forEach(k => {
    const v = options[k];
    if (typeof v === 'number' && isFinite(v) && v >= 0) opt[k] = v;
  });

  const sink: EngineIssueSink = { actionable: [], ignored: [] };
  const frame = buildFrame(records);

  // A. validate + repair every geometry first
  const prepared: Prepared[] = [];
  for (const rec of records) {
    rec.topologyIssues = [];
    try {
      const p = prepareRecord(rec, frame, opt, sink, clip);
      if (p) prepared.push(p);
    } catch (e) {
      console.warn('Topology: failed to validate record', rec.lpmNo, e);
    }
  }

  // D / B / C. overlaps (with tolerance) and E. gaps (with tolerance)
  try { detectOverlaps(prepared, opt, frame, sink, clip); } catch (e) { console.warn('Topology: overlap detection failed', e); }
  try { detectGaps(prepared, opt, frame, sink, clip); } catch (e) { console.warn('Topology: gap detection failed', e); }

  // attach actionable issues to their records (UI badges)
  const byLpm = new Map<string, ShpRecord[]>();
  for (const r of records) {
    const k = r.lpmNo || `Record #${r.recordIndex}`;
    if (!byLpm.has(k)) byLpm.set(k, []);
    byLpm.get(k)!.push(r);
  }
  for (const iss of sink.actionable) {
    for (const lpm of iss.affectedLpms) {
      for (const rec of byLpm.get(lpm) || []) {
        if (!rec.topologyIssues!.some(e => e.id === iss.id)) rec.topologyIssues!.push(iss);
      }
    }
  }

  const rank: Record<TopologySeverityLevel, number> = { CRITICAL: 0, MAJOR: 1, MINOR: 2, IGNORED: 3 };
  sink.actionable.sort((a, b) => rank[a.level || 'MINOR'] - rank[b.level || 'MINOR'] || (b.areaSqM || 0) - (a.areaSqM || 0));

  const overlapCount = sink.actionable.filter(i => i.type === 'OVERLAP').length;
  const gapCount = sink.actionable.filter(i => i.type === 'GAP_OR_SLIVER').length;
  const invalidGeomCount = sink.actionable.filter(i => ['SELF_INTERSECTING', 'UNCLOSED_RING', 'DEGENERATE_RING', 'SLIVER_POLYGON', 'DUPLICATE_RING', 'CORRUPT_GEOMETRY', 'DUPLICATE_VERTICES'].includes(i.type)).length;

  return {
    totalIssues: sink.actionable.length,
    overlapCount,
    gapCount,
    invalidGeomCount,
    issues: sink.actionable,
    ignored: sink.ignored,
    summaryRows: buildTopologySummary(sink.actionable, sink.ignored),
    options: opt,
  };
}

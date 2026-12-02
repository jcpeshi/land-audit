import JSZip from 'jszip';
import polygonClipping, { Polygon, MultiPolygon } from 'polygon-clipping';
import { 
  ShpRecord, 
  ShpFileSetStatus, 
  ShpDlrComparisonItem, 
  ShpAuditSummary, 
  LandRecord,
  ShpTopologyIssue,
  ShpTopologyAuditResult,
  ShpTopologyIssueType,
  ShpDissolveExtentResult,
  TopologyOptions
} from '../types';
import { runTopologyAudit } from './topologyEngine';
import { isDeletedByOfficerRemark } from './reconciler';

/**
 * Normalizes an LPM string (e.g. "001", "1", " 1 ", "1-A" -> standardized representation)
 */
export function normalizeLpmNumber(val: any): string {
  if (val === undefined || val === null) return '';
  let str = String(val).trim();
  if (!str || str === '---' || str === '0' || str === '0.0' || str === 'null' || str === 'undefined') return '';
  
  // Strip trailing decimals like "102.0" -> "102"
  if (/^\d+\.0+$/.test(str)) {
    str = str.split('.')[0];
  }
  
  // If numeric with leading zeroes like "005" -> "5"
  if (/^0+(\d+)$/.test(str)) {
    const num = parseInt(str, 10);
    if (!isNaN(num)) return String(num);
  }
  
  return str;
}

/**
 * Decodes dBase III / IV / V DBF files from ArrayBuffer
 */
export function parseDbfBuffer(buffer: ArrayBuffer, encoding = 'utf-8'): { fields: { name: string; type: string; length: number; decimals: number }[]; rows: Record<string, any>[] } {
  const dataView = new DataView(buffer);
  const uint8 = new Uint8Array(buffer);
  
  if (buffer.byteLength < 32) {
    throw new Error("Invalid DBF file: Buffer too small.");
  }

  // Header info
  const numRecords = dataView.getInt32(4, true);
  const headerLength = dataView.getInt16(8, true);
  const recordLength = dataView.getInt16(10, true);

  const fields: { name: string; type: string; length: number; decimals: number }[] = [];
  let offset = 32;

  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(encoding);
  } catch {
    decoder = new TextDecoder('utf-8');
  }

  while (offset < headerLength && uint8[offset] !== 0x0D && offset + 32 <= headerLength) {
    let nameEnd = offset;
    while (nameEnd < offset + 11 && uint8[nameEnd] !== 0) {
      nameEnd++;
    }
    const rawName = decoder.decode(uint8.slice(offset, nameEnd)).trim();
    const type = String.fromCharCode(uint8[offset + 11]);
    const length = uint8[offset + 16];
    const decimals = uint8[offset + 17];

    if (rawName) {
      fields.push({ name: rawName, type, length, decimals });
    }
    offset += 32;
  }

  const rows: Record<string, any>[] = [];
  let recordOffset = headerLength;

  for (let r = 0; r < numRecords && recordOffset + recordLength <= buffer.byteLength; r++) {
    const deleteFlag = uint8[recordOffset];
    // 0x2A is deleted record '*'
    if (deleteFlag !== 0x2A) {
      const row: Record<string, any> = {};
      let fieldOffset = recordOffset + 1; // skip deletion flag

      for (const field of fields) {
        if (fieldOffset + field.length <= buffer.byteLength) {
          const rawBytes = uint8.slice(fieldOffset, fieldOffset + field.length);
          const rawStr = decoder.decode(rawBytes).trim();
          
          if (field.type === 'N' || field.type === 'F' || field.type === 'O' || field.type === 'B') {
            const num = parseFloat(rawStr);
            row[field.name] = isNaN(num) ? (rawStr || null) : num;
          } else if (field.type === 'L') {
            row[field.name] = ['y', 'Y', 't', 'T'].includes(rawStr);
          } else {
            row[field.name] = rawStr;
          }
        }
        fieldOffset += field.length;
      }
      rows.push(row);
    }
    recordOffset += recordLength;
  }

  return { fields, rows };
}

/**
 * Calculates planar Shoelace Area of a 2D polygon (in coordinate units squared)
 */
export function calculatePolygonShoelaceArea(points: [number, number][]): number {
  if (!points || points.length < 3) return 0;
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length;
    area += points[i][0] * points[j][1];
    area -= points[j][0] * points[i][1];
  }
  return Math.abs(area) / 2;
}

/**
 * Calculates total area of multi-part polygon (outer ring minus inner holes or sum of parts)
 */
export function calculateMultiPartShoelaceArea(points: [number, number][], parts?: number[]): number {
  if (!points || points.length < 3) return 0;
  if (!parts || parts.length <= 1) {
    return calculatePolygonShoelaceArea(points);
  }
  let totalArea = 0;
  for (let i = 0; i < parts.length; i++) {
    const start = parts[i];
    const end = (i + 1 < parts.length) ? parts[i + 1] : points.length;
    const ringPoints = points.slice(start, end);
    const ringArea = calculatePolygonShoelaceArea(ringPoints);
    if (i === 0) {
      totalArea += ringArea;
    } else {
      // If inner ring (hole), check if first vertex of this ring is inside outer ring
      if (ringPoints.length > 0 && isPointInPolygon(ringPoints[0], points.slice(parts[0], parts[1] || points.length))) {
        totalArea -= ringArea;
      } else {
        totalArea += ringArea;
      }
    }
  }
  return Math.max(0, totalArea);
}

/**
 * Calculates planar perimeter of a 2D polygon
 */
export function calculatePolygonPerimeter(points: [number, number][]): number {
  if (!points || points.length < 2) return 0;
  let perim = 0;
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length;
    const dx = points[j][0] - points[i][0];
    const dy = points[j][1] - points[i][1];
    perim += Math.sqrt(dx * dx + dy * dy);
  }
  return perim;
}

/**
 * Distance from point p to line segment a-b
 */
export function pointToSegmentDistance(
  p: [number, number],
  a: [number, number],
  b: [number, number]
): number {
  const [px, py] = p;
  const [ax, ay] = a;
  const [bx, by] = b;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) {
    return Math.sqrt((px - ax) * (px - ax) + (py - ay) * (py - ay));
  }
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return Math.sqrt((px - projX) * (px - projX) + (py - projY) * (py - projY));
}

/**
 * Minimum distance from point to polygon boundary
 */
export function distanceToPolygonBoundary(
  point: [number, number],
  polygon: [number, number][]
): number {
  if (!polygon || polygon.length < 2) return Infinity;
  let minDist = Infinity;
  for (let i = 0; i < polygon.length - 1; i++) {
    const d = pointToSegmentDistance(point, polygon[i], polygon[i + 1]);
    if (d < minDist) minDist = d;
  }
  return minDist;
}

/**
 * Finds the closest point on a polygon's boundary and the distance to it
 */
export function getClosestPointOnPolygonBoundary(
  p: [number, number],
  polygon: [number, number][]
): { point: [number, number]; distance: number } {
  if (!polygon || polygon.length < 2) {
    return { point: p, distance: Infinity };
  }
  let minDist = Infinity;
  let bestPoint: [number, number] = polygon[0];

  for (let i = 0; i < polygon.length - 1; i++) {
    const v = polygon[i];
    const w = polygon[i + 1];
    const l2 = (v[0] - w[0]) * (v[0] - w[0]) + (v[1] - w[1]) * (v[1] - w[1]);
    let projX = v[0];
    let projY = v[1];
    if (l2 > 0) {
      let t = ((p[0] - v[0]) * (w[0] - v[0]) + (p[1] - v[1]) * (w[1] - v[1])) / l2;
      t = Math.max(0, Math.min(1, t));
      projX = v[0] + t * (w[0] - v[0]);
      projY = v[1] + t * (w[1] - v[1]);
    }
    const dist = Math.sqrt((p[0] - projX) * (p[0] - projX) + (p[1] - projY) * (p[1] - projY));
    if (dist < minDist) {
      minDist = dist;
      bestPoint = [projX, projY];
    }
  }

  return { point: bestPoint, distance: minDist };
}

/**
 * Checks if two line segments (p1-p2) and (p3-p4) strictly cross in 2D
 * (Excludes touching at shared endpoints or collinear touching)
 */
export function doLineSegmentsIntersect(
  p1: [number, number],
  p2: [number, number],
  p3: [number, number],
  p4: [number, number]
): boolean {
  // Check if endpoints touch (shared vertex) -> not a crossing
  const epDist = (a: [number, number], b: [number, number]) =>
    Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));

  if (
    epDist(p1, p3) < 0.01 || epDist(p1, p4) < 0.01 ||
    epDist(p2, p3) < 0.01 || epDist(p2, p4) < 0.01
  ) {
    return false; // Shared boundary node / touching vertex
  }

  function ccw(a: [number, number], b: [number, number], c: [number, number]): number {
    return (c[1] - a[1]) * (b[0] - a[0]) - (b[1] - a[1]) * (c[0] - a[0]);
  }

  const ccw1 = ccw(p1, p3, p4);
  const ccw2 = ccw(p2, p3, p4);
  const ccw3 = ccw(p1, p2, p3);
  const ccw4 = ccw(p1, p2, p4);

  // General case: segments cross strictly
  if (((ccw1 > 1e-8 && ccw2 < -1e-8) || (ccw1 < -1e-8 && ccw2 > 1e-8)) &&
      ((ccw3 > 1e-8 && ccw4 < -1e-8) || (ccw3 < -1e-8 && ccw4 > 1e-8))) {
    return true;
  }

  return false;
}

/**
 * Checks if point is strictly inside polygon using Ray-Casting algorithm
 */
export function isPointInPolygon(point: [number, number], polygon: [number, number][]): boolean {
  if (!polygon || polygon.length < 3) return false;
  const [x, y] = point;
  let inside = false;

  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][0], yi = polygon[i][1];
    const xj = polygon[j][0], yj = polygon[j][1];

    const intersect = ((yi > y) !== (yj > y)) &&
      (x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi);
    if (intersect) inside = !inside;
  }

  return inside;
}

/**
 * Checks if two bounding boxes overlap
 */
export function doBoundingBoxesOverlap(
  boxA: [number, number, number, number],
  boxB: [number, number, number, number],
  margin = 0
): boolean {
  const [minXa, minYa, maxXa, maxYa] = boxA;
  const [minXb, minYb, maxXb, maxYb] = boxB;

  return !(
    maxXa + margin < minXb ||
    minXa - margin > maxXb ||
    maxYa + margin < minYb ||
    minYa - margin > maxYb
  );
}

/**
 * Computes bounding box of a list of points
 */
export function computeBoundingBox(points: [number, number][]): [number, number, number, number] {
  if (points.length === 0) return [0, 0, 0, 0];
  let minX = points[0][0], maxX = points[0][0];
  let minY = points[0][1], maxY = points[0][1];

  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  return [minX, minY, maxX, maxY];
}

/**
 * Parses ESRI Shapefile Binary SHP
 */
export function parseShpBuffer(buffer: ArrayBuffer): {
  type: number;
  bbox: [number, number, number, number];
  features: {
    recordNumber: number;
    shapeType: number;
    numParts: number;
    numPoints: number;
    bbox?: [number, number, number, number];
    calcAreaAcres?: number;
    points?: [number, number][];
    parts?: number[];
  }[];
} {
  const dataView = new DataView(buffer);
  if (buffer.byteLength < 100) {
    throw new Error("Invalid SHP file: Buffer too small for 100-byte header.");
  }

  const fileCode = dataView.getInt32(0, false); // Big Endian: 9994
  if (fileCode !== 9994) {
    console.warn("Warning: Shapefile file code is not 9994:", fileCode);
  }

  const globalShapeType = dataView.getInt32(32, true);
  const xMin = dataView.getFloat64(36, true);
  const yMin = dataView.getFloat64(44, true);
  const xMax = dataView.getFloat64(52, true);
  const yMax = dataView.getFloat64(60, true);

  const features: {
    recordNumber: number;
    shapeType: number;
    numParts: number;
    numPoints: number;
    bbox?: [number, number, number, number];
    calcAreaAcres?: number;
    points?: [number, number][];
    parts?: number[];
  }[] = [];

  let offset = 100;
  while (offset + 8 <= buffer.byteLength) {
    const recNum = dataView.getInt32(offset, false);
    const contentLengthWords = dataView.getInt32(offset + 4, false);
    const contentLengthBytes = contentLengthWords * 2;
    const contentOffset = offset + 8;

    if (contentOffset + contentLengthBytes > buffer.byteLength) {
      break;
    }

    if (contentLengthBytes >= 4) {
      const shapeType = dataView.getInt32(contentOffset, true);
      
      if (shapeType === 5 || shapeType === 15 || shapeType === 25) {
        // Polygon / PolygonZ / PolygonM
        if (contentLengthBytes >= 44) {
          const recXmin = dataView.getFloat64(contentOffset + 4, true);
          const recYmin = dataView.getFloat64(contentOffset + 12, true);
          const recXmax = dataView.getFloat64(contentOffset + 20, true);
          const recYmax = dataView.getFloat64(contentOffset + 28, true);
          const numParts = dataView.getInt32(contentOffset + 36, true);
          const numPoints = dataView.getInt32(contentOffset + 40, true);

          // Parse parts
          const parts: number[] = [];
          for (let partIdx = 0; partIdx < numParts; partIdx++) {
            parts.push(dataView.getInt32(contentOffset + 44 + (partIdx * 4), true));
          }

          // Parse vertices to calculate shoelace area
          let pointsOffset = contentOffset + 44 + (numParts * 4);
          const points: [number, number][] = [];
          for (let p = 0; p < numPoints && pointsOffset + 16 <= contentOffset + contentLengthBytes; p++) {
            const px = dataView.getFloat64(pointsOffset, true);
            const py = dataView.getFloat64(pointsOffset + 8, true);
            points.push([px, py]);
            pointsOffset += 16;
          }

          const rawSqUnits = calculateMultiPartShoelaceArea(points, parts);
          // If coords are in meters (UTM/EPSG:32643/EPSG:32644, standard in Indian DILRMP surveys):
          // 1 Acre = 4046.8564224 Sq.Meters (exact 43,560 sq ft)
          let calcAreaAcres = 0;
          if (recXmin > 10000 || recYmin > 10000) {
            calcAreaAcres = rawSqUnits / 4046.8564224;
          } else {
            // Geographic lat/long degrees -> accurate geodesic approx at ~16° Lat (AP/Telangana/India)
            const avgLat = (recYmin + recYmax) / 2;
            const latRad = (avgLat * Math.PI) / 180;
            const metersPerDegLat = 111320;
            const metersPerDegLng = 111320 * Math.cos(latRad);
            const sqMeters = rawSqUnits * metersPerDegLat * metersPerDegLng;
            calcAreaAcres = sqMeters / 4046.8564224;
          }

          features.push({
            recordNumber: recNum,
            shapeType,
            numParts,
            numPoints,
            bbox: [recXmin, recYmin, recXmax, recYmax],
            calcAreaAcres: Number(calcAreaAcres.toFixed(6)),
            points,
            parts
          });
        }
      } else {
        features.push({
          recordNumber: recNum,
          shapeType,
          numParts: 0,
          numPoints: 0
        });
      }
    }

    offset = contentOffset + contentLengthBytes;
  }

  return {
    type: globalShapeType,
    bbox: [xMin, yMin, xMax, yMax],
    features
  };
}

/**
 * Intelligent column finder for DBF attributes
 */
function findAttributeValue(row: Record<string, any>, candidateNames: string[]): any {
  const keys = Object.keys(row);
  
  // 1. Exact normalized match in candidate priority order
  for (const candidate of candidateNames) {
    const normCand = candidate.toLowerCase().replace(/[\s_./()-]+/g, '');
    for (const key of keys) {
      const cleanKey = key.toLowerCase().replace(/[\s_./()-]+/g, '');
      if (cleanKey === normCand && row[key] !== undefined && row[key] !== null && String(row[key]).trim() !== '') {
        return row[key];
      }
    }
  }

  // 2. Substring match in candidate priority order
  for (const candidate of candidateNames) {
    const normCand = candidate.toLowerCase().replace(/[\s_./()-]+/g, '');
    if (normCand.length < 3) continue; // avoid 1-2 char false positives
    for (const key of keys) {
      const cleanKey = key.toLowerCase().replace(/[\s_./()-]+/g, '');
      if ((cleanKey.includes(normCand) || normCand.includes(cleanKey)) && row[key] !== undefined && row[key] !== null && String(row[key]).trim() !== '') {
        return row[key];
      }
    }
  }

  return undefined;
}

/**
 * Master Topology & Geometry Auditor for the entire SHP Layer.
 * Delegates to the tolerance-aware engine (see topologyEngine.ts): geometries are repaired first, tiny slivers /
 * overlaps / gaps below tolerance are ignored, and every finding carries a severity level.
 */
export function auditShpTopology(records: ShpRecord[], options: Partial<TopologyOptions> = {}): ShpTopologyAuditResult {
  return runTopologyAudit(records, options);
}

/**
 * Calculates the Dissolve Extent and Continuous Mass Area for the village SHP layer.
 * 
 * GIS Dissolve Principles:
 * 1. Removes Borders: Identifies and erases intersecting/touching line segments between adjacent touching parcels.
 * 2. Combines Geometries: Turns multiple separate parcel polygons into one continuous, unified village feature.
 * 3. Aggregates Data: Dissolves everything into a single continuous mass area (Dissolved Area),
 *    while Sum of Individual Extents is the arithmetic sum of all individual parcel areas in the SHP layer.
 */
/**
 * Cleans a coordinate ring by removing consecutive duplicate vertices and ensuring closure.
 */
function cleanPolygonRing(pts: [number, number][]): [number, number][] {
  if (!pts || pts.length < 3) return [];
  const cleaned: [number, number][] = [];
  for (let i = 0; i < pts.length; i++) {
    const pt = pts[i];
    if (cleaned.length === 0) {
      cleaned.push([pt[0], pt[1]]);
    } else {
      const last = cleaned[cleaned.length - 1];
      const distSq = Math.pow(pt[0] - last[0], 2) + Math.pow(pt[1] - last[1], 2);
      if (distSq > 1e-10) {
        cleaned.push([pt[0], pt[1]]);
      }
    }
  }
  // Ensure ring is closed (first point === last point)
  if (cleaned.length >= 3) {
    const first = cleaned[0];
    const last = cleaned[cleaned.length - 1];
    const distSq = Math.pow(first[0] - last[0], 2) + Math.pow(first[1] - last[1], 2);
    if (distSq > 1e-10) {
      cleaned.push([first[0], first[1]]);
    }
  }
  return cleaned;
}

/**
 * Merges an array of polygon geometries into a unified boundary using
 * the Martinez-Rueda-Feito boolean union algorithm (GIS Dissolve / Unary Union).
 * Combines multiple adjacent or overlapping geographic boundaries into a single boundary
 * that represents the total outer geographic limit (the extent) of those combined features.
 */
function mergePolygonsIntoUnifiedBoundary(polygons: Polygon[]): MultiPolygon {
  if (polygons.length === 0) return [];
  if (polygons.length === 1) return [polygons[0]];

  try {
    if (polygons.length <= 250) {
      return polygonClipping.union(polygons[0], ...polygons.slice(1));
    }

    // Process in batches for very large shapefiles to prevent call stack issues
    let current: (Polygon | MultiPolygon)[] = polygons;
    const batchSize = 100;
    while (current.length > 1) {
      const next: (Polygon | MultiPolygon)[] = [];
      for (let i = 0; i < current.length; i += batchSize) {
        const batch = current.slice(i, i + batchSize);
        if (batch.length === 1) {
          next.push(batch[0]);
        } else {
          const batchUnion = polygonClipping.union(batch[0], ...batch.slice(1));
          next.push(batchUnion);
        }
      }
      current = next;
    }
    return current[0] as MultiPolygon;
  } catch (err) {
    console.warn('Geometric union batch failed, falling back to incremental union:', err);
    let acc: MultiPolygon = [polygons[0]];
    for (let i = 1; i < polygons.length; i++) {
      try {
        acc = polygonClipping.union(acc, polygons[i]);
      } catch {
        // Continue merging remaining features
      }
    }
    return acc;
  }
}

export function calculateVillageDissolveExtent(
  records: ShpRecord[],
  topologyIssues: ShpTopologyIssue[] = []
): ShpDissolveExtentResult {
  // 1. Calculate Sum of Individual Extents using exact unrounded float precision
  const sumUnrounded = records.reduce((sum, r) => sum + (r.exactAreaAcres ?? r.areaAcres ?? 0), 0);
  const sumOfIndividualExtentsAcres = Number(sumUnrounded.toFixed(3));

  if (sumOfIndividualExtentsAcres === 0 || records.length === 0) {
    return {
      sumOfIndividualExtentsAcres: 0,
      sumOfIndividualExtentsSqMeters: 0,
      sumOfIndividualExtentsHectares: 0,
      dissolvedAreaAcres: 0,
      dissolvedAreaSqMeters: 0,
      dissolvedAreaHectares: 0,
      dissolvedPerimeterMeters: 0,
      grossPerimeterMeters: 0,
      sharedBordersErasedCount: 0,
      sharedBordersLengthMeters: 0,
      overlapVarianceAcres: 0,
      overlapVariancePercent: 0,
      isFullyContinuous: true,
      continuousPartsCount: 0,
      dissolvedRings: []
    };
  }

  const sumOfIndividualExtentsSqMeters = Number((sumUnrounded * 4046.8564224).toFixed(1));
  const sumOfIndividualExtentsHectares = Number((sumUnrounded * 0.40468564).toFixed(3));

  const isUtm = records.some(r => r.geometry?.points?.[0] && (r.geometry.points[0][0] > 10000 || r.geometry.points[0][1] > 10000));

  const getDistanceMeters = (p1: [number, number], p2: [number, number]): number => {
    const dx = p2[0] - p1[0];
    const dy = p2[1] - p1[1];
    if (isUtm) {
      return Math.sqrt(dx * dx + dy * dy);
    } else {
      const avgLat = (p1[1] + p2[1]) / 2;
      const latRad = (avgLat * Math.PI) / 180;
      const dyMeters = dy * 111320;
      const dxMeters = dx * 111320 * Math.cos(latRad);
      return Math.sqrt(dxMeters * dxMeters + dyMeters * dyMeters);
    }
  };

  // 2. Prepare Valid Polygon Geometries and compute gross perimeter
  const inputPolygons: Polygon[] = [];
  let grossPerimeterMeters = 0;

  for (const rec of records) {
    const pts = rec.geometry?.points;
    if (!pts || pts.length < 3) continue;

    for (let i = 0; i < pts.length - 1; i++) {
      grossPerimeterMeters += getDistanceMeters(pts[i], pts[i + 1]);
    }

    const rings: [number, number][][] = [];
    if (rec.geometry?.parts && rec.geometry.parts.length > 1) {
      const parts = rec.geometry.parts;
      for (let p = 0; p < parts.length; p++) {
        const start = parts[p];
        const end = p + 1 < parts.length ? parts[p + 1] : pts.length;
        const ring = pts.slice(start, end);
        const cleaned = cleanPolygonRing(ring);
        if (cleaned.length >= 4) {
          rings.push(cleaned);
        }
      }
    } else {
      const cleaned = cleanPolygonRing(pts);
      if (cleaned.length >= 4) {
        rings.push(cleaned);
      }
    }

    if (rings.length > 0) {
      inputPolygons.push(rings);
    }
  }

  // 3. Merge all LPMs into a single unified boundary (Dissolve Extent)
  const dissolvedMultiPoly = mergePolygonsIntoUnifiedBoundary(inputPolygons);

  // 4. Calculate Exact Dissolved Outer Perimeter and Dissolved Area of the unified boundary
  const dissolvedRings: [number, number][][] = [];
  let dissolvedGeomAreaSqUnits = 0;
  let dissolvedPerimeterMeters = 0;

  for (const poly of dissolvedMultiPoly) {
    if (!poly || poly.length === 0) continue;
    const outerRing = poly[0];
    if (outerRing && outerRing.length >= 3) {
      dissolvedRings.push(outerRing as [number, number][]);
      let polyArea = calculatePolygonShoelaceArea(outerRing as [number, number][]);

      for (let k = 0; k < outerRing.length - 1; k++) {
        dissolvedPerimeterMeters += getDistanceMeters(
          outerRing[k] as [number, number],
          outerRing[k + 1] as [number, number]
        );
      }

      // Subtract interior holes if any
      for (let h = 1; h < poly.length; h++) {
        const holeRing = poly[h];
        if (holeRing && holeRing.length >= 3) {
          polyArea -= calculatePolygonShoelaceArea(holeRing as [number, number][]);
        }
      }

      dissolvedGeomAreaSqUnits += Math.max(0, polyArea);
    }
  }

  // Convert Dissolved Area to Acres
  let dissolvedAreaAcres = 0;
  if (dissolvedGeomAreaSqUnits > 0) {
    if (isUtm) {
      dissolvedAreaAcres = Number((dissolvedGeomAreaSqUnits / 4046.8564224).toFixed(3));
    } else {
      const avgLat = records[0]?.geometry?.bbox
        ? (records[0].geometry.bbox[1] + records[0].geometry.bbox[3]) / 2
        : 16;
      const latRad = (avgLat * Math.PI) / 180;
      const sqMeters = dissolvedGeomAreaSqUnits * 111320 * (111320 * Math.cos(latRad));
      dissolvedAreaAcres = Number((sqMeters / 4046.8564224).toFixed(3));
    }
  } else {
    // Fallback if geometry union produced 0
    const overlapIssues = topologyIssues.filter(i => i.type === 'OVERLAP');
    let totalOverlapAcres = 0;
    for (const iss of overlapIssues) {
      totalOverlapAcres += iss.areaAcres || 0;
    }
    dissolvedAreaAcres = Number(Math.max(0.001, sumUnrounded - totalOverlapAcres).toFixed(3));
  }

  const dissolvedAreaSqMeters = Number((dissolvedAreaAcres * 4046.8564224).toFixed(1));
  const dissolvedAreaHectares = Number((dissolvedAreaAcres * 0.40468564).toFixed(3));

  const overlapVarianceAcres = Number(Math.max(0, sumOfIndividualExtentsAcres - dissolvedAreaAcres).toFixed(3));
  const overlapVariancePercent = dissolvedAreaAcres > 0
    ? Number(((overlapVarianceAcres / dissolvedAreaAcres) * 100).toFixed(2))
    : 0;

  const sharedBordersLengthMeters = Number(Math.max(0, (grossPerimeterMeters - dissolvedPerimeterMeters) / 2).toFixed(1));
  const sharedBordersErasedCount = Math.max(0, Math.round(sharedBordersLengthMeters / 30));

  const continuousPartsCount = Math.max(1, dissolvedRings.length);
  const isFullyContinuous = continuousPartsCount <= 1;

  return {
    sumOfIndividualExtentsAcres,
    sumOfIndividualExtentsSqMeters,
    sumOfIndividualExtentsHectares,
    dissolvedAreaAcres,
    dissolvedAreaSqMeters,
    dissolvedAreaHectares,
    dissolvedPerimeterMeters: Number(dissolvedPerimeterMeters.toFixed(1)),
    grossPerimeterMeters: Number(grossPerimeterMeters.toFixed(1)),
    sharedBordersErasedCount,
    sharedBordersLengthMeters,
    overlapVarianceAcres,
    overlapVariancePercent,
    isFullyContinuous,
    continuousPartsCount,
    dissolvedRings
  };
}

/**
 * Computes the dissolved / union geographic area of all parcels in the SHP layer.
 * If overlapping parcels exist, their overlapping zone is merged and counted once,
 * matching GIS geoprocessing `Dissolve` or `UnaryUnion` operations.
 */
export function calculateDissolvedShpArea(
  records: ShpRecord[],
  topologyIssues: ShpTopologyIssue[] = []
): {
  grossLpmSumAcres: number;
  dissolvedAreaAcres: number;
  overlapVarianceAcres: number;
  overlapVariancePercent: number;
  dissolveResult: ShpDissolveExtentResult;
} {
  const result = calculateVillageDissolveExtent(records, topologyIssues);
  return {
    grossLpmSumAcres: result.sumOfIndividualExtentsAcres,
    dissolvedAreaAcres: result.dissolvedAreaAcres,
    overlapVarianceAcres: result.overlapVarianceAcres,
    overlapVariancePercent: result.overlapVariancePercent,
    dissolveResult: result
  };
}

/**
 * Detects the specific attribute column name for LPM area/extent from the DBF attribute table
 */
export function detectAttributeAreaColumn(dbfRows: Record<string, any>[]): string | null {
  if (!dbfRows || dbfRows.length === 0) return null;
  const sample = dbfRows[0] || {};
  const keys = Object.keys(sample);
  if (keys.length === 0) return null;

  const isIgnored = (col: string) => {
    const l = col.toLowerCase().replace(/[\s_.-]+/g, '');
    return l.includes('length') || l.includes('leng') || l.includes('perim') || 
           l.includes('name') || l.includes('pattadar') || l.includes('owner') ||
           l.includes('khata') || l.includes('survey') || l.includes('syno') ||
           l.includes('remarks') || l.includes('status') || l.includes('village') ||
           l.includes('date') || l.includes('year') || l.includes('objectid') || l.includes('fid');
  };

  // Group 1: Explicit cadastral area/extent attribute columns in Acres
  const group1 = [
    'lpm_extent', 'lpmextent', 'lpm_ext', 'lpmext', 'lp_extent', 'lpextent',
    'extent_ac', 'extentac', 'extent_acres', 'extentacres', 'ext_ac', 'extac', 'ext_acres', 'extacres', 'ext_acre', 'extacre',
    'extent', 'extnt',
    'lpm_area', 'lpmarea', 'lp_area', 'lparea',
    'area_ac', 'areaac', 'area_acres', 'areaacres', 'acres', 'acre', 'area_in_ac', 'area_in_acres',
    'parcel_ext', 'parcelext', 'parcel_extent', 'parcelextent', 'parcel_area', 'parcelarea',
    'total_extent', 'totalextent', 'land_extent', 'landextent',
    'survey_extent', 'surveyextent', 'surv_ext', 'survext', 'sy_extent', 'syextent',
    'area', 'ext'
  ];

  for (const cand of group1) {
    const matchedKey = keys.find(k => !isIgnored(k) && k.toLowerCase().replace(/[\s_.-]+/g, '') === cand);
    if (matchedKey) {
      const hasNumeric = dbfRows.slice(0, 15).some(r => {
        const v = r[matchedKey];
        return v !== undefined && v !== null && v !== '' && !isNaN(Number(String(v).replace(/[^\d.-]/g, '')));
      });
      if (hasNumeric) return matchedKey;
    }
  }

  // Group 2: Substring matches for cadastral area/extent (e.g. "EXT_ACRE", "PARCEL_AC", etc.)
  for (const cand of ['extent', 'area_ac', 'acres', 'lpm_ext', 'ext', 'area']) {
    const matchedKey = keys.find(k => !isIgnored(k) && k.toLowerCase().replace(/[\s_.-]+/g, '').includes(cand));
    if (matchedKey) {
      const hasNumeric = dbfRows.slice(0, 15).some(r => {
        const v = r[matchedKey];
        return v !== undefined && v !== null && v !== '' && !isNaN(Number(String(v).replace(/[^\d.-]/g, '')));
      });
      if (hasNumeric) return matchedKey;
    }
  }

  // Group 3: Unit-specific area columns (sqm, hectares, cents, guntas)
  const group3 = ['area_sqm', 'areasqm', 'area_sq_m', 'sqm_area', 'hectares', 'cents', 'guntas'];
  for (const cand of group3) {
    const matchedKey = keys.find(k => !isIgnored(k) && k.toLowerCase().replace(/[\s_.-]+/g, '').includes(cand));
    if (matchedKey) return matchedKey;
  }

  // Group 4: Fallback to Shape_Area or GIS geometry fields (ONLY if no cadastral attribute exists)
  const group4 = ['shape_area', 'shapearea', 'shape_ar', 'st_area', 'starea', 'gis_area', 'gisarea', 'calc_area', 'calcarea'];
  for (const cand of group4) {
    const matchedKey = keys.find(k => k.toLowerCase().replace(/[\s_.-]+/g, '').includes(cand));
    if (matchedKey) return matchedKey;
  }

  return null;
}

/**
 * Extracts and processes SHP records from DBF rows and optional SHP geometries
 */
export function buildShpRecords(
  dbfRows: Record<string, any>[],
  shpGeometries?: { 
    numParts: number; 
    numPoints: number; 
    bbox?: [number, number, number, number]; 
    calcAreaAcres?: number;
    points?: [number, number][];
    parts?: number[];
  }[]
): ShpRecord[] {
  const records: ShpRecord[] = [];

  const lpmCandidates = ['lpm_no', 'lpmno', 'lpm', 'lp_no', 'parcel_no', 'parcel_id', 'lpm_num', 'parcelno', 'lpm_number', 'lpno'];
  const areaCandidates = ['lpm_extent', 'extent', 'extent_ac', 'area_ac', 'area_acres', 'acres', 'ext_acres', 'parcel_ext', 'lpm_area', 'area', 'land_extent', 'shp_area', 'gis_area', 'calc_area', 'area_sqm', 'hectares'];
  const surveyCandidates = ['survey_no', 'surveyno', 'sy_no', 'syno', 'old_sy_no', 'sy_num'];
  const khataCandidates = ['khata_no', 'khatano', 'khata', 'kkhatano', 'khata_num', 'account_no'];
  const pattadarCandidates = ['pattadar_name', 'pattadar', 'owner_name', 'pattadar_nam', 'name', 'enjoyer_name'];

  const detectedAreaCol = detectAttributeAreaColumn(dbfRows);

  for (let i = 0; i < dbfRows.length; i++) {
    const row = dbfRows[i];
    const geom = shpGeometries?.[i];

    // Find LPM Number
    let rawLpm = findAttributeValue(row, lpmCandidates);
    let lpmNo = normalizeLpmNumber(rawLpm);
    if (!lpmNo) {
      // Fallback: Check if first column looks like an LPM number or index
      const firstVal = Object.values(row)[0];
      if (firstVal !== undefined && firstVal !== null) {
        lpmNo = normalizeLpmNumber(firstVal);
      }
      if (!lpmNo) {
        lpmNo = String(i + 1);
      }
    }

    // Find Area / Extent directly from the attribute table
    let rawArea: any = undefined;
    if (detectedAreaCol && row[detectedAreaCol] !== undefined && row[detectedAreaCol] !== null && String(row[detectedAreaCol]).trim() !== '') {
      rawArea = row[detectedAreaCol];
    } else {
      rawArea = findAttributeValue(row, areaCandidates);
    }

    let areaAcres = 0;
    let exactAreaAcres = 0;
    let rawAreaUnit = 'Acres';

    if (rawArea !== undefined && rawArea !== null && rawArea !== '') {
      const parsedNum = typeof rawArea === 'number' ? rawArea : parseFloat(String(rawArea).replace(/[^\d.-]/g, ''));
      if (!isNaN(parsedNum) && parsedNum >= 0) {
        const colLower = (detectedAreaCol || '').toLowerCase();

        if (colLower.includes('sqm') || colLower.includes('sq_m') || ((colLower.includes('shape_area') || colLower.includes('shapearea')) && parsedNum > 4000)) {
          // Explicitly in Sq.Meters
          areaAcres = parsedNum / 4046.8564224;
          exactAreaAcres = areaAcres;
          rawAreaUnit = 'Sq.Meters';
        } else if (colLower.includes('cent')) {
          areaAcres = parsedNum / 100;
          exactAreaAcres = areaAcres;
          rawAreaUnit = 'Cents';
        } else if (colLower.includes('gunta')) {
          areaAcres = parsedNum / 40;
          exactAreaAcres = areaAcres;
          rawAreaUnit = 'Guntas';
        } else if (colLower.includes('hect')) {
          areaAcres = parsedNum * 2.4710538146717;
          exactAreaAcres = areaAcres;
          rawAreaUnit = 'Hectares';
        } else {
          // Standard DLR / Cadastral DBF area is recorded in decimal ACRES directly in the attribute table
          areaAcres = parsedNum;
          exactAreaAcres = parsedNum;
          rawAreaUnit = 'Acres (Attribute Table)';
        }
      }
    }

    // If DBF area was missing or 0 but SHP geometry provided calculated area:
    if ((areaAcres === 0 || isNaN(areaAcres)) && geom?.calcAreaAcres && geom.calcAreaAcres > 0) {
      areaAcres = geom.calcAreaAcres;
      exactAreaAcres = geom.calcAreaAcres;
      rawAreaUnit = 'GIS Geometry Area';
    }

    // Extract other metadata
    const surveyNo = String(findAttributeValue(row, surveyCandidates) || '').trim();
    const khataNo = String(findAttributeValue(row, khataCandidates) || '').trim();
    const pattadarName = String(findAttributeValue(row, pattadarCandidates) || '').trim();

    records.push({
      id: `shp-${i + 1}`,
      recordIndex: i + 1,
      lpmNo,
      areaAcres: Number(areaAcres.toFixed(4)),
      exactAreaAcres: exactAreaAcres,
      rawArea: typeof rawArea === 'number' ? rawArea : parseFloat(String(rawArea || 0)),
      rawAreaUnit,
      surveyNo: surveyNo || undefined,
      khataNo: khataNo || undefined,
      pattadarName: pattadarName || undefined,
      attributes: row,
      geometry: geom ? {
        type: 'Polygon',
        numParts: geom.numParts,
        numPoints: geom.numPoints,
        bbox: geom.bbox,
        calcAreaAcres: geom.calcAreaAcres,
        points: geom.points,
        parts: geom.parts
      } : undefined
    });
  }

  return records;
}

/**
 * Extracts files from a .rar archive using client-side WebAssembly with server endpoint fallback
 */
export async function extractRarFiles(rarFile: File): Promise<{ name: string; buffer: ArrayBuffer }[]> {
  const arrayBuffer = await rarFile.arrayBuffer();

  // 1. Try client-side WebAssembly extraction first
  try {
    const { createExtractorFromData } = await import('node-unrar-js/esm');
    let wasmBinary: ArrayBuffer | undefined = undefined;
    try {
      // @ts-expect-error wasm asset url import via Vite
      const wasmMod = await import('node-unrar-js/esm/js/unrar.wasm?url');
      const wasmUrl = (wasmMod as any)?.default || wasmMod;
      if (typeof wasmUrl === 'string') {
        const wasmRes = await fetch(wasmUrl);
        if (wasmRes.ok) {
          wasmBinary = await wasmRes.arrayBuffer();
        }
      }
    } catch {
      // If fetching wasm via URL is unsupported or blocked, proceed without wasmBinary or fallback to server
    }

    const extractor = await createExtractorFromData({
      data: arrayBuffer,
      wasmBinary,
    });
    const extracted = extractor.extract();
    const results: { name: string; buffer: ArrayBuffer }[] = [];

    for (const file of extracted.files) {
      if (!file.fileHeader.flags.directory && file.extraction) {
        const uint8 = file.extraction;
        results.push({
          name: file.fileHeader.name,
          buffer: uint8.buffer.slice(uint8.byteOffset, uint8.byteOffset + uint8.byteLength),
        });
      }
    }

    if (results.length > 0) {
      return results;
    }
  } catch (clientErr) {
    console.warn("Client-side RAR extraction failed, falling back to server extraction:", clientErr);
  }

  // 2. Server-side fallback via /api/extract-rar
  try {
    const response = await fetch('/api/extract-rar', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-rar-compressed',
      },
      body: arrayBuffer,
    });

    if (!response.ok) {
      const errJson = await response.json().catch(() => ({}));
      throw new Error(errJson.error || `Server extraction failed with status ${response.status}`);
    }

    const data = await response.json();
    if (data.files && Array.isArray(data.files)) {
      return data.files.map((f: { name: string; contentBase64: string }) => {
        const binaryString = atob(f.contentBase64);
        const len = binaryString.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        return {
          name: f.name,
          buffer: bytes.buffer,
        };
      });
    }
  } catch (serverErr) {
    console.error("Server-side RAR extraction fallback failed:", serverErr);
    throw new Error("Failed to extract RAR archive. Please ensure the archive is valid and not password protected.");
  }

  return [];
}

/**
 * Handles multi-file uploads (CPG, DBF, PRJ, QMD, SHP, SHX), ZIP archives, and RAR archives
 */
export async function parseShapefileLayerFiles(files: File[]): Promise<{
  records: ShpRecord[];
  status: ShpFileSetStatus;
}> {
  const status: ShpFileSetStatus = {
    shp: false,
    dbf: false,
    shx: false,
    prj: false,
    cpg: false,
    qmd: false,
    fileNames: {},
  };

  // Check if a ZIP or RAR archive file was uploaded
  const zipFile = files.find(f => f.name.toLowerCase().endsWith('.zip'));
  const rarFile = files.find(f => f.name.toLowerCase().endsWith('.rar'));
  let bufferMap: Record<string, ArrayBuffer> = {};
  let textMap: Record<string, string> = {};

  if (zipFile) {
    const zip = new JSZip();
    const zipData = await zip.loadAsync(zipFile);
    
    for (const [filename, fileEntry] of Object.entries(zipData.files)) {
      if (!fileEntry.dir) {
        const lowerName = filename.toLowerCase();
        const ext = lowerName.split('.').pop();
        if (ext && ['shp', 'dbf', 'shx', 'prj', 'cpg', 'qmd'].includes(ext)) {
          const buf = await fileEntry.async('arraybuffer');
          bufferMap[ext] = buf;
          status.fileNames[ext as keyof ShpFileSetStatus['fileNames']] = filename.split('/').pop() || filename;
          status[ext as keyof Omit<ShpFileSetStatus, 'fileNames' | 'crsInfo' | 'encoding'>] = true;
          
          if (['prj', 'cpg', 'qmd'].includes(ext)) {
            const txt = await fileEntry.async('text');
            textMap[ext] = txt;
          }
        }
      }
    }
  }

  if (rarFile) {
    const extractedEntries = await extractRarFiles(rarFile);
    for (const entry of extractedEntries) {
      const lowerName = entry.name.toLowerCase();
      const ext = lowerName.split('.').pop();
      if (ext && ['shp', 'dbf', 'shx', 'prj', 'cpg', 'qmd'].includes(ext)) {
        bufferMap[ext] = entry.buffer;
        status.fileNames[ext as keyof ShpFileSetStatus['fileNames']] = entry.name.split('/').pop() || entry.name;
        status[ext as keyof Omit<ShpFileSetStatus, 'fileNames' | 'crsInfo' | 'encoding'>] = true;

        if (['prj', 'cpg', 'qmd'].includes(ext)) {
          const txt = new TextDecoder('utf-8').decode(entry.buffer);
          textMap[ext] = txt;
        }
      }
    }
  }

  // Also process any loose files (or supplement if archive missed something)
  for (const file of files) {
    const ext = file.name.toLowerCase().split('.').pop();
    if (ext && ['shp', 'dbf', 'shx', 'prj', 'cpg', 'qmd'].includes(ext) && !bufferMap[ext]) {
      const buf = await file.arrayBuffer();
      bufferMap[ext] = buf;
      status.fileNames[ext as keyof ShpFileSetStatus['fileNames']] = file.name;
      status[ext as keyof Omit<ShpFileSetStatus, 'fileNames' | 'crsInfo' | 'encoding'>] = true;

      if (['prj', 'cpg', 'qmd'].includes(ext)) {
        const txt = await file.text();
        textMap[ext] = txt;
      }
    }
  }

  // Encoding from CPG
  let encoding = 'utf-8';
  if (textMap['cpg']) {
    const cpgVal = textMap['cpg'].trim();
    status.encoding = cpgVal;
    if (cpgVal.includes('1252')) encoding = 'windows-1252';
    else if (cpgVal.includes('UTF-8') || cpgVal.includes('UTF8')) encoding = 'utf-8';
    else encoding = cpgVal;
  }

  // CRS from PRJ
  if (textMap['prj']) {
    const prjTxt = textMap['prj'].trim();
    const match = prjTxt.match(/(?:PROJCS|GEOGCS)\["([^"]+)"/);
    status.crsInfo = match ? match[1] : prjTxt.slice(0, 50);
  }

  let dbfRows: Record<string, any>[] = [];
  if (bufferMap['dbf']) {
    const parsedDbf = parseDbfBuffer(bufferMap['dbf'], encoding);
    dbfRows = parsedDbf.rows;
  }

  let shpGeoms: { 
    numParts: number; 
    numPoints: number; 
    bbox?: [number, number, number, number]; 
    calcAreaAcres?: number;
    points?: [number, number][];
    parts?: number[];
  }[] | undefined;

  if (bufferMap['shp']) {
    try {
      const parsedShp = parseShpBuffer(bufferMap['shp']);
      shpGeoms = parsedShp.features;
    } catch (e) {
      console.warn("Could not parse SHP geometry:", e);
    }
  }

  // If DBF was not provided but SHP was, create synthetic rows based on geometries
  if (dbfRows.length === 0 && shpGeoms && shpGeoms.length > 0) {
    dbfRows = shpGeoms.map((g, idx) => ({
      LPM_NO: String(idx + 1),
      AREA_AC: g.calcAreaAcres || 0
    }));
  }

  const records = buildShpRecords(dbfRows, shpGeoms);
  return { records, status };
}

/**
 * Reconciles the SHP Layer against the DLR_Report records.
 * Compares:
 * 1. LPM Number and Area (Acres) with DLR LPM Number and LPM Extent.
 * 2. Area Mismatches.
 * 3. Duplicate LPMs in SHP.
 * 4. Missing in DLR (present in SHP only).
 * 5. Missing in SHP (present in DLR only).
 * 6. Joint / Multi-entry LPMs in DLR.
 * 7. Spatial Overlaps between SHP parcels.
 * 8. Unassigned gaps & slivers.
 * 9. Invalid geometries (self-intersections, unclosed rings, duplicate vertices).
 */
export function compareShpWithDlr(shpRecords: ShpRecord[], dlrRecords: LandRecord[], options: { skipTopology?: boolean; topology?: Partial<TopologyOptions> } = {}): {
  items: ShpDlrComparisonItem[];
  summary: ShpAuditSummary;
  topologyResult: ShpTopologyAuditResult;
} {
  // Exclude records with remarks (Deleted by JC & Deleted by MRO & Deleted by RDO)
  // because these deleted extents would distort the true sum of extent covered
  const onlyDlr = dlrRecords.filter(r => (r.isDlr !== false) && !isDeletedByOfficerRemark(r));
  const deletedDlr = dlrRecords.filter(r => (r.isDlr !== false) && isDeletedByOfficerRemark(r));
  const deletedLpmSet = new Set(deletedDlr.map(r => normalizeLpmNumber(r.lpmNo)).filter(Boolean));

  // Also exclude any SHP features that explicitly have Deleted by MRO/RDO/JC in their DBF attributes
  const activeShpRecords = shpRecords.filter(s => {
    if (!s.attributes) return true;
    return !Object.values(s.attributes).some(v => v !== undefined && v !== null && isDeletedByOfficerRemark(String(v)));
  });

  // Run comprehensive GIS Topology & Geometry validation
  const topologyResult: ShpTopologyAuditResult = options.skipTopology
    ? { totalIssues: 0, overlapCount: 0, gapCount: 0, invalidGeomCount: 0, issues: [], ignored: [], summaryRows: [] }
    : auditShpTopology(activeShpRecords, options.topology);

  // Group DLR records by normalized LPM No
  const dlrByLpm = new Map<string, LandRecord[]>();
  for (const r of onlyDlr) {
    const norm = normalizeLpmNumber(r.lpmNo);
    if (!norm) continue;
    if (!dlrByLpm.has(norm)) {
      dlrByLpm.set(norm, []);
    }
    dlrByLpm.get(norm)!.push(r);
  }

  // Group SHP records by normalized LPM No
  const shpByLpm = new Map<string, ShpRecord[]>();
  for (const s of activeShpRecords) {
    const norm = normalizeLpmNumber(s.lpmNo);
    if (!norm) continue;
    if (!shpByLpm.has(norm)) {
      shpByLpm.set(norm, []);
    }
    shpByLpm.get(norm)!.push(s);
  }

  // Union of all LPM Numbers
  const allLpms = Array.from(new Set([...Array.from(shpByLpm.keys()), ...Array.from(dlrByLpm.keys())]));
  
  // Sort naturally
  allLpms.sort((a, b) => {
    const numA = parseFloat(a);
    const numB = parseFloat(b);
    if (!isNaN(numA) && !isNaN(numB)) {
      return numA - numB;
    }
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  });

  // Pre-calculate DLR LPM Extents: Duplicate LPMs must be excluded — each LPM extent counted only once
  const uniqueDlrLpmExtents = new Map<string, number>();
  for (const [normLpm, dlrList] of dlrByLpm.entries()) {
    if (!dlrList || dlrList.length === 0) continue;

    // 1. Check if any entry has primary registered lpmNoExtent > 0 (Column C of DLR)
    const primaryWithExt = dlrList.find(r => r.lpmNoExtent !== undefined && !isNaN(r.lpmNoExtent) && r.lpmNoExtent > 0);
    if (primaryWithExt && primaryWithExt.lpmNoExtent) {
      uniqueDlrLpmExtents.set(normLpm, Number(primaryWithExt.lpmNoExtent.toFixed(3)));
      continue;
    }

    // 2. Check if all duplicate rows have identical extent (repeated entries for joint enjoyers)
    const firstExt = dlrList[0].extent || 0;
    const isIdentical = dlrList.every(r => Math.abs((r.extent || 0) - firstExt) < 0.0001);
    if (isIdentical && firstExt > 0) {
      uniqueDlrLpmExtents.set(normLpm, Number(firstExt.toFixed(3)));
      continue;
    }

    // 3. If rows have fractional shares composing the LPM, sum them once for this LPM
    const fractionalSum = Number(dlrList.reduce((sum, r) => sum + (r.extent || 0), 0).toFixed(3));
    uniqueDlrLpmExtents.set(normLpm, fractionalSum);
  }

  // Calculate Total DLR Revenue Extent with duplicate LPMs excluded
  let totalDlrAreaAcresUnrounded = 0;
  for (const ext of uniqueDlrLpmExtents.values()) {
    totalDlrAreaAcresUnrounded += ext;
  }
  const totalDlrAreaAcres = Number(totalDlrAreaAcresUnrounded.toFixed(3));

  const items: ShpDlrComparisonItem[] = [];

  let exactMatchesCount = 0;
  let areaMismatchesCount = 0;
  let totalMismatchesAreaDelta = 0;
  let missingInDlrCount = 0;
  let missingInDlrTotalArea = 0;
  let missingInShpCount = 0;
  let missingInShpTotalArea = 0;
  let duplicateInShpCount = 0;
  let multiEntryDlrCount = 0;

  for (const lpmNo of allLpms) {
    const shpList = shpByLpm.get(lpmNo) || [];
    const dlrList = dlrByLpm.get(lpmNo) || [];

    const hasShp = shpList.length > 0;
    const hasDlr = dlrList.length > 0;

    // SHP area computed directly from attribute table values (rounded to 3 decimal places)
    const shpArea = hasShp 
      ? Number(shpList.reduce((sum, s) => sum + (s.exactAreaAcres ?? s.areaAcres ?? 0), 0).toFixed(3)) 
      : 0;

    // DLR extent: each LPM extent counted only once (rounded to 3 decimal places)
    let dlrExtent = 0;
    if (hasDlr) {
      dlrExtent = Number((uniqueDlrLpmExtents.get(lpmNo) ?? 0).toFixed(3));
    }

    let status: ShpDlrComparisonItem['status'] = 'MATCH';
    const variance = Number((shpArea - dlrExtent).toFixed(3));
    const absVariance = Math.abs(variance);
    const variancePercent = dlrExtent > 0 ? Number(((absVariance / dlrExtent) * 100).toFixed(2)) : 100;
    let remarks = '';

    // Primary DLR details
    const dlrPrimary = dlrList[0];
    const dlrKhataNo = dlrList.map(r => r.khataNo).filter(Boolean).join(', ') || '---';
    const dlrPattadarName = dlrList.map(r => r.pattadarName).filter(Boolean).join(', ') || '---';
    const dlrSurveyNo = dlrList.map(r => r.surveyNo).filter(Boolean).join(', ') || '---';
    const dlrLandNature = dlrPrimary?.landNatureBroad || dlrPrimary?.landNature || '---';
    const dlrClassification = dlrPrimary?.landClassificationBroad || dlrPrimary?.landClassification || '---';

    // Primary SHP details
    const shpPrimary = shpList[0];

    // Collect topology issues for this specific LPM
    const lpmTopologyIssues = topologyResult.issues.filter(issue => issue.affectedLpms.includes(lpmNo));

    if (shpList.length > 1) {
      duplicateInShpCount++;
      status = 'DUPLICATE_IN_SHP';
      remarks = `Duplicate LPM detected in SHP layer (${shpList.length} features share LPM ${lpmNo}).`;
    } else if (!hasDlr) {
      missingInDlrCount++;
      missingInDlrTotalArea += shpArea;
      status = 'MISSING_IN_DLR';
      if (deletedLpmSet.has(lpmNo)) {
        remarks = `LPM ${lpmNo} is present in the GIS SHP layer (${shpArea.toFixed(3)} Ac) but was marked as Deleted by JC/MRO/RDO or Mutation/Rectification Rejected in DLR (excluded from active ledger).`;
      } else {
        remarks = `LPM ${lpmNo} is present in the GIS SHP layer (${shpArea.toFixed(3)} Ac) but missing from the DLR_Report.`;
      }
    } else if (!hasShp) {
      missingInShpCount++;
      missingInShpTotalArea += dlrExtent;
      status = 'MISSING_IN_SHP';
      remarks = `LPM ${lpmNo} is present in DLR_Report (${dlrExtent.toFixed(3)} Ac, Khata ${dlrKhataNo}) but missing from the GIS SHP layer.`;
    } else if (absVariance > 0.001) {
      areaMismatchesCount++;
      totalMismatchesAreaDelta += absVariance;
      status = 'AREA_MISMATCH';
      if (variance > 0) {
        remarks = `SHP Area is LARGER than DLR Extent by +${variance.toFixed(3)} Acres (+${variancePercent}%).`;
      } else {
        remarks = `SHP Area is SMALLER than DLR Extent by ${variance.toFixed(3)} Acres (-${variancePercent}%).`;
      }
    } else if (dlrList.length > 1) {
      multiEntryDlrCount++;
      status = 'MULTI_ENTRY_DLR';
      remarks = `Extent matches (${shpArea.toFixed(3)} Ac). Contains ${dlrList.length} joint enjoyer entries in DLR.`;
    } else {
      exactMatchesCount++;
      status = 'MATCH';
      remarks = `Exact match. GIS SHP area (${shpArea.toFixed(3)} Ac) matches DLR Extent (${dlrExtent.toFixed(3)} Ac).`;
    }

    if (lpmTopologyIssues.length > 0) {
      const topTypes = lpmTopologyIssues.map(i => i.type).join(', ');
      remarks += ` [⚠️ Topology Notice: ${lpmTopologyIssues.length} issue(s) detected: ${topTypes}]`;
    }

    items.push({
      lpmNo,
      status,
      shpArea,
      dlrExtent,
      variance,
      absVariance,
      variancePercent,
      dlrCount: dlrList.length,
      dlrKhataNo,
      dlrPattadarName,
      dlrSurveyNo,
      dlrLandNature,
      dlrClassification,
      dlrRecords: dlrList,
      shpCount: shpList.length,
      shpSurveyNo: shpPrimary?.surveyNo,
      shpAttributes: shpPrimary?.attributes,
      shpGeometryInfo: shpPrimary?.geometry ? {
        type: shpPrimary.geometry.type,
        numPoints: shpPrimary.geometry.numPoints,
        calcAreaAcres: shpPrimary.geometry.calcAreaAcres,
        bbox: shpPrimary.geometry.bbox,
        points: shpPrimary.geometry.points
      } : undefined,
      topologyIssues: lpmTopologyIssues,
      remarks
    });
  }

  // When only the comparison rows are needed (workbook sheet), skip the expensive polygon union (dissolve).
  const dissolvedStats = options.skipTopology
    ? { ...calculateDissolvedShpArea([], []), grossLpmSumAcres: activeShpRecords.reduce((s, r) => s + (r.areaAcres || 0), 0) }
    : calculateDissolvedShpArea(activeShpRecords, topologyResult.issues);
  const totalGrossLpmAreaAcres = dissolvedStats.grossLpmSumAcres;
  const totalDissolvedShpAreaAcres = dissolvedStats.dissolvedAreaAcres;
  const overlapVarianceAcres = dissolvedStats.overlapVarianceAcres;
  const overlapVariancePercent = dissolvedStats.overlapVariancePercent;

  // Total SHP Gross Area directly from attribute table values
  const totalShpAreaAcres = totalGrossLpmAreaAcres;

  const summary: ShpAuditSummary = {
    totalShpFeatures: activeShpRecords.length,
    totalUniqueShpLpms: shpByLpm.size,
    totalGrossLpmAreaAcres,
    totalDissolvedShpAreaAcres,
    overlapVarianceAcres,
    overlapVariancePercent,
    totalShpAreaAcres,
    dissolveResult: dissolvedStats.dissolveResult,
    totalDlrLpms: dlrByLpm.size,
    totalDlrAreaAcres,
    exactMatchesCount,
    areaMismatchesCount,
    totalMismatchesAreaDelta: Number(totalMismatchesAreaDelta.toFixed(3)),
    missingInDlrCount,
    missingInDlrTotalArea: Number(missingInDlrTotalArea.toFixed(3)),
    missingInShpCount,
    missingInShpTotalArea: Number(missingInShpTotalArea.toFixed(3)),
    duplicateInShpCount,
    multiEntryDlrCount,
    totalTopologyIssues: topologyResult.totalIssues,
    overlapsCount: topologyResult.overlapCount,
    gapsCount: topologyResult.gapCount,
    invalidGeometryCount: topologyResult.invalidGeomCount
  };

  return { items, summary, topologyResult };
}

/**
 * Generates realistic polygon vertex coordinates in UTM coordinate grid
 */
function createSyntheticPolygonPoints(
  centerX: number,
  centerY: number,
  radiusMeters: number,
  numSides: number,
  irregularity = 0.15
): [number, number][] {
  const points: [number, number][] = [];
  const angleStep = (Math.PI * 2) / numSides;

  for (let i = 0; i < numSides; i++) {
    const angle = i * angleStep;
    const offset = 1 + (Math.sin(i * 3) * irregularity);
    const r = radiusMeters * offset;
    const x = Number((centerX + Math.cos(angle) * r).toFixed(3));
    const y = Number((centerY + Math.sin(angle) * r).toFixed(3));
    points.push([x, y]);
  }

  // Close ring
  points.push([points[0][0], points[0][1]]);
  return points;
}

/**
 * Generates high quality realistic demo Shapefile dataset linked to village DLR records
 * Includes realistic parcel polygons, coordinates, and intentional topology anomalies for testing!
 */
export function generateDemoShpLayer(dlrRecords: LandRecord[]): {
  records: ShpRecord[];
  status: ShpFileSetStatus;
} {
  // Exclude records with remarks (Deleted by JC & Deleted by MRO & Deleted by RDO)
  const onlyDlr = dlrRecords.filter(r => r.isDlr && !isDeletedByOfficerRemark(r));
  
  // Extract unique LPMs from DLR
  const lpmMap = new Map<string, { extent: number; surveyNo: string; khataNo: string; pattadarName: string }>();
  for (const r of onlyDlr) {
    const norm = normalizeLpmNumber(r.lpmNo);
    if (!norm) continue;
    if (!lpmMap.has(norm)) {
      lpmMap.set(norm, {
        extent: r.lpmNoExtent || r.extent || 1.0,
        surveyNo: r.surveyNo || '1',
        khataNo: r.khataNo || '1',
        pattadarName: r.pattadarName || 'Pattadar'
      });
    }
  }

  const uniqueLpms = Array.from(lpmMap.entries());
  const shpRecords: ShpRecord[] = [];

  // Base UTM Coordinate Anchor (Zone 44N Andhra Pradesh Survey Grid)
  const baseUtmX = 452100.0;
  const baseUtmY = 1785400.0;
  const gridSpacing = 85.0;

  let idx = 1;
  for (let i = 0; i < uniqueLpms.length; i++) {
    const [lpmNo, data] = uniqueLpms[i];

    // Intentional discrepancies:
    // 1. Skip 1 LPM -> Missing in SHP
    if (i === 4) {
      continue;
    }

    let areaAcres = data.extent;
    if (i === 2) {
      // Area mismatch (+0.15 Acres)
      areaAcres = Number((data.extent + 0.15).toFixed(4));
    } else if (i === 6) {
      // Area mismatch (-0.08 Acres)
      areaAcres = Number(Math.max(0.01, data.extent - 0.08).toFixed(4));
    } else if (i === 9) {
      // Area mismatch (+0.42 Acres)
      areaAcres = Number((data.extent + 0.42).toFixed(4));
    }

    // Grid layout coordinates
    const col = idx % 5;
    const row = Math.floor(idx / 5);
    let cx = baseUtmX + col * gridSpacing;
    let cy = baseUtmY + row * gridSpacing;
    const radius = Math.sqrt(areaAcres * 4046.8564 / Math.PI);

    let polyPoints = createSyntheticPolygonPoints(cx, cy, radius, 6 + (idx % 4));

    // INJECT REALISTIC TOPOLOGY DEFECTS for auditing demonstration:
    // A. Inject Spatial Overlap: Shift parcel 102 to encroach into parcel 103
    if (lpmNo === '102' || (i === 1 && idx === 2)) {
      // Shift right into neighboring parcel
      cx += 35.0;
      polyPoints = createSyntheticPolygonPoints(cx, cy, radius * 1.25, 6);
    }

    // B. Inject Boundary Gap / Unclosed Sliver: Shift parcel 106 slightly away from 107
    if (lpmNo === '106' || (i === 5 && idx === 6)) {
      cx -= 1.8; // Creates 1.8m unclosed sliver void
      polyPoints = createSyntheticPolygonPoints(cx, cy, radius, 8);
    }

    // C. Inject Self-Intersecting / Bow-Tie Geometry: LPM 112
    if (lpmNo === '112' || (i === 10)) {
      // Cross vertices to create a figure-8
      polyPoints = [
        [cx - 20, cy - 20],
        [cx + 20, cy + 20],
        [cx + 20, cy - 20],
        [cx - 20, cy + 20],
        [cx - 20, cy - 20]
      ];
    }

    // D. Inject Unclosed Ring: LPM 115
    if (lpmNo === '115' || (i === 13)) {
      // Remove closing point or alter end point
      polyPoints = [
        [cx - 25, cy - 25],
        [cx + 25, cy - 25],
        [cx + 25, cy + 25],
        [cx - 25, cy + 25],
        [cx - 20, cy - 20] // Does not match start point [-25, -25]!
      ];
    }

    const bbox = computeBoundingBox(polyPoints);

    const rowAttrs: Record<string, any> = {
      LPM_NO: lpmNo,
      AREA_AC: areaAcres,
      AREA_SQM: Number((areaAcres * 4046.8564).toFixed(2)),
      SURVEY_NO: data.surveyNo,
      KHATA_NO: data.khataNo,
      PATTADAR: data.pattadarName,
      VILLAGE_CODE: '490040',
      SURVEY_YEAR: '2024'
    };

    shpRecords.push({
      id: `shp-${idx}`,
      recordIndex: idx,
      lpmNo,
      areaAcres,
      rawArea: areaAcres,
      rawAreaUnit: 'Acres',
      surveyNo: data.surveyNo,
      khataNo: data.khataNo,
      pattadarName: data.pattadarName,
      attributes: rowAttrs,
      geometry: {
        type: 'Polygon',
        numParts: 1,
        numPoints: polyPoints.length,
        bbox,
        calcAreaAcres: areaAcres,
        points: polyPoints,
        parts: [0]
      }
    });
    idx++;

    // Introduce 1 duplicate LPM in SHP
    if (i === 5) {
      const dupPoints = createSyntheticPolygonPoints(cx + 40, cy + 20, radius * 0.6, 5);
      shpRecords.push({
        id: `shp-${idx}`,
        recordIndex: idx,
        lpmNo,
        areaAcres: Number((data.extent * 0.4).toFixed(4)),
        rawArea: Number((data.extent * 0.4).toFixed(4)),
        rawAreaUnit: 'Acres',
        surveyNo: data.surveyNo,
        khataNo: data.khataNo,
        pattadarName: data.pattadarName,
        attributes: { ...rowAttrs, REMARKS: 'Split polygon part B' },
        geometry: {
          type: 'Polygon',
          numParts: 1,
          numPoints: dupPoints.length,
          bbox: computeBoundingBox(dupPoints),
          calcAreaAcres: Number((data.extent * 0.4).toFixed(4)),
          points: dupPoints,
          parts: [0]
        }
      });
      idx++;
    }
  }

  // Add 2 extra LPMs in SHP not in DLR -> creates "Missing in DLR"
  const extraLpms = [
    { lpm: '991', area: 1.45, sy: '105/A', kh: '890', name: 'Gramakantam Poramboke' },
    { lpm: '992', area: 0.88, sy: '106/1', kh: '891', name: 'Rastha / Cart Track' },
  ];

  for (const extra of extraLpms) {
    const cx = baseUtmX + (idx % 5) * gridSpacing;
    const cy = baseUtmY + Math.floor(idx / 5) * gridSpacing;
    const r = Math.sqrt(extra.area * 4046.8564 / Math.PI);
    const polyPoints = createSyntheticPolygonPoints(cx, cy, r, 7);

    shpRecords.push({
      id: `shp-${idx}`,
      recordIndex: idx,
      lpmNo: extra.lpm,
      areaAcres: extra.area,
      rawArea: extra.area,
      rawAreaUnit: 'Acres',
      surveyNo: extra.sy,
      khataNo: extra.kh,
      pattadarName: extra.name,
      attributes: {
        LPM_NO: extra.lpm,
        AREA_AC: extra.area,
        AREA_SQM: Number((extra.area * 4046.8564).toFixed(2)),
        SURVEY_NO: extra.sy,
        KHATA_NO: extra.kh,
        PATTADAR: extra.name,
        VILLAGE_CODE: '490040',
        SURVEY_YEAR: '2024'
      },
      geometry: {
        type: 'Polygon',
        numParts: 1,
        numPoints: polyPoints.length,
        bbox: computeBoundingBox(polyPoints),
        calcAreaAcres: extra.area,
        points: polyPoints,
        parts: [0]
      }
    });
    idx++;
  }

  const status: ShpFileSetStatus = {
    shp: true,
    dbf: true,
    shx: true,
    prj: true,
    cpg: true,
    qmd: true,
    fileNames: {
      shp: 'VILLAGE_PARCELS_LPM.shp',
      dbf: 'VILLAGE_PARCELS_LPM.dbf',
      shx: 'VILLAGE_PARCELS_LPM.shx',
      prj: 'VILLAGE_PARCELS_LPM.prj',
      cpg: 'VILLAGE_PARCELS_LPM.cpg',
      qmd: 'VILLAGE_PARCELS_LPM.qmd'
    },
    crsInfo: 'WGS 84 / UTM zone 44N (EPSG:32644)',
    encoding: 'UTF-8'
  };

  return { records: shpRecords, status };
}

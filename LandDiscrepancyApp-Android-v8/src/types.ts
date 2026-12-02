export interface LandRecord {
  // Common fields
  id: string;
  sourceFile?: string;
  isDlr: boolean;
  source?: string;
  rowCheck?: string;
  rsrExtent?: number;
  sNo?: number | string;
  chaltaNo?: string;

  // DLR_Report specific fields
  villageName?: string;
  khataNo?: string;
  pattadarName?: string;
  pattadarFatherName?: string;
  totalKhataExtent?: number;
  totalEnjoyerKhataExtent?: number;
  occupantPattadarName?: string;
  occupantPattadarFatherName?: string;
  enjoyerExtent?: number;
  surveyNo?: string;
  baseSurveyNo?: string;
  subdivisionNo?: string;
  subdivNo?: string;
  extent: number;
  pattadarExtent?: number;
  lpmNo?: string;
  lpmNoExtent?: number;
  landNature?: string;
  landNatureSub?: string;
  landClassification?: string;
  landClassificationSub?: string;
  landUse?: string;
  anubhavaNature?: string;
  relationName?: string;
  aadhaar?: string;
  mobile?: string;
  titleConfirmation?: string;
  jointCultivator?: string;
  status?: string;
  remarks?: string;
  isGovernmentLand?: boolean;

  // Adangal (PahaniResult) specific fields
  khatano?: string;
  occupantName?: string;
  occupantFatherName?: string;
  pattadar_name?: string;
  pattadar_father_name?: string;
  total_extent?: number;
  total_occupant_extent?: number;
  occupant_extent?: number;
  khata_total_extent?: number;
  khata_occupant_total_extent?: number;
  occupantKhataTotalExtent?: number;
  districtName?: string;
  mandalName?: string;
  districtCode?: string;
  mandalCode?: string;
  villageCode?: string;
  khataNumber?: string;
  surveynumber?: string;
  surveyNumber?: string;
  natureOfLand?: string;
  classificationOfLand?: string;
  khataExtent?: number;
  landType?: string;
  pattadarFather?: string;
  occupantFather?: string;
  enjoymentNature?: string;

  // Derived / Normalized fields
  surveyNoSortKey?: number;
  subdivisionSortKey?: number;
  isMatched?: boolean;
  mismatchDetails?: string[];
  landNatureBroad?: string;
  landClassificationBroad?: string;
}

export interface ReconciledRecord {
  surveyNo: string;
  khataNo: string;
  category: string;
  adangalSum: number;
  dlrSum: number;
  difference: number;
  status: 'OK' | 'Mismatch' | 'Khata Mismatch' | 'Orphan Adangal' | 'Orphan DLR';
  lpmNo?: string;
  subdivNo?: string;
  adangalCategory?: string;
  dlrCategory?: string;
  dlrLandNatureBroad?: string;
  dlrLandNatureSub?: string;
  adangalClassify?: string;
  dlrClassify?: string;
  remarks: string;
}

export interface DiscrepancySummary {
  totalLPMCount: number;
  totalAcreageDLR: number;
  totalAcreageAdangal: number;
  totalMismatches: number;
  categoryMismatches: number;
  extentMismatches: number;
  khataMismatches: number;
  orphanAdangalCount: number;
  orphanDLRCount: number;
  jointCultivationsCount: number;
}

export type ShpTopologyIssueType = 
  | 'OVERLAP' 
  | 'GAP_OR_SLIVER' 
  | 'SELF_INTERSECTING' 
  | 'UNCLOSED_RING' 
  | 'DEGENERATE_RING' 
  | 'DUPLICATE_VERTICES' 
  | 'SLIVER_POLYGON'
  | 'DUPLICATE_RING'
  | 'CORRUPT_GEOMETRY';

/** Audit-friendly severity ladder used in the Topology sheet. */
export type TopologySeverityLevel = 'CRITICAL' | 'MAJOR' | 'MINOR' | 'IGNORED';

export interface ShpTopologyIssue {
  id: string;
  type: ShpTopologyIssueType;
  /** Legacy 3-level severity kept for existing UI colouring (CRITICAL / WARNING=Major / INFO=Minor). */
  severity: 'CRITICAL' | 'WARNING' | 'INFO';
  /** Audit severity: Critical / Major / Minor / Ignored (below tolerance). */
  level?: TopologySeverityLevel;
  /** Human-readable error type used for the summary table (e.g. "Overlap", "Boundary Gap", "Sliver Void"). */
  errorType?: string;
  title: string;
  primaryLpm: string;
  secondaryLpm?: string;
  affectedLpms: string[];
  areaAcres?: number;
  areaSqM?: number;
  description: string;
  recommendation: string;
  bbox?: [number, number, number, number];
}

export interface TopologySummaryRow {
  errorType: string;
  count: number;
  totalAreaSqM: number;
  totalAreaAcres: number;
  severity: 'Critical' | 'Major' | 'Minor' | 'Ignored (Below Tolerance)' | 'None';
}

export interface TopologyOptions {
  /** Areas smaller than this (sq.m) are ignored as precision noise. Default 0.5 */
  areaToleranceSqM: number;
  /** Boundary snapping / buffer tolerance in metres; shapes thinner than this are precision noise. Default 0.25 */
  bufferToleranceM: number;
  /** Enclosed voids wider than this (metres) are treated as roads / open land, not gaps. Default 3 */
  maxGapWidthM: number;
}

export interface ShpTopologyAuditResult {
  /** Number of actionable (non-ignored) issues */
  totalIssues: number;
  overlapCount: number;
  gapCount: number;
  invalidGeomCount: number;
  /** Actionable issues (Critical / Major / Minor) */
  issues: ShpTopologyIssue[];
  /** Findings below tolerance, counted but not reported as errors */
  ignored: ShpTopologyIssue[];
  /** Error Type | Count | Total Area | Severity */
  summaryRows: TopologySummaryRow[];
  options?: TopologyOptions;
}

export interface ShpFileSetStatus {
  shp: boolean;
  dbf: boolean;
  shx: boolean;
  prj: boolean;
  cpg: boolean;
  qmd: boolean;
  crsInfo?: string;
  encoding?: string;
  fileNames: {
    shp?: string;
    dbf?: string;
    shx?: string;
    prj?: string;
    cpg?: string;
    qmd?: string;
  };
}

export interface ShpRecord {
  id: string;
  recordIndex: number;
  lpmNo: string;
  areaAcres: number;
  exactAreaAcres?: number;
  rawArea?: number;
  rawAreaUnit?: string;
  surveyNo?: string;
  khataNo?: string;
  pattadarName?: string;
  attributes: Record<string, any>;
  geometry?: {
    type: string;
    numParts: number;
    numPoints: number;
    bbox?: [number, number, number, number]; // [minX, minY, maxX, maxY]
    calcAreaAcres?: number;
    points?: [number, number][];
    parts?: number[];
  };
  topologyIssues?: ShpTopologyIssue[];
}

export interface ShpDlrComparisonItem {
  lpmNo: string;
  status: 'MATCH' | 'AREA_MISMATCH' | 'MISSING_IN_DLR' | 'MISSING_IN_SHP' | 'DUPLICATE_IN_SHP' | 'MULTI_ENTRY_DLR';
  shpArea: number; // in Acres
  dlrExtent: number; // in Acres
  variance: number; // shpArea - dlrExtent
  absVariance: number;
  variancePercent: number; // percentage discrepancy
  // DLR Info
  dlrCount: number; // number of DLR rows for this LPM
  dlrKhataNo: string;
  dlrPattadarName: string;
  dlrSurveyNo: string;
  dlrLandNature: string;
  dlrClassification: string;
  dlrRecords: LandRecord[];
  // SHP Info
  shpCount: number; // number of SHP features with this LPM
  shpSurveyNo?: string;
  shpAttributes?: Record<string, any>;
  shpGeometryInfo?: {
    type: string;
    numPoints: number;
    calcAreaAcres?: number;
    bbox?: [number, number, number, number];
    points?: [number, number][];
  };
  topologyIssues?: ShpTopologyIssue[];
  remarks: string;
}

export interface ShpDissolveExtentResult {
  sumOfIndividualExtentsAcres: number; // Sum of all individual parcel areas in the SHP layer
  sumOfIndividualExtentsSqMeters: number;
  sumOfIndividualExtentsHectares: number;
  dissolvedAreaAcres: number; // Single continuous mass area after merging touching & overlapping shapes
  dissolvedAreaSqMeters: number;
  dissolvedAreaHectares: number;
  dissolvedPerimeterMeters: number;
  grossPerimeterMeters: number;
  sharedBordersErasedCount: number; // Total internal intersecting/touching lines erased between adjacent shapes
  sharedBordersLengthMeters: number; // Linear meters of internal borders removed
  overlapVarianceAcres: number; // Sum of individual extents - Dissolved area
  overlapVariancePercent: number;
  isFullyContinuous: boolean;
  continuousPartsCount: number;
  dissolvedRings?: [number, number][][]; // Boundary points of dissolved continuous polygons
}

export interface ShpAuditSummary {
  totalShpFeatures: number;
  totalUniqueShpLpms: number;
  // Area Metrics: Gross LPM Sum vs Dissolved Footprint
  totalGrossLpmAreaAcres: number; // Sum of all individual LPMs' area (Sum of Individual Extent)
  totalDissolvedShpAreaAcres: number; // Dissolved area of the SHP layer (Dissolve Extent)
  overlapVarianceAcres: number; // Gross LPM Sum - Dissolved Area
  overlapVariancePercent: number;
  totalShpAreaAcres: number; // Standard SHP area
  dissolveResult?: ShpDissolveExtentResult; // Detailed Dissolve analysis
  totalDlrLpms: number;
  totalDlrAreaAcres: number;
  exactMatchesCount: number;
  areaMismatchesCount: number;
  totalMismatchesAreaDelta: number;
  missingInDlrCount: number; // In SHP but not in DLR
  missingInDlrTotalArea: number;
  missingInShpCount: number; // In DLR but not in SHP
  missingInShpTotalArea: number;
  duplicateInShpCount: number;
  multiEntryDlrCount: number;
  // Topology summary
  totalTopologyIssues: number;
  overlapsCount: number;
  gapsCount: number;
  invalidGeometryCount: number;
}

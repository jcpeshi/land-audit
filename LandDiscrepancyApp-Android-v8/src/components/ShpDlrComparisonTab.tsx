import React, { useState, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Layers,
  FileCheck,
  AlertTriangle,
  CheckCircle2,
  FileText,
  FileCode,
  Globe,
  Upload,
  Download,
  Search,
  Filter,
  Eye,
  AlertCircle,
  HelpCircle,
  Sparkles,
  Info,
  Copy,
  Check,
  Compass,
  Maximize2,
  ArrowUpDown,
  RefreshCw,
  FolderArchive,
  FileSpreadsheet,
  ShieldAlert,
  UnfoldHorizontal,
  Scissors,
  Split,
  MapPin,
  Calculator,
  SquareDashedBottomCode,
  Combine,
  Scale
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { 
  LandRecord, 
  ShpRecord, 
  ShpFileSetStatus, 
  ShpDlrComparisonItem, 
  ShpAuditSummary,
  ShpTopologyIssue,
  ShpTopologyAuditResult
} from '../types';
import { compareShpWithDlr, parseShapefileLayerFiles, generateDemoShpLayer } from '../utils/shapefileParser';
import { isDeletedByOfficerRemark } from '../utils/reconciler';
import ShpSatelliteMap from './ShpSatelliteMap';

interface Props {
  dlrRecords: LandRecord[];
  shpRecords: ShpRecord[];
  shpStatus: ShpFileSetStatus;
  onUploadShpFiles: (files: File[]) => Promise<void>;
  onLoadDemoShp: () => void;
}

export default function ShpDlrComparisonTab({
  dlrRecords,
  shpRecords,
  shpStatus,
  onUploadShpFiles,
  onLoadDemoShp
}: Props) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFilter, setSelectedFilter] = useState<string>('ALL');
  const [selectedItem, setSelectedItem] = useState<ShpDlrComparisonItem | null>(null);
  const [selectedTopologyIssue, setSelectedTopologyIssue] = useState<ShpTopologyIssue | null>(null);
  const [showTopologyPanel, setShowTopologyPanel] = useState(true);
  // User-configurable topology tolerances (applied before any finding is reported)
  // The input boxes update instantly; the heavy topology audit only re-runs once typing has paused (700 ms)
  const [areaTolSqM, setAreaTolSqM] = useState<number>(0.5);
  const [bufferTolM, setBufferTolM] = useState<number>(0.25);
  const [maxGapWidthM, setMaxGapWidthM] = useState<number>(3);
  const [appliedTol, setAppliedTol] = useState({ area: 0.5, buffer: 0.25, gap: 3 });
  useEffect(() => {
    const t = setTimeout(() => setAppliedTol({ area: areaTolSqM, buffer: bufferTolM, gap: maxGapWidthM }), 700);
    return () => clearTimeout(t);
  }, [areaTolSqM, bufferTolM, maxGapWidthM]);
  const tolPending = appliedTol.area !== areaTolSqM || appliedTol.buffer !== bufferTolM || appliedTol.gap !== maxGapWidthM;
  const [showAreaMathBreakdown, setShowAreaMathBreakdown] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [copiedLpm, setCopiedLpm] = useState<string | null>(null);
  const [sortField, setSortField] = useState<'lpm' | 'shpArea' | 'dlrExtent' | 'variance'>('lpm');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  // Exclude records with remarks (Deleted by JC & Deleted by MRO & Deleted by RDO)
  const activeDlrRecords = useMemo(() => {
    return dlrRecords.filter(r => !isDeletedByOfficerRemark(r));
  }, [dlrRecords]);

  const excludedDlrCount = useMemo(() => {
    return dlrRecords.filter(r => isDeletedByOfficerRemark(r)).length;
  }, [dlrRecords]);

  // Compute comparison, comprehensive GIS topology validation, gross LPM sum, and dissolved area
  // compareShpWithDlr excludes DELETED BY MRO, DELETED BY RDO, and DELETED BY JC records under remarks column
  const { items, summary, topologyResult } = useMemo(() => {
    return compareShpWithDlr(shpRecords, dlrRecords, {
      topology: { areaToleranceSqM: appliedTol.area, bufferToleranceM: appliedTol.buffer, maxGapWidthM: appliedTol.gap }
    });
  }, [shpRecords, dlrRecords, appliedTol]);

  // Filter and sort items
  const filteredItems = useMemo(() => {
    let list = items.filter(item => {
      // Search filter
      const q = searchQuery.toLowerCase().trim();
      const matchSearch =
        !q ||
        item.lpmNo.toLowerCase().includes(q) ||
        item.dlrPattadarName.toLowerCase().includes(q) ||
        item.dlrSurveyNo.toLowerCase().includes(q) ||
        item.dlrKhataNo.toLowerCase().includes(q) ||
        item.remarks.toLowerCase().includes(q) ||
        (item.topologyIssues && item.topologyIssues.some(i => i.title.toLowerCase().includes(q) || i.description.toLowerCase().includes(q)));

      if (!matchSearch) return false;

      // Status chip filter
      if (selectedFilter === 'ALL') return true;
      if (selectedFilter === 'MISMATCH') return item.status === 'AREA_MISMATCH';
      if (selectedFilter === 'MISSING_DLR') return item.status === 'MISSING_IN_DLR';
      if (selectedFilter === 'MISSING_SHP') return item.status === 'MISSING_IN_SHP';
      if (selectedFilter === 'DUPLICATE') return item.status === 'DUPLICATE_IN_SHP';
      if (selectedFilter === 'MULTI_DLR') return item.status === 'MULTI_ENTRY_DLR';
      if (selectedFilter === 'TOPOLOGY_ALL') return item.topologyIssues && item.topologyIssues.length > 0;
      if (selectedFilter === 'OVERLAP') return item.topologyIssues && item.topologyIssues.some(i => i.type === 'OVERLAP');
      if (selectedFilter === 'GAP') return item.topologyIssues && item.topologyIssues.some(i => i.type === 'GAP_OR_SLIVER');
      if (selectedFilter === 'INVALID_GEOM') return item.topologyIssues && item.topologyIssues.some(i => ['SELF_INTERSECTING', 'UNCLOSED_RING', 'DEGENERATE_RING', 'DUPLICATE_VERTICES', 'SLIVER_POLYGON', 'DUPLICATE_RING', 'CORRUPT_GEOMETRY'].includes(i.type));
      if (selectedFilter === 'MATCH') return item.status === 'MATCH';
      return true;
    });

    // Sorting
    list.sort((a, b) => {
      let valA: number = 0;
      let valB: number = 0;
      if (sortField === 'lpm') {
        const numA = parseFloat(a.lpmNo);
        const numB = parseFloat(b.lpmNo);
        if (!isNaN(numA) && !isNaN(numB)) {
          return sortOrder === 'asc' ? numA - numB : numB - numA;
        }
        return sortOrder === 'asc'
          ? a.lpmNo.localeCompare(b.lpmNo, undefined, { numeric: true })
          : b.lpmNo.localeCompare(a.lpmNo, undefined, { numeric: true });
      } else if (sortField === 'shpArea') {
        valA = a.shpArea;
        valB = b.shpArea;
      } else if (sortField === 'dlrExtent') {
        valA = a.dlrExtent;
        valB = b.dlrExtent;
      } else if (sortField === 'variance') {
        valA = a.absVariance;
        valB = b.absVariance;
      }
      return sortOrder === 'asc' ? valA - valB : valB - valA;
    });

    return list;
  }, [items, searchQuery, selectedFilter, sortField, sortOrder]);

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      await onUploadShpFiles(Array.from(files));
    } catch (err) {
      console.error(err);
      alert("Error parsing shapefile layer. Please ensure .dbf/.shp or .zip/.rar archive is valid.");
    } finally {
      setUploading(false);
    }
  };

  const handleCopyLpm = (lpm: string) => {
    navigator.clipboard.writeText(lpm);
    setCopiedLpm(lpm);
    setTimeout(() => setCopiedLpm(null), 1500);
  };

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();

    // Sheet 1: Executive Area Reconciliation Summary
    const rowsSummary = [
      { 'Metric Description': "Sum of All Individual LPM's Area (Gross Extent)", 'Acres': summary.totalGrossLpmAreaAcres, 'Sq. Meters (Approx)': Number((summary.totalGrossLpmAreaAcres * 4046.86).toFixed(1)), 'Hectares': Number((summary.totalGrossLpmAreaAcres * 0.404686).toFixed(3)), 'Remarks': 'Arithmetic summation computed directly from attribute table values' },
      { 'Metric Description': 'Dissolved Area of SHP Layer (Single Merged Boundary Extent)', 'Acres': summary.totalDissolvedShpAreaAcres, 'Sq. Meters (Approx)': Number((summary.totalDissolvedShpAreaAcres * 4046.86).toFixed(1)), 'Hectares': Number((summary.totalDissolvedShpAreaAcres * 0.404686).toFixed(3)), 'Remarks': 'Total outer geographic limit (extent) of all LPMs merged into a single boundary (GIS Dissolve)' },
      { 'Metric Description': 'Overlap Redundancy Variance (Gross Sum - Dissolved)', 'Acres': summary.overlapVarianceAcres, 'Sq. Meters (Approx)': Number((summary.overlapVarianceAcres * 4046.86).toFixed(1)), 'Hectares': Number((summary.overlapVarianceAcres * 0.404686).toFixed(3)), 'Remarks': `${summary.overlapVariancePercent}% area inflation from ${summary.overlapsCount} overlapping boundaries` },
      { 'Metric Description': 'Total DLR Registered Extent (Revenue Ledger)', 'Acres': summary.totalDlrAreaAcres, 'Sq. Meters (Approx)': Number((summary.totalDlrAreaAcres * 4046.86).toFixed(1)), 'Hectares': Number((summary.totalDlrAreaAcres * 0.404686).toFixed(3)), 'Remarks': 'Total area recorded in DLR revenue register (duplicate LPMs excluded — each LPM counted once)' },
      { 'Metric Description': 'Dissolved SHP vs DLR Net Variance', 'Acres': Number((summary.totalDissolvedShpAreaAcres - summary.totalDlrAreaAcres).toFixed(3)), 'Sq. Meters (Approx)': Number(((summary.totalDissolvedShpAreaAcres - summary.totalDlrAreaAcres) * 4046.86).toFixed(1)), 'Hectares': Number(((summary.totalDissolvedShpAreaAcres - summary.totalDlrAreaAcres) * 0.404686).toFixed(3)), 'Remarks': 'True spatial footprint vs revenue ledger extent variance' }
    ];
    const wsSummary = XLSX.utils.json_to_sheet(rowsSummary);
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Executive_Area_Summary');

    // Sheet 2: Comprehensive Comparison
    const rows1 = items.map((it, idx) => ({
      'S.No': idx + 1,
      'LPM No': it.lpmNo,
      'Audit Status': it.status,
      'Topology Defect Count': it.topologyIssues ? it.topologyIssues.length : 0,
      'Topology Issues': it.topologyIssues ? it.topologyIssues.map(i => i.type).join('; ') : 'None',
      'SHP Layer Area (Ac)': Number(it.shpArea.toFixed(3)),
      'DLR Report Extent (Ac)': Number(it.dlrExtent.toFixed(3)),
      'Variance (Ac)': Number(it.variance.toFixed(3)),
      'Abs Variance (Ac)': Number(it.absVariance.toFixed(3)),
      'Variance (%)': it.variancePercent,
      'DLR Pattadar Name': it.dlrPattadarName,
      'DLR Survey No': it.dlrSurveyNo,
      'DLR Khata No': it.dlrKhataNo,
      'DLR Land Nature': it.dlrLandNature,
      'DLR Classification': it.dlrClassification,
      'Remarks': it.remarks
    }));
    const ws1 = XLSX.utils.json_to_sheet(rows1);
    XLSX.utils.book_append_sheet(wb, ws1, 'SHP_vs_DLR_Full_Audit');

    // Sheet 3: Topology & Geometry Defects
    // Topology summary (Error Type | Count | Total Area | Severity)
    const rowsTopoSummary = topologyResult.summaryRows.map(r => ({
      'Error Type': r.errorType,
      'Count': r.count,
      'Total Area (Sq.m)': r.totalAreaSqM,
      'Total Area (Ac)': r.totalAreaAcres,
      'Severity': r.severity
    }));
    rowsTopoSummary.push({ 'Error Type': '', 'Count': '' as any, 'Total Area (Sq.m)': '' as any, 'Total Area (Ac)': '' as any, 'Severity': '' });
    rowsTopoSummary.push({ 'Error Type': `Tolerances used: area < ${areaTolSqM} sq.m, buffer ${bufferTolM} m, max gap width ${maxGapWidthM} m`, 'Count': '' as any, 'Total Area (Sq.m)': '' as any, 'Total Area (Ac)': '' as any, 'Severity': '' });
    const wsTopSum = XLSX.utils.json_to_sheet(rowsTopoSummary);
    XLSX.utils.book_append_sheet(wb, wsTopSum, 'Topology_Summary');

    const rowsTopology = topologyResult.issues.map((iss, idx) => ({
      'Issue ID': idx + 1,
      'Defect Category': iss.errorType || iss.type,
      'Severity': iss.level ? iss.level.charAt(0) + iss.level.slice(1).toLowerCase() : iss.severity,
      'Area (Sq.m)': iss.areaSqM !== undefined ? Number(iss.areaSqM.toFixed(2)) : 'N/A',
      'Issue Title': iss.title,
      'Primary LPM': iss.primaryLpm,
      'Secondary / Overlapping LPM': iss.secondaryLpm || 'N/A',
      'Affected LPMs': iss.affectedLpms.join(', '),
      'Est. Area / Extent (Ac)': iss.areaAcres !== undefined ? Number(iss.areaAcres.toFixed(3)) : 'N/A',
      'Description': iss.description,
      'Recommended Action': iss.recommendation
    }));
    const wsTop = XLSX.utils.json_to_sheet(rowsTopology);
    XLSX.utils.book_append_sheet(wb, wsTop, 'GIS_Topology_Defects');

    const rowsIgnored = topologyResult.ignored.map((iss, idx) => ({
      '#': idx + 1,
      'Error Type': iss.errorType || iss.type,
      'Severity': 'Ignored (Below Tolerance)',
      'LPMs': iss.affectedLpms.join(', '),
      'Area (Sq.m)': iss.areaSqM !== undefined ? Number(iss.areaSqM.toFixed(3)) : 'N/A',
      'Reason': iss.description
    }));
    if (rowsIgnored.length > 0) {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rowsIgnored), 'Topology_Ignored');
    }

    // Sheet 4: Area Mismatches Only
    const rowsMismatches = items.filter(it => it.status === 'AREA_MISMATCH').map((it, idx) => ({
      'S.No': idx + 1,
      'LPM No': it.lpmNo,
      'SHP Layer Area (Ac)': Number(it.shpArea.toFixed(3)),
      'DLR Report Extent (Ac)': Number(it.dlrExtent.toFixed(3)),
      'Variance (Ac)': Number(it.variance.toFixed(3)),
      'Variance (%)': it.variancePercent,
      'DLR Pattadar Name': it.dlrPattadarName,
      'DLR Survey No': it.dlrSurveyNo,
      'DLR Khata No': it.dlrKhataNo,
      'Audit Discrepancy': it.remarks
    }));
    const ws2 = XLSX.utils.json_to_sheet(rowsMismatches);
    XLSX.utils.book_append_sheet(wb, ws2, 'Area_Mismatches');

    // Sheet 5: Missing in DLR
    const rowsMissingDlr = items.filter(it => it.status === 'MISSING_IN_DLR').map((it, idx) => ({
      'S.No': idx + 1,
      'LPM No': it.lpmNo,
      'SHP Area (Ac)': Number(it.shpArea.toFixed(3)),
      'Remarks': it.remarks
    }));
    const ws3 = XLSX.utils.json_to_sheet(rowsMissingDlr);
    XLSX.utils.book_append_sheet(wb, ws3, 'Missing_in_DLR');

    // Sheet 6: Missing in SHP
    const rowsMissingShp = items.filter(it => it.status === 'MISSING_IN_SHP').map((it, idx) => ({
      'S.No': idx + 1,
      'LPM No': it.lpmNo,
      'DLR Extent (Ac)': Number(it.dlrExtent.toFixed(3)),
      'DLR Pattadar Name': it.dlrPattadarName,
      'DLR Survey No': it.dlrSurveyNo,
      'DLR Khata No': it.dlrKhataNo,
      'Remarks': it.remarks
    }));
    const ws4 = XLSX.utils.json_to_sheet(rowsMissingShp);
    XLSX.utils.book_append_sheet(wb, ws4, 'Missing_in_SHP');

    XLSX.writeFile(wb, `SHP_Dissolved_Topology_and_DLR_Audit_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const handleExportCsv = () => {
    const rows = items.map((it, idx) => ({
      'S.No': idx + 1,
      'LPM No': it.lpmNo,
      'Audit Status': it.status,
      'Topology Issues': it.topologyIssues ? it.topologyIssues.map(i => i.type).join('; ') : 'None',
      'SHP Layer Area (Ac)': it.shpArea.toFixed(3),
      'DLR Report Extent (Ac)': it.dlrExtent.toFixed(3),
      'Variance (Ac)': it.variance.toFixed(3),
      'Variance (%)': it.variancePercent,
      'DLR Pattadar Name': it.dlrPattadarName,
      'DLR Survey No': it.dlrSurveyNo,
      'DLR Khata No': it.dlrKhataNo,
      'Remarks': it.remarks
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const csv = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SHP_vs_DLR_Discrepancies_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const hasShpData = shpRecords.length > 0;

  // Helper to render polygon SVG wireframe for modal
  const renderPolygonSvg = (points?: [number, number][], bbox?: [number, number, number, number]) => {
    if (!points || points.length < 3) {
      return (
        <div className="h-40 bg-slate-100 rounded-xl flex items-center justify-center text-slate-400 text-xs italic">
          No coordinate points available for preview
        </div>
      );
    }

    const pad = 12;
    const svgWidth = 320;
    const svgHeight = 180;

    let minX = points[0][0], maxX = points[0][0];
    let minY = points[0][1], maxY = points[0][1];
    for (const p of points) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minY) minY = p[1];
      if (p[1] > maxY) maxY = p[1];
    }

    const spanX = Math.max(0.0001, maxX - minX);
    const spanY = Math.max(0.0001, maxY - minY);

    const mappedPoints = points.map(([x, y]) => {
      const sx = pad + ((x - minX) / spanX) * (svgWidth - pad * 2);
      // Flip Y for SVG coords
      const sy = svgHeight - (pad + ((y - minY) / spanY) * (svgHeight - pad * 2));
      return `${sx.toFixed(1)},${sy.toFixed(1)}`;
    }).join(' ');

    return (
      <div className="relative bg-slate-900 rounded-2xl p-3 overflow-hidden border border-slate-800 shadow-inner">
        <div className="absolute top-2 left-3 flex items-center gap-1.5 text-[10px] font-mono text-emerald-400">
          <Globe className="w-3 h-3" />
          <span>Vector Geometry Wireframe</span>
        </div>
        <div className="absolute top-2 right-3 text-[10px] font-mono text-slate-400">
          {points.length} vertices
        </div>
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="w-full h-44 mt-3"
        >
          {/* Background grid lines */}
          <defs>
            <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse">
              <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#1e293b" strokeWidth="0.5" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#grid)" />

          {/* Polygon fill & stroke */}
          <polygon
            points={mappedPoints}
            fill="rgba(16, 185, 129, 0.18)"
            stroke="#10b981"
            strokeWidth="2"
            strokeLinejoin="round"
          />

          {/* Vertices dots */}
          {points.map(([x, y], i) => {
            const sx = pad + ((x - minX) / spanX) * (svgWidth - pad * 2);
            const sy = svgHeight - (pad + ((y - minY) / spanY) * (svgHeight - pad * 2));
            const isFirst = i === 0;
            const isLast = i === points.length - 1;
            return (
              <circle
                key={i}
                cx={sx}
                cy={sy}
                r={isFirst ? 3.5 : 2}
                fill={isFirst ? "#38bdf8" : isLast ? "#f43f5e" : "#10b981"}
                stroke="#0f172a"
                strokeWidth="1"
              />
            );
          })}
        </svg>
        <div className="mt-1 flex items-center justify-between text-[10px] font-mono text-slate-400 px-1">
          <span>Min: ({minX.toFixed(1)}, {minY.toFixed(1)})</span>
          <span>Max: ({maxX.toFixed(1)}, {maxY.toFixed(1)})</span>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Top Header Card */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-3xl p-6 text-white shadow-xl border border-slate-800">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex items-start space-x-4">
            <div className="p-3.5 bg-emerald-500/20 text-emerald-400 rounded-2xl border border-emerald-500/30 shrink-0">
              <Layers className="w-7 h-7" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-black tracking-tight text-white">
                  SHP Layer vs DLR_Report & Spatial Topology Audit
                </h2>
                <span className="text-[10px] bg-emerald-500/20 text-emerald-300 font-black px-2.5 py-0.5 rounded-full border border-emerald-500/30 uppercase tracking-wide">
                  GIS Vector & Dissolved Extent Engine
                </span>
              </div>
              <p className="text-xs text-slate-300 max-w-3xl leading-relaxed">
                Cross-correlates GIS Shapefile LPM parcel polygons (CPG, DBF, PRJ, QMD, SHP, SHX) against DLR_Report. Computes the sum of all individual LPMs' area, the dissolved layer area, spatial boundary overlaps, unclosed gaps, and area variances.
              </p>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="relative">
              <input
                type="file"
                multiple
                accept=".shp,.dbf,.shx,.prj,.cpg,.qmd,.zip,.rar"
                onChange={handleFileInputChange}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
              />
              <button
                disabled={uploading}
                className="inline-flex items-center space-x-1.5 px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-xl text-xs font-black transition shadow-md cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{hasShpData ? 'Upload / Replace SHP Layer' : 'Upload SHP Layer'}</span>
              </button>
            </div>

            {!hasShpData && (
              <button
                onClick={onLoadDemoShp}
                className="inline-flex items-center space-x-1.5 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition shadow-md cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                <span>Load Sample SHP Layer</span>
              </button>
            )}

            {hasShpData && (
              <>
                <button
                  onClick={handleExportExcel}
                  className="inline-flex items-center space-x-1.5 px-3.5 py-2.5 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-bold transition border border-slate-700 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Export Excel</span>
                </button>
                <button
                  onClick={handleExportCsv}
                  className="inline-flex items-center space-x-1.5 px-3 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl text-xs font-semibold transition border border-slate-700 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>CSV</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* 6 Associated File Extensions Status Bar */}
        <div className="mt-6 pt-5 border-t border-slate-800/80">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs mb-3">
            <div className="flex items-center gap-2 font-bold text-slate-300">
              <FolderArchive className="w-4 h-4 text-emerald-400" />
              <span>Associated Shapefile Component Files:</span>
              <span className="text-[11px] font-normal text-slate-400">
                (Upload all 6 files or a .ZIP archive)
              </span>
            </div>
            {shpStatus.crsInfo && (
              <div className="flex items-center gap-1.5 text-[11px] text-emerald-300 font-mono bg-emerald-500/10 px-2.5 py-1 rounded-lg border border-emerald-500/20">
                <Compass className="w-3.5 h-3.5" />
                <span>CRS: {shpStatus.crsInfo}</span>
                {shpStatus.encoding && <span className="text-slate-400">({shpStatus.encoding})</span>}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
            {[
              { ext: 'SHP', desc: 'Vector Geometry', key: 'shp' as const, required: true },
              { ext: 'DBF', desc: 'Attribute Table', key: 'dbf' as const, required: true },
              { ext: 'SHX', desc: 'Spatial Index', key: 'shx' as const, required: false },
              { ext: 'PRJ', desc: 'CRS Projection', key: 'prj' as const, required: false },
              { ext: 'CPG', desc: 'Code Page (UTF-8)', key: 'cpg' as const, required: false },
              { ext: 'QMD', desc: 'QGIS Metadata', key: 'qmd' as const, required: false }
            ].map(file => {
              const isLoaded = shpStatus[file.key];
              const fileName = shpStatus.fileNames[file.key];
              return (
                <div
                  key={file.ext}
                  className={`p-3 rounded-2xl border transition-all ${
                    isLoaded
                      ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
                      : 'bg-slate-950/40 border-slate-800/80 text-slate-400'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-mono text-xs font-black tracking-wider">
                      .{file.ext}
                    </span>
                    {isLoaded ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <span className="text-[10px] text-slate-600 font-semibold">
                        {file.required ? 'Pending' : 'Optional'}
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">
                    {file.desc}
                  </div>
                  {fileName && (
                    <div className="text-[9px] text-emerald-300/80 truncate font-mono mt-1" title={fileName}>
                      {fileName}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {!hasShpData ? (
        /* Empty State / Upload Callout */
        <div className="bg-white rounded-3xl border-2 border-dashed border-slate-200 p-12 text-center space-y-6 shadow-xs max-w-2xl mx-auto">
          <div className="w-16 h-16 bg-emerald-50 text-emerald-600 rounded-3xl flex items-center justify-center mx-auto shadow-sm">
            <Layers className="w-8 h-8" />
          </div>
          <div className="space-y-2">
            <h3 className="text-base font-black text-slate-900">
              No Shapefile Layer Loaded
            </h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              Upload the village GIS Parcel Shapefile layer with its associated files (<code className="text-emerald-700 bg-emerald-50 px-1 font-semibold rounded">.shp</code>, <code className="text-emerald-700 bg-emerald-50 px-1 font-semibold rounded">.dbf</code>, <code className="text-emerald-700 bg-emerald-50 px-1 font-semibold rounded">.shx</code>, <code className="text-emerald-700 bg-emerald-50 px-1 font-semibold rounded">.prj</code>, <code className="text-emerald-700 bg-emerald-50 px-1 font-semibold rounded">.cpg</code>, <code className="text-emerald-700 bg-emerald-50 px-1 font-semibold rounded">.qmd</code>) or select a <code className="text-emerald-700 bg-emerald-50 px-1 font-semibold rounded">.zip</code> / <code className="text-emerald-700 bg-emerald-50 px-1 font-semibold rounded">.rar</code> archive.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <div className="relative w-full sm:w-auto">
              <input
                type="file"
                multiple
                accept=".shp,.dbf,.shx,.prj,.cpg,.qmd,.zip,.rar"
                onChange={handleFileInputChange}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
              />
              <button className="w-full sm:w-auto inline-flex items-center justify-center space-x-2 px-6 py-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold shadow-sm transition cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>Select Shapefile Files / ZIP / RAR</span>
              </button>
            </div>

            <button
              onClick={onLoadDemoShp}
              className="w-full sm:w-auto inline-flex items-center justify-center space-x-2 px-6 py-3 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-xl text-xs font-black shadow-sm transition cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>Load Village Demo Layer</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* AREA RECONCILIATION DOSSIER: SUM OF ALL INDIVIDUAL LPMs AREA vs DISSOLVED AREA */}
          <div className="bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950 rounded-3xl p-6 text-white shadow-lg border border-slate-700/80 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-700/80 pb-4">
              <div className="flex items-center space-x-3">
                <div className="p-2.5 bg-emerald-500/20 text-emerald-400 rounded-2xl border border-emerald-500/30">
                  <Calculator className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-black text-white tracking-tight">
                      SHP Layer Area Audit: Individual LPMs Sum vs Dissolved Footprint
                    </h3>
                    <span className="text-[10px] bg-indigo-500/20 text-indigo-300 font-black px-2.5 py-0.5 rounded-full border border-indigo-500/30 uppercase tracking-wide">
                      Cartographic Audit
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Evaluates total arithmetic polygon extent against true non-overlapping dissolved geometric footprint (QGIS/ArcGIS Dissolve).
                  </p>
                </div>
              </div>

              <button
                onClick={() => setShowAreaMathBreakdown(prev => !prev)}
                className="self-start sm:self-auto px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold rounded-xl border border-slate-600 transition cursor-pointer"
              >
                {showAreaMathBreakdown ? 'Hide Area Units' : 'Show Area Units (m² / Ha / Cents)'}
              </button>
            </div>

            {/* 4 Core Extent Metrics Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Metric 1: Sum of all individual LPM's area */}
              <div className="bg-slate-950/60 rounded-2xl p-4 border border-slate-700/80 space-y-2 hover:border-emerald-500/50 transition">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                    <SquareDashedBottomCode className="w-3.5 h-3.5 text-emerald-400" />
                    Sum of Individual LPMs Area
                  </span>
                  <span className="text-[10px] bg-emerald-500/20 text-emerald-300 font-mono font-bold px-2 py-0.5 rounded">
                    Gross Area
                  </span>
                </div>
                <div className="flex items-baseline space-x-1.5">
                  <span className="text-2xl font-black text-emerald-400 tracking-tight font-mono">
                    {summary.totalGrossLpmAreaAcres.toFixed(3)}
                  </span>
                  <span className="text-xs text-slate-300 font-bold">Acres</span>
                </div>
                <p className="text-[11px] text-slate-400 leading-snug">
                  Computed directly from attribute table values across all <strong>{summary.totalShpFeatures}</strong> individual LPM parcel polygons.
                </p>
                {showAreaMathBreakdown && (
                  <div className="pt-2 border-t border-slate-800 font-mono text-[10px] text-slate-400 space-y-0.5">
                    <div>≈ {(summary.totalGrossLpmAreaAcres * 4046.86).toLocaleString(undefined, { maximumFractionDigits: 1 })} Sq. Meters</div>
                    <div>≈ {(summary.totalGrossLpmAreaAcres * 0.404686).toFixed(3)} Hectares ({(summary.totalGrossLpmAreaAcres * 100).toFixed(1)} Cents)</div>
                  </div>
                )}
              </div>

              {/* Metric 2: Dissolved Area of SHP Layer */}
              <div className="bg-slate-950/60 rounded-2xl p-4 border border-slate-700/80 space-y-2 hover:border-indigo-500/50 transition">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Combine className="w-3.5 h-3.5 text-indigo-400" />
                    Dissolved Area of SHP Layer
                  </span>
                  <span className="text-[10px] bg-indigo-500/20 text-indigo-300 font-mono font-bold px-2 py-0.5 rounded">
                    Merged Extent
                  </span>
                </div>
                <div className="flex items-baseline space-x-1.5">
                  <span className="text-2xl font-black text-indigo-300 tracking-tight font-mono">
                    {summary.totalDissolvedShpAreaAcres.toFixed(3)}
                  </span>
                  <span className="text-xs text-slate-300 font-bold">Acres</span>
                </div>
                <p className="text-[11px] text-slate-400 leading-snug">
                  Total outer geographic limit (extent) of all LPMs combined into a single boundary polygon with internal borders dissolved.
                </p>
                {showAreaMathBreakdown && (
                  <div className="pt-2 border-t border-slate-800 font-mono text-[10px] text-slate-400 space-y-0.5">
                    <div>≈ {(summary.totalDissolvedShpAreaAcres * 4046.86).toLocaleString(undefined, { maximumFractionDigits: 1 })} Sq. Meters</div>
                    <div>≈ {(summary.totalDissolvedShpAreaAcres * 0.404686).toFixed(3)} Hectares ({(summary.totalDissolvedShpAreaAcres * 100).toFixed(1)} Cents)</div>
                  </div>
                )}
              </div>

              {/* Metric 3: Overlap Redundancy Delta */}
              <div className="bg-slate-950/60 rounded-2xl p-4 border border-slate-700/80 space-y-2 hover:border-amber-500/50 transition">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Split className="w-3.5 h-3.5 text-amber-400" />
                    Overlap Variance (Δ)
                  </span>
                  <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded ${
                    summary.overlapVarianceAcres > 0
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'bg-emerald-500/20 text-emerald-300'
                  }`}>
                    {summary.overlapVarianceAcres > 0 ? 'Overlaps Present' : 'Zero Overlap'}
                  </span>
                </div>
                <div className="flex items-baseline space-x-1.5">
                  <span className={`text-2xl font-black tracking-tight font-mono ${
                    summary.overlapVarianceAcres > 0 ? 'text-amber-400' : 'text-emerald-400'
                  }`}>
                    {summary.overlapVarianceAcres > 0 ? `+${summary.overlapVarianceAcres.toFixed(3)}` : '0.000'}
                  </span>
                  <span className="text-xs text-slate-300 font-bold">Acres ({summary.overlapVariancePercent}%)</span>
                </div>
                <p className="text-[11px] text-slate-400 leading-snug">
                  {summary.overlapsCount > 0 
                    ? `Area double-counted due to ${summary.overlapsCount} overlapping boundaries.`
                    : 'All parcel boundaries align cleanly without overlap duplication.'}
                </p>
                {showAreaMathBreakdown && (
                  <div className="pt-2 border-t border-slate-800 font-mono text-[10px] text-slate-400 space-y-0.5">
                    <div>Gross Sum - Dissolved Area = {summary.overlapVarianceAcres.toFixed(3)} Ac</div>
                    <div>Affected LPMs: {summary.overlapsCount * 2} parcels</div>
                  </div>
                )}
              </div>

              {/* Metric 4: DLR Revenue Extent Comparison */}
              <div className="bg-slate-950/60 rounded-2xl p-4 border border-slate-700/80 space-y-2 hover:border-blue-500/50 transition">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Scale className="w-3.5 h-3.5 text-blue-400" />
                    Total DLR Revenue Extent
                  </span>
                  <span className="text-[10px] bg-blue-500/20 text-blue-300 font-mono font-bold px-2 py-0.5 rounded">
                    DLR Ledger
                  </span>
                </div>
                <div className="flex items-baseline space-x-1.5">
                  <span className="text-2xl font-black text-blue-300 tracking-tight font-mono">
                    {summary.totalDlrAreaAcres.toFixed(3)}
                  </span>
                  <span className="text-xs text-slate-300 font-bold">Acres</span>
                </div>
                <p className="text-[11px] text-slate-400 leading-snug">
                  Deduplicated extent across all <strong>{summary.totalDlrLpms}</strong> unique LPMs (duplicate LPMs, Deleted by JC/MRO/RDO, and Mutation/Rectification Rejected parcels excluded).
                </p>
                {showAreaMathBreakdown && (
                  <div className="pt-2 border-t border-slate-800 font-mono text-[10px] text-slate-400 space-y-0.5">
                    <div>≈ {(summary.totalDlrAreaAcres * 4046.86).toLocaleString(undefined, { maximumFractionDigits: 1 })} Sq. Meters</div>
                    <div>Recorded in District Land Register ({summary.totalDlrLpms} LPMs{excludedDlrCount > 0 ? `, ${excludedDlrCount} excluded (Deleted by MRO/RDO/JC or Mutation/Rectification Rejected)` : ''})</div>
                  </div>
                )}
              </div>
            </div>

            {excludedDlrCount > 0 && (
              <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-2.5 text-xs text-amber-300 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="font-bold uppercase tracking-wider text-[10px] bg-amber-500/20 text-amber-200 px-2 py-0.5 rounded shrink-0">
                    Exclusion Active
                  </span>
                  <span>
                    <strong>{excludedDlrCount}</strong> DLR parcel(s) with remarks <code>Deleted by JC/MRO/RDO</code> or Status <code>Mutation Rejected / Rectification Rejected</code> are excluded from calculations to preserve the true sum of extent covered.
                  </span>
                </div>
              </div>
            )}

            {/* Visual Extent Alignment Meter */}
            <div className="bg-slate-950/40 rounded-2xl p-3.5 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="flex items-center space-x-2">
                <span className="font-bold text-slate-300">GIS Dissolve Extent Definition:</span>
                <span className="font-mono text-emerald-300 bg-slate-900 px-2.5 py-1 rounded border border-slate-700">
                  Dissolved Area ({summary.totalDissolvedShpAreaAcres.toFixed(3)} Ac) = Single outer boundary extent merging all {summary.totalShpLpms} LPMs | Overlap Variance: {summary.overlapVarianceAcres.toFixed(3)} Ac
                </span>
              </div>
              <div className="text-[11px] text-slate-400 font-mono">
                PRECISION: 3-Decimal Places
              </div>
            </div>
          </div>

          {/* PRIMARY RECONCILIATION KPI CARDS */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Card 1: Total LPM Parcels */}
            <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Total LPM Parcels
                </span>
                <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
                  <Layers className="w-4 h-4" />
                </div>
              </div>
              <div className="flex items-baseline space-x-2">
                <span className="text-2xl font-black text-slate-900 tracking-tight">
                  {summary.totalUniqueShpLpms}
                </span>
                <span className="text-xs text-slate-500 font-medium">
                  in SHP ({summary.totalDlrLpms} in DLR)
                </span>
              </div>
              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                <span>Sum LPMs: <strong className="text-slate-800">{summary.totalGrossLpmAreaAcres.toFixed(3)} Ac</strong></span>
                <span>Dissolved: <strong className="text-slate-800">{summary.totalDissolvedShpAreaAcres.toFixed(3)} Ac</strong></span>
              </div>
            </div>

            {/* Card 2: Area Mismatches */}
            <div
              onClick={() => setSelectedFilter('MISMATCH')}
              className={`bg-white rounded-2xl p-5 border transition cursor-pointer shadow-xs space-y-3 ${
                selectedFilter === 'MISMATCH'
                  ? 'border-amber-500 ring-2 ring-amber-500/20 bg-amber-50/20'
                  : 'border-slate-200/80 hover:border-amber-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-amber-700 uppercase tracking-wider">
                  Area Mismatches
                </span>
                <div className="p-2 bg-amber-50 text-amber-600 rounded-xl">
                  <AlertTriangle className="w-4 h-4" />
                </div>
              </div>
              <div className="flex items-baseline space-x-2">
                <span className="text-2xl font-black text-amber-600 tracking-tight">
                  {summary.areaMismatchesCount}
                </span>
                <span className="text-xs text-amber-700/80 font-semibold">
                  parcels have variance
                </span>
              </div>
              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-amber-700">
                <span>Total Area Delta:</span>
                <strong className="font-bold">±{summary.totalMismatchesAreaDelta.toFixed(3)} Acres</strong>
              </div>
            </div>

            {/* Card 3: Missing in DLR (In SHP Only) */}
            <div
              onClick={() => setSelectedFilter('MISSING_DLR')}
              className={`bg-white rounded-2xl p-5 border transition cursor-pointer shadow-xs space-y-3 ${
                selectedFilter === 'MISSING_DLR'
                  ? 'border-rose-500 ring-2 ring-rose-500/20 bg-rose-50/20'
                  : 'border-slate-200/80 hover:border-rose-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-rose-700 uppercase tracking-wider">
                  Missing in DLR
                </span>
                <div className="p-2 bg-rose-50 text-rose-600 rounded-xl">
                  <AlertCircle className="w-4 h-4" />
                </div>
              </div>
              <div className="flex items-baseline space-x-2">
                <span className="text-2xl font-black text-rose-600 tracking-tight">
                  {summary.missingInDlrCount}
                </span>
                <span className="text-xs text-rose-700/80 font-semibold">
                  in SHP only
                </span>
              </div>
              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-rose-700">
                <span>Unregistered Extent:</span>
                <strong className="font-bold">{summary.missingInDlrTotalArea.toFixed(3)} Acres</strong>
              </div>
            </div>

            {/* Card 4: Missing in SHP (In DLR Only) */}
            <div
              onClick={() => setSelectedFilter('MISSING_SHP')}
              className={`bg-white rounded-2xl p-5 border transition cursor-pointer shadow-xs space-y-3 ${
                selectedFilter === 'MISSING_SHP'
                  ? 'border-purple-500 ring-2 ring-purple-500/20 bg-purple-50/20'
                  : 'border-slate-200/80 hover:border-purple-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-purple-700 uppercase tracking-wider">
                  Missing in SHP
                </span>
                <div className="p-2 bg-purple-50 text-purple-600 rounded-xl">
                  <HelpCircle className="w-4 h-4" />
                </div>
              </div>
              <div className="flex items-baseline space-x-2">
                <span className="text-2xl font-black text-purple-600 tracking-tight">
                  {summary.missingInShpCount}
                </span>
                <span className="text-xs text-purple-700/80 font-semibold">
                  in DLR only
                </span>
              </div>
              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-purple-700">
                <span>Unmapped DLR Extent:</span>
                <strong className="font-bold">{summary.missingInShpTotalArea.toFixed(3)} Acres</strong>
              </div>
            </div>
          </div>

          {/* TOPOLOGY & GEOMETRY DEFECTS HIGHLIGHT SECTION */}
          <div className="bg-slate-900 rounded-3xl p-5 text-white shadow-md border border-slate-800 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="flex items-center space-x-3">
                <div className="p-2 bg-rose-500/20 text-rose-400 rounded-xl border border-rose-500/30">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-black text-white">
                      GIS Topology & Geometry Integrity Review
                    </h3>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30">
                      {summary.totalTopologyIssues} Total Geometric Defects
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">
                    Real-time computational topology checks for parcel overlaps, unclosed gaps/slivers, and OGC invalid geometries.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowTopologyPanel(prev => !prev)}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl text-xs font-semibold transition cursor-pointer"
                >
                  {showTopologyPanel ? 'Hide Defect Cards' : 'Show Defect Cards'}
                </button>
              </div>
            </div>

            {showTopologyPanel && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                {/* Overlaps Card */}
                <div
                  onClick={() => setSelectedFilter('OVERLAP')}
                  className={`p-4 rounded-2xl border transition cursor-pointer ${
                    selectedFilter === 'OVERLAP'
                      ? 'bg-rose-950/60 border-rose-500 ring-2 ring-rose-500/30'
                      : 'bg-slate-950/60 border-slate-800 hover:border-rose-500/50'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-rose-400 flex items-center gap-1.5">
                      <Split className="w-4 h-4 text-rose-400" />
                      Spatial Boundary Overlaps
                    </span>
                    <span className="text-lg font-black text-rose-400 font-mono">
                      {summary.overlapsCount}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Parcels whose geometric boundaries encroach into neighboring LPM land plots.
                  </p>
                  <div className="mt-2 text-[10px] text-rose-300 font-semibold">
                    Click to filter overlapping LPMs →
                  </div>
                </div>

                {/* Gaps / Slivers Card */}
                <div
                  onClick={() => setSelectedFilter('GAP')}
                  className={`p-4 rounded-2xl border transition cursor-pointer ${
                    selectedFilter === 'GAP'
                      ? 'bg-amber-950/60 border-amber-500 ring-2 ring-amber-500/30'
                      : 'bg-slate-950/60 border-slate-800 hover:border-amber-500/50'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-amber-400 flex items-center gap-1.5">
                      <UnfoldHorizontal className="w-4 h-4 text-amber-400" />
                      Boundary Gaps & Slivers
                    </span>
                    <span className="text-lg font-black text-amber-400 font-mono">
                      {summary.gapsCount}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Unclosed micro-gaps or unassigned sliver voids along shared survey boundaries.
                  </p>
                  <div className="mt-2 text-[10px] text-amber-300 font-semibold">
                    Click to filter boundary gaps →
                  </div>
                </div>

                {/* Invalid Geometries Card */}
                <div
                  onClick={() => setSelectedFilter('INVALID_GEOM')}
                  className={`p-4 rounded-2xl border transition cursor-pointer ${
                    selectedFilter === 'INVALID_GEOM'
                      ? 'bg-purple-950/60 border-purple-500 ring-2 ring-purple-500/30'
                      : 'bg-slate-950/60 border-slate-800 hover:border-purple-500/50'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-purple-400 flex items-center gap-1.5">
                      <Scissors className="w-4 h-4 text-purple-400" />
                      Invalid Geometries
                    </span>
                    <span className="text-lg font-black text-purple-400 font-mono">
                      {summary.invalidGeometryCount}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Self-intersecting bow-ties, unclosed vertex rings, or degenerate micro-polygons.
                  </p>
                  <div className="mt-2 text-[10px] text-purple-300 font-semibold">
                    Click to filter invalid geometries →
                  </div>
                </div>
              </div>
            )}

            {/* Tolerance controls + severity summary */}
            <div className="pt-2 border-t border-slate-800/80 space-y-3">
              <div className="flex flex-wrap items-end gap-4 text-[11px] text-slate-300">
                <label className="flex flex-col gap-1">
                  <span className="font-bold uppercase tracking-wider text-slate-400">Ignore areas below (sq.m)</span>
                  <input type="number" min={0} step={0.1} value={areaTolSqM}
                    onChange={e => setAreaTolSqM(Math.max(0, Number(e.target.value) || 0))}
                    className="w-28 px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 font-mono" />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-bold uppercase tracking-wider text-slate-400">Boundary buffer (m)</span>
                  <input type="number" min={0} step={0.05} value={bufferTolM}
                    onChange={e => setBufferTolM(Math.max(0, Number(e.target.value) || 0))}
                    className="w-28 px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 font-mono" />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-bold uppercase tracking-wider text-slate-400">Max gap width (m)</span>
                  <input type="number" min={0} step={0.5} value={maxGapWidthM}
                    onChange={e => setMaxGapWidthM(Math.max(0, Number(e.target.value) || 0))}
                    className="w-28 px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 font-mono" />
                </label>
                {tolPending && <span className="text-amber-400 font-semibold">Recalculating…</span>}
                <span className="text-slate-500 max-w-md">
                  Findings below these tolerances are counted as "Ignored (Below Tolerance)" and are not reported as errors.
                </span>
              </div>
              <div className="overflow-x-auto rounded-xl border border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-900 text-slate-400 uppercase tracking-wider">
                    <tr>
                      <th className="py-2 px-3">Error Type</th>
                      <th className="py-2 px-3 text-right">Count</th>
                      <th className="py-2 px-3 text-right">Total Area (Sq.m)</th>
                      <th className="py-2 px-3">Severity</th>
                    </tr>
                  </thead>
                  <tbody>
                    {topologyResult.summaryRows.map((r, i) => (
                      <tr key={`${r.errorType}-${r.severity}-${i}`} className="border-t border-slate-800 text-slate-200">
                        <td className="py-1.5 px-3">{r.errorType}</td>
                        <td className="py-1.5 px-3 text-right font-mono">{r.count}</td>
                        <td className="py-1.5 px-3 text-right font-mono">{r.totalAreaSqM.toLocaleString()}</td>
                        <td className={`py-1.5 px-3 font-semibold ${
                          r.severity === 'Critical' ? 'text-rose-400' :
                          r.severity === 'Major' ? 'text-amber-400' :
                          r.severity === 'Minor' ? 'text-sky-300' : 'text-slate-500'
                        }`}>{r.severity}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* List of Detected Topology Issues Accordion / Summary Bar */}
            {topologyResult.issues.length > 0 && (
              <div className="pt-2 border-t border-slate-800/80">
                <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2">
                  Active Spatial Topology Findings ({topologyResult.issues.length}):
                </div>
                <div className="flex flex-wrap gap-2">
                  {topologyResult.issues.slice(0, 8).map((issue) => (
                    <button
                      key={issue.id}
                      onClick={() => {
                        setSelectedTopologyIssue(issue);
                        const primaryRec = items.find(it => it.lpmNo === issue.primaryLpm);
                        if (primaryRec) setSelectedItem(primaryRec);
                      }}
                      className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition cursor-pointer ${
                        issue.type === 'OVERLAP'
                          ? 'bg-rose-950/50 border-rose-500/40 text-rose-200 hover:bg-rose-900/60'
                          : issue.type === 'GAP_OR_SLIVER'
                          ? 'bg-amber-950/50 border-amber-500/40 text-amber-200 hover:bg-amber-900/60'
                          : 'bg-purple-950/50 border-purple-500/40 text-purple-200 hover:bg-purple-900/60'
                      }`}
                    >
                      <span className="font-bold font-mono">
                        {issue.type === 'OVERLAP' ? 'Overlap' : issue.type === 'GAP_OR_SLIVER' ? 'Gap' : 'Geom'}:
                      </span>
                      <span>LPM {issue.affectedLpms.join(' & ')}</span>
                      <Eye className="w-3 h-3 text-slate-400" />
                    </button>
                  ))}
                  {topologyResult.issues.length > 8 && (
                    <span className="text-xs text-slate-500 self-center">
                      +{topologyResult.issues.length - 8} more issues
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Search, Filter Bar & Controls */}
          <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-xs space-y-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              {/* Search Bar */}
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search by LPM No, Pattadar Name, Survey No, Topology issue..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition"
                />
              </div>

              {/* Sorting and result count */}
              <div className="flex items-center gap-2 shrink-0 text-xs">
                <span className="text-slate-500 font-medium">
                  Showing <strong className="text-slate-800">{filteredItems.length}</strong> of {items.length} parcels
                </span>
                <span className="text-slate-300">|</span>
                <button
                  onClick={() => setSortOrder(prev => prev === 'asc' ? 'desc' : 'asc')}
                  className="inline-flex items-center space-x-1 px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-lg text-slate-700 font-semibold cursor-pointer"
                  title="Toggle Ascending / Descending"
                >
                  <ArrowUpDown className="w-3 h-3" />
                  <span>{sortOrder.toUpperCase()}</span>
                </button>
              </div>
            </div>

            {/* Filter Chips */}
            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
              {[
                { id: 'ALL', label: 'All LPMs', count: items.length },
                { id: 'MISMATCH', label: '⚠️ Area Mismatches', count: summary.areaMismatchesCount },
                { id: 'TOPOLOGY_ALL', label: '🛡️ Topology Defects', count: summary.totalTopologyIssues },
                { id: 'OVERLAP', label: '🔴 Overlaps', count: summary.overlapsCount },
                { id: 'GAP', label: '🟡 Boundary Gaps', count: summary.gapsCount },
                { id: 'INVALID_GEOM', label: '🟣 Invalid Geometries', count: summary.invalidGeometryCount },
                { id: 'MISSING_DLR', label: '❌ Missing in DLR', count: summary.missingInDlrCount },
                { id: 'MISSING_SHP', label: '❓ Missing in SHP', count: summary.missingInShpCount },
                { id: 'DUPLICATE', label: '♊ Duplicate in SHP', count: summary.duplicateInShpCount },
                { id: 'MULTI_DLR', label: '👥 Multi-Entry in DLR', count: summary.multiEntryDlrCount },
                { id: 'MATCH', label: '✅ Exact Matches', count: summary.exactMatchesCount }
              ].map(chip => {
                const isActive = selectedFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    onClick={() => setSelectedFilter(chip.id)}
                    className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                      isActive
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                    }`}
                  >
                    <span>{chip.label}</span>
                    <span
                      className={`text-[10px] px-1.5 py-0.2 rounded-md ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-white text-slate-600 border border-slate-200'
                      }`}
                    >
                      {chip.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Detailed Audit Table */}
          <div className="w-full bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="w-full overflow-x-auto max-h-[72vh] overflow-y-auto">
              <table className="w-full min-w-max table-auto text-left text-xs text-slate-700">
                <thead className="bg-slate-900 text-white text-[11px] font-bold sticky top-0 z-10 select-none">
                  <tr>
                    <th className="py-3 px-3.5 w-12 text-center">#</th>
                    <th
                      className="py-3 px-3.5 cursor-pointer hover:bg-slate-800"
                      onClick={() => {
                        setSortField('lpm');
                        setSortOrder(prev => prev === 'asc' ? 'desc' : 'asc');
                      }}
                    >
                      <div className="flex items-center gap-1">
                        <span>LPM No</span>
                        <ArrowUpDown className="w-3 h-3 text-slate-400" />
                      </div>
                    </th>
                    <th className="py-3 px-3.5">Reconciliation Status</th>
                    <th className="py-3 px-3.5">Topology & Geometry Status</th>
                    <th
                      className="py-3 px-3.5 text-right cursor-pointer hover:bg-slate-800"
                      onClick={() => {
                        setSortField('shpArea');
                        setSortOrder(prev => prev === 'asc' ? 'desc' : 'asc');
                      }}
                    >
                      <div className="flex items-center justify-end gap-1">
                        <span>SHP Area (Ac)</span>
                        <ArrowUpDown className="w-3 h-3 text-slate-400" />
                      </div>
                    </th>
                    <th
                      className="py-3 px-3.5 text-right cursor-pointer hover:bg-slate-800"
                      onClick={() => {
                        setSortField('dlrExtent');
                        setSortOrder(prev => prev === 'asc' ? 'desc' : 'asc');
                      }}
                    >
                      <div className="flex items-center justify-end gap-1">
                        <span>DLR Extent (Ac)</span>
                        <ArrowUpDown className="w-3 h-3 text-slate-400" />
                      </div>
                    </th>
                    <th
                      className="py-3 px-3.5 text-right cursor-pointer hover:bg-slate-800"
                      onClick={() => {
                        setSortField('variance');
                        setSortOrder(prev => prev === 'asc' ? 'desc' : 'asc');
                      }}
                    >
                      <div className="flex items-center justify-end gap-1">
                        <span>Variance (Ac)</span>
                        <ArrowUpDown className="w-3 h-3 text-slate-400" />
                      </div>
                    </th>
                    <th className="py-3 px-3.5 whitespace-nowrap">Pattadar Name (DLR)</th>
                    <th className="py-3 px-3.5 whitespace-nowrap">Survey No / Khata</th>
                    <th className="py-3 px-3.5 min-w-64">Audit Findings & Remarks</th>
                    <th className="py-3 px-3 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredItems.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="py-12 text-center text-slate-400">
                        <div className="space-y-2">
                          <CheckCircle2 className="w-8 h-8 text-slate-300 mx-auto" />
                          <p className="font-semibold text-xs text-slate-600">No records found matching current criteria</p>
                          <p className="text-[11px] text-slate-400">Try adjusting your search query or filter selection</p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredItems.map((item, idx) => {
                      const isMismatch = item.status === 'AREA_MISMATCH';
                      const isMissingDlr = item.status === 'MISSING_IN_DLR';
                      const isMissingShp = item.status === 'MISSING_IN_SHP';
                      const isDuplicate = item.status === 'DUPLICATE_IN_SHP';
                      const isMultiDlr = item.status === 'MULTI_ENTRY_DLR';
                      const isMatch = item.status === 'MATCH';
                      const hasTopologyIssues = item.topologyIssues && item.topologyIssues.length > 0;

                      return (
                        <tr
                          key={item.lpmNo}
                          className={`hover:bg-slate-50/80 transition-colors ${
                            hasTopologyIssues ? 'bg-rose-50/20' :
                            isMismatch ? 'bg-amber-50/15' :
                            isMissingDlr ? 'bg-rose-50/15' :
                            isMissingShp ? 'bg-purple-50/15' :
                            isDuplicate ? 'bg-orange-50/15' : ''
                          }`}
                        >
                          <td className="py-3 px-3.5 text-center text-slate-400 font-mono text-[11px]">
                            {idx + 1}
                          </td>

                          {/* LPM Number */}
                          <td className="py-3 px-3.5 font-bold font-mono text-slate-900">
                            <div className="flex items-center space-x-1.5">
                              <span className="px-2 py-0.5 bg-slate-100 text-slate-800 rounded-md border border-slate-200">
                                {item.lpmNo}
                              </span>
                              <button
                                onClick={() => handleCopyLpm(item.lpmNo)}
                                className="text-slate-400 hover:text-slate-600 p-0.5 rounded transition cursor-pointer"
                                title="Copy LPM Number"
                              >
                                {copiedLpm === item.lpmNo ? (
                                  <Check className="w-3 h-3 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                            </div>
                          </td>

                          {/* Audit Status Badge */}
                          <td className="py-3 px-3.5">
                            {isMismatch && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                                <AlertTriangle className="w-3 h-3 text-amber-600" />
                                Area Mismatch
                              </span>
                            )}
                            {isMissingDlr && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                                <AlertCircle className="w-3 h-3 text-rose-600" />
                                Missing in DLR
                              </span>
                            )}
                            {isMissingShp && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-purple-100 text-purple-800 border border-purple-300">
                                <HelpCircle className="w-3 h-3 text-purple-600" />
                                Missing in SHP
                              </span>
                            )}
                            {isDuplicate && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-orange-100 text-orange-800 border border-orange-300">
                                <Copy className="w-3 h-3 text-orange-600" />
                                Duplicate in SHP
                              </span>
                            )}
                            {isMultiDlr && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-300">
                                <Layers className="w-3 h-3 text-blue-600" />
                                Joint ({item.dlrCount} Enjoyers)
                              </span>
                            )}
                            {isMatch && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                Exact Match
                              </span>
                            )}
                          </td>

                          {/* Topology / Geometry Integrity Badges */}
                          <td className="py-3 px-3.5">
                            {hasTopologyIssues ? (
                              <div className="flex flex-wrap gap-1">
                                {item.topologyIssues!.map((iss, i) => (
                                  <span
                                    key={i}
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                                      iss.type === 'OVERLAP'
                                        ? 'bg-rose-100 text-rose-900 border-rose-300'
                                        : iss.type === 'GAP_OR_SLIVER'
                                        ? 'bg-amber-100 text-amber-900 border-amber-300'
                                        : 'bg-purple-100 text-purple-900 border-purple-300'
                                    }`}
                                    title={iss.description}
                                  >
                                    {iss.type === 'OVERLAP' ? (
                                      <>
                                        <Split className="w-3 h-3 text-rose-600" />
                                        Overlap (LPM {iss.secondaryLpm || 'Adj'})
                                      </>
                                    ) : iss.type === 'GAP_OR_SLIVER' ? (
                                      <>
                                        <UnfoldHorizontal className="w-3 h-3 text-amber-600" />
                                        Gap (LPM {iss.secondaryLpm || 'Adj'})
                                      </>
                                    ) : (
                                      <>
                                        <Scissors className="w-3 h-3 text-purple-600" />
                                        {iss.type.replace(/_/g, ' ')}
                                      </>
                                    )}
                                  </span>
                                ))}
                              </div>
                            ) : item.shpCount > 0 ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                                Valid Simple Geometry
                              </span>
                            ) : (
                              <span className="text-slate-400 italic text-[11px]">No SHP Polygon</span>
                            )}
                          </td>

                          {/* SHP Area */}
                          <td className="py-3 px-3.5 text-right font-mono font-semibold">
                            {item.shpCount > 0 ? (
                              <span className="text-slate-900">{item.shpArea.toFixed(3)} Ac</span>
                            ) : (
                              <span className="text-slate-300 italic font-sans text-[11px]">None</span>
                            )}
                          </td>

                          {/* DLR Extent */}
                          <td className="py-3 px-3.5 text-right font-mono font-semibold">
                            {item.dlrCount > 0 ? (
                              <span className="text-slate-900">{item.dlrExtent.toFixed(3)} Ac</span>
                            ) : (
                              <span className="text-slate-300 italic font-sans text-[11px]">None</span>
                            )}
                          </td>

                          {/* Variance */}
                          <td className="py-3 px-3.5 text-right font-mono font-bold">
                            {item.status === 'AREA_MISMATCH' ? (
                              <span
                                className={`px-2 py-0.5 rounded ${
                                  item.variance > 0
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                {item.variance > 0 ? `+${item.variance.toFixed(3)}` : item.variance.toFixed(3)} Ac
                              </span>
                            ) : isMissingDlr ? (
                              <span className="text-rose-600 font-normal text-[11px]">+ {item.shpArea.toFixed(3)} Ac</span>
                            ) : isMissingShp ? (
                              <span className="text-purple-600 font-normal text-[11px]">- {item.dlrExtent.toFixed(3)} Ac</span>
                            ) : (
                              <span className="text-emerald-600">0.000 Ac</span>
                            )}
                          </td>

                          {/* Pattadar Name */}
                          <td className="py-3 px-3.5 text-slate-800 font-medium whitespace-nowrap" title={item.dlrPattadarName}>
                            {item.dlrPattadarName !== '---' ? (
                              item.dlrPattadarName
                            ) : (
                              <span className="text-slate-400 italic">No DLR Record</span>
                            )}
                          </td>

                          {/* Survey No / Khata */}
                          <td className="py-3 px-3.5 text-slate-600 font-mono text-[11px] whitespace-nowrap">
                            <div>Sy: {item.dlrSurveyNo}</div>
                            <div className="text-slate-400 text-[10px]">Kh: {item.dlrKhataNo}</div>
                          </td>

                          {/* Remarks */}
                          <td className="py-3 px-3.5 text-[11px] text-slate-600 min-w-64">
                            <span className="leading-snug" title={item.remarks}>
                              {item.remarks}
                            </span>
                          </td>

                          {/* Action / Inspect button */}
                          <td className="py-3 px-3 text-center">
                            <button
                              onClick={() => setSelectedItem(item)}
                              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                              title="Inspect Full LPM Parcel & Topology Record"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Table Footer */}
            <div className="bg-slate-50 px-5 py-3 border-t border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500">
              <div className="flex flex-wrap items-center space-x-2">
                <span>Sum of All LPMs: <strong className="text-slate-900">{summary.totalGrossLpmAreaAcres.toFixed(3)} Ac</strong></span>
                <span>•</span>
                <span>Dissolved Footprint: <strong className="text-emerald-700">{summary.totalDissolvedShpAreaAcres.toFixed(3)} Ac</strong></span>
                <span>•</span>
                <span>DLR Register Extent: <strong className="text-blue-700">{summary.totalDlrAreaAcres.toFixed(3)} Ac</strong></span>
              </div>
              <div className="font-mono text-[11px] text-slate-400">
                GROSS_SUM_AND_DISSOLVED_AUDIT_V4
              </div>
            </div>
          </div>

          {/* Google Satellite Cadastral Map with Poramboke Pink Fill, Black Boundaries & Dissolved Continuous View */}
          <ShpSatelliteMap
            shpRecords={shpRecords}
            dlrRecords={activeDlrRecords}
            comparisonItems={items}
            shpStatus={shpStatus}
            selectedItem={selectedItem}
            onSelectItem={setSelectedItem}
            selectedTopologyIssue={selectedTopologyIssue}
            dissolveResult={summary.dissolveResult}
          />
        </>
      )}

      {/* Interactive LPM Detail, Topology & Wireframe Modal */}
      <AnimatePresence>
        {selectedItem && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-3xl max-w-3xl w-full p-6 md:p-8 shadow-2xl border border-slate-200 space-y-6 max-h-[90vh] overflow-y-auto"
            >
              {/* Modal Header */}
              <div className="flex items-start justify-between border-b border-slate-100 pb-4">
                <div className="flex items-center space-x-3">
                  <div className="p-3 bg-emerald-50 text-emerald-600 rounded-2xl">
                    <Layers className="w-6 h-6" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-black text-slate-900">
                        LPM Parcel #{selectedItem.lpmNo} Dossier & Geometry Inspection
                      </h3>
                      <span
                        className={`text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider ${
                          selectedItem.status === 'AREA_MISMATCH'
                            ? 'bg-amber-100 text-amber-800'
                            : selectedItem.status === 'MISSING_IN_DLR'
                            ? 'bg-rose-100 text-rose-800'
                            : selectedItem.status === 'MISSING_IN_SHP'
                            ? 'bg-purple-100 text-purple-800'
                            : selectedItem.status === 'DUPLICATE_IN_SHP'
                            ? 'bg-orange-100 text-orange-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {selectedItem.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Village GIS Spatial Map, Vertex Coordinates & DLR Register Cross-Verification
                    </p>
                  </div>
                </div>

                <button
                  onClick={() => setSelectedItem(null)}
                  className="text-slate-400 hover:text-slate-700 p-1.5 rounded-xl hover:bg-slate-100 transition cursor-pointer text-sm font-bold"
                >
                  ✕
                </button>
              </div>

              {/* Vector Geometry Wireframe & Topology Issues Section */}
              {selectedItem.shpGeometryInfo?.points && (
                <div className="space-y-3">
                  <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                    GIS Polygon Wireframe & Spatial Bounding Box
                  </h4>
                  {renderPolygonSvg(selectedItem.shpGeometryInfo.points, selectedItem.shpGeometryInfo.bbox)}
                </div>
              )}

              {/* Topology Defects Alert Box if present */}
              {selectedItem.topologyIssues && selectedItem.topologyIssues.length > 0 && (
                <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 space-y-3">
                  <div className="flex items-center space-x-2 text-xs font-bold text-rose-900">
                    <ShieldAlert className="w-4 h-4 text-rose-600" />
                    <span>Active Spatial Topology Defects for LPM {selectedItem.lpmNo}:</span>
                  </div>
                  <div className="space-y-2">
                    {selectedItem.topologyIssues.map((iss, i) => (
                      <div key={i} className="p-3 bg-white rounded-xl border border-rose-200/80 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between font-bold text-rose-950">
                          <span className="flex items-center gap-1.5">
                            <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
                            {iss.title}
                          </span>
                          <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-rose-100 text-rose-800">
                            {iss.severity}
                          </span>
                        </div>
                        <p className="text-slate-700 leading-relaxed">
                          {iss.description}
                        </p>
                        <div className="pt-1 text-[11px] text-emerald-800 font-semibold">
                          💡 Rectification Action: {iss.recommendation}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Side-by-side comparison cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* GIS SHP Layer Details */}
                <div className="bg-slate-50 rounded-2xl p-5 border border-slate-200/80 space-y-3">
                  <div className="flex items-center space-x-2 text-xs font-bold text-slate-800 border-b border-slate-200 pb-2">
                    <Globe className="w-4 h-4 text-emerald-600" />
                    <span>GIS Shapefile Layer Feature</span>
                  </div>
                  <div className="space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Polygon Feature Area:</span>
                      <strong className="font-mono text-slate-900">
                        {selectedItem.shpCount > 0 ? `${selectedItem.shpArea.toFixed(3)} Acres` : 'Not Found in Layer'}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Shapefile Features:</span>
                      <span className="font-semibold text-slate-800">{selectedItem.shpCount} feature(s)</span>
                    </div>
                    {selectedItem.shpGeometryInfo && (
                      <>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Geometry Type:</span>
                          <span className="font-mono text-slate-700">{selectedItem.shpGeometryInfo.type}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Vertex Count:</span>
                          <span className="font-mono text-slate-700">{selectedItem.shpGeometryInfo.numPoints} points</span>
                        </div>
                      </>
                    )}
                    {selectedItem.shpAttributes && (
                      <div className="pt-2 border-t border-slate-200/60">
                        <span className="text-[10px] uppercase font-bold text-slate-500">DBF Raw Attributes:</span>
                        <div className="bg-white p-2.5 rounded-xl border border-slate-200/60 mt-1 max-h-24 overflow-y-auto font-mono text-[10px] text-slate-600 space-y-1">
                          {Object.entries(selectedItem.shpAttributes).map(([k, v]) => (
                            <div key={k} className="flex justify-between">
                              <span className="text-slate-400">{k}:</span>
                              <span className="text-slate-800 truncate max-w-[140px]">{String(v)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* DLR Report Register Details */}
                <div className="bg-slate-50 rounded-2xl p-5 border border-slate-200/80 space-y-3">
                  <div className="flex items-center space-x-2 text-xs font-bold text-slate-800 border-b border-slate-200 pb-2">
                    <FileText className="w-4 h-4 text-indigo-600" />
                    <span>DLR_Report Ledger Entry</span>
                  </div>
                  <div className="space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Report LPM Extent:</span>
                      <strong className="font-mono text-slate-900">
                        {selectedItem.dlrCount > 0 ? `${selectedItem.dlrExtent.toFixed(3)} Acres` : 'Not Found in DLR'}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">DLR Enjoyer Rows:</span>
                      <span className="font-semibold text-slate-800">{selectedItem.dlrCount} row(s)</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Pattadar Name:</span>
                      <span className="font-medium text-slate-800 truncate max-w-[140px]" title={selectedItem.dlrPattadarName}>
                        {selectedItem.dlrPattadarName}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Khata No / Sy No:</span>
                      <span className="font-mono text-slate-700">Kh: {selectedItem.dlrKhataNo} | Sy: {selectedItem.dlrSurveyNo}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Land Nature:</span>
                      <span className="font-semibold text-slate-800">{selectedItem.dlrLandNature}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Classification:</span>
                      <span className="font-semibold text-slate-800">{selectedItem.dlrClassification}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Discrepancy & Revenue Action Guideline */}
              <div className="p-5 rounded-2xl bg-amber-50 border border-amber-200/80 space-y-2">
                <div className="flex items-center space-x-2 text-xs font-bold text-amber-900">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  <span>Audit Assessment & Recommended Field Action:</span>
                </div>
                <p className="text-xs text-amber-950 leading-relaxed font-medium">
                  {selectedItem.remarks}
                </p>
                <div className="text-[11px] text-amber-800/90 pt-2 border-t border-amber-200/60 flex items-center justify-between">
                  <span>Variance: <strong>{selectedItem.variance > 0 ? `+${selectedItem.variance.toFixed(3)}` : selectedItem.variance.toFixed(3)} Acres ({selectedItem.variancePercent}%)</strong></span>
                  <span className="font-semibold">Survey Manual Section 14A Audit Protocol</span>
                </div>
              </div>

              {/* Modal Footer */}
              <div className="flex justify-end gap-3 pt-2">
                <button
                  onClick={() => setSelectedItem(null)}
                  className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  Close Dossier
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

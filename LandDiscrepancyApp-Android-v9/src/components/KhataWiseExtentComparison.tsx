import React, { useState, useMemo } from 'react';
import { 
  FileSpreadsheet, 
  Search, 
  Download, 
  AlertCircle, 
  CheckCircle2, 
  Layers,
  ChevronLeft,
  ChevronRight,
  Info,
  RefreshCw,
  UserX,
  UserCheck,
  PlusCircle,
  FolderMinus,
  Database,
  FileText,
  X,
  Eye
} from 'lucide-react';
import { LandRecord } from '../types';
import { 
  getKhataComparisonBlocks, 
  KhataComparisonBlock, 
  generateKhataWiseComparisonData,
  computeDeduplicatedDlrExtentFromBlocks 
} from '../utils/reportGenerator';
import { exportToCSV, exportMultiSheetWorkbook } from '../utils/excelParser';

interface KhataWiseExtentComparisonProps {
  records: LandRecord[];
}

type FilterType = 
  | 'ALL' 
  | 'NAME_MISMATCH' 
  | 'NAME_MATCHED' 
  | 'NEW_IN_DLR' 
  | 'WEBLAND_ONLY' 
  | 'VARIATION_ONLY' 
  | 'DEFICIT' 
  | 'SURPLUS' 
  | 'EXACT_MATCH' 
  | 'HIGH_VARIATION';

export default function KhataWiseExtentComparison({ records }: KhataWiseExtentComparisonProps) {
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [filterType, setFilterType] = useState<FilterType>('ALL');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [itemsPerPage, setItemsPerPage] = useState<number>(15);
  const [isExportingExcel, setIsExportingExcel] = useState<boolean>(false);
  const [isExportingCSV, setIsExportingCSV] = useState<boolean>(false);
  const [showMismatchModal, setShowMismatchModal] = useState<boolean>(false);

  // Extract all Khata comparison blocks
  const allBlocks: KhataComparisonBlock[] = useMemo(() => {
    return getKhataComparisonBlocks(records);
  }, [records]);

  // Village summary stats across all Khatas
  const stats = useMemo(() => {
    let totalWebland = 0;
    let matchCount = 0;
    let deficitCount = 0;
    let surplusCount = 0;
    let highVarCount = 0;

    let adangalKhataCount = 0;
    let dlrKhataCount = 0;
    let pattadarMatchedCount = 0;
    let pattadarNotMatchedCount = 0;
    let newInDlrCount = 0;
    let weblandOnlyCount = 0;

    allBlocks.forEach(b => {
      totalWebland += b.weblandTotal;
      const absPct = Math.abs(b.percentageVariation);

      const inWebland = b.weblandRecords.length > 0;
      const inDlr = b.dlrRecords.length > 0;

      if (inWebland) adangalKhataCount++;
      if (inDlr) dlrKhataCount++;

      if (b.isNewlyAddedInDlr) {
        newInDlrCount++;
      } else if (b.isWeblandNotUsedInDlr) {
        weblandOnlyCount++;
      } else {
        // Both in Webland & DLR
        if (b.isNameMatched) {
          pattadarMatchedCount++;
        } else {
          pattadarNotMatchedCount++;
        }
      }

      if (Math.abs(b.variance) < 0.0001) {
        matchCount++;
      } else if (b.variance < 0) {
        deficitCount++;
      } else {
        surplusCount++;
      }

      if (absPct >= 5.0) {
        highVarCount++;
      }
    });

    // Sum of all DLR extent: duplicate LPMs must be excluded — each LPM extent counted only once
    const totalDlr = computeDeduplicatedDlrExtentFromBlocks(allBlocks);
    const netVariance = totalDlr - totalWebland;
    const netPct = totalWebland > 0 ? (netVariance / totalWebland) * 100 : 0;

    return {
      totalKhatas: allBlocks.length,
      adangalKhataCount,
      dlrKhataCount,
      pattadarMatchedCount,
      pattadarNotMatchedCount,
      newInDlrCount,
      weblandOnlyCount,
      totalWebland,
      totalDlr,
      netVariance,
      netPct,
      matchCount,
      deficitCount,
      surplusCount,
      highVarCount
    };
  }, [allBlocks]);

  // List of all Khatas where Pattadar Name did not match
  const mismatchedNameBlocks = useMemo(() => {
    return allBlocks.filter(b => !b.isNameMatched && b.weblandRecords.length > 0 && b.dlrRecords.length > 0);
  }, [allBlocks]);

  // Filtered blocks based on search and selected filter chip
  const filteredBlocks = useMemo(() => {
    const term = searchTerm.toLowerCase().trim();

    return allBlocks.filter(block => {
      // 1. Search filter
      const matchesSearch = !term || (
        block.khataNo.toLowerCase().includes(term) ||
        block.pattadarWebland.toLowerCase().includes(term) ||
        block.pattadarDlr.toLowerCase().includes(term) ||
        block.remarks.toLowerCase().includes(term) ||
        block.rows.some(r => 
          r.weblandSurveyNo.toLowerCase().includes(term) ||
          r.weblandSubdiv.toLowerCase().includes(term) ||
          r.dlrLpm.toLowerCase().includes(term) ||
          r.dlrSurveyNo.toLowerCase().includes(term) ||
          r.dlrLandNatureBroad.toLowerCase().includes(term) ||
          r.dlrLandNatureSub.toLowerCase().includes(term) ||
          (r.dlrLandUse && r.dlrLandUse.toLowerCase().includes(term)) ||
          r.correlatedLN.toLowerCase().includes(term)
        )
      );

      if (!matchesSearch) return false;

      // 2. Filter chip
      const isMatch = Math.abs(block.variance) < 0.0001;
      if (filterType === 'NAME_MISMATCH') {
        return !block.isNameMatched && block.weblandRecords.length > 0 && block.dlrRecords.length > 0;
      }
      if (filterType === 'NAME_MATCHED') {
        return block.isNameMatched && block.weblandRecords.length > 0 && block.dlrRecords.length > 0;
      }
      if (filterType === 'NEW_IN_DLR') {
        return block.isNewlyAddedInDlr;
      }
      if (filterType === 'WEBLAND_ONLY') {
        return block.isWeblandNotUsedInDlr;
      }
      if (filterType === 'VARIATION_ONLY') return !isMatch;
      if (filterType === 'DEFICIT') return block.variance < -0.0001;
      if (filterType === 'SURPLUS') return block.variance > 0.0001;
      if (filterType === 'EXACT_MATCH') return isMatch;
      if (filterType === 'HIGH_VARIATION') return Math.abs(block.percentageVariation) >= 5.0;

      return true;
    });
  }, [allBlocks, searchTerm, filterType]);

  // Pagination calculation
  const totalPages = Math.max(1, Math.ceil(filteredBlocks.length / itemsPerPage));
  const currentBlocks = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredBlocks.slice(start, start + itemsPerPage);
  }, [filteredBlocks, currentPage, itemsPerPage]);

  // Grand Totals across currently filtered blocks (duplicate LPMs excluded — each LPM extent counted only once)
  const filteredTotals = useMemo(() => {
    const sumW = filteredBlocks.reduce((sum, b) => sum + b.weblandTotal, 0);
    const sumD = filteredBlocks.length === allBlocks.length
      ? stats.totalDlr
      : computeDeduplicatedDlrExtentFromBlocks(filteredBlocks);
    const diff = sumD - sumW;
    const pct = sumW > 0 ? (diff / sumW) * 100 : 0;
    return {
      sumW,
      sumD,
      diff,
      pct,
      isBeyond: Math.abs(pct) > 5.0
    };
  }, [filteredBlocks, allBlocks.length, stats.totalDlr]);

  // Export handlers
  const handleExportCSV = () => {
    if (isExportingCSV) return;
    setIsExportingCSV(true);
    try {
      const rawData = generateKhataWiseComparisonData(records);
      exportToCSV(rawData, 'Khata_Wise_Extent_Comparison');
    } finally {
      setIsExportingCSV(false);
    }
  };

  const handleExportExcel = async () => {
    if (isExportingExcel) return;
    setIsExportingExcel(true);
    try {
      const rawData = generateKhataWiseComparisonData(records);
      await exportMultiSheetWorkbook(
        [{ name: 'Khata Extent Comparison', data: rawData }],
        'Khata_Wise_Extent_Comparison_Report'
      );
    } catch (err) {
      console.error('Error exporting Excel:', err);
    } finally {
      setIsExportingExcel(false);
    }
  };

  const handleExportMismatchedCSV = () => {
    const data = mismatchedNameBlocks.map((b, idx) => ({
      'S.No': idx + 1,
      'Khata No': b.khataNo,
      'Pattadar Name as per Webland (Adangal)': b.pattadarWebland,
      'Pattadar Name as per DLR': b.pattadarDlr,
      'Webland Extent (Ac)': b.weblandTotal.toFixed(4),
      'DLR Extent (Ac)': b.dlrTotal.toFixed(4),
      'Variance (Ac)': b.variance.toFixed(4),
      'Percentage Variation (%)': `${b.percentageVariation.toFixed(2)}%`,
      'Status': 'Pattadar Name Mismatch'
    }));
    exportToCSV(data, 'Pattadar_Name_Mismatched_Khata_Numbers');
  };

  return (
    <div className="space-y-6">
      {/* Header Banner & Action Buttons */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs p-6 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
        <div className="space-y-1.5">
          <div className="flex items-center space-x-2.5">
            <span className="p-2 rounded-xl bg-sky-50 text-sky-700 border border-sky-100">
              <Layers className="w-5 h-5" />
            </span>
            <h2 className="text-xl font-black text-slate-900 tracking-tight">
              Khata-Wise Extent Comparison
            </h2>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-100/70 text-sky-800">
              Old Adangal / Webland vs DLR
            </span>
          </div>
          <p className="text-xs text-slate-500 max-w-3xl leading-relaxed">
            Side-by-side reconciliation of Old Adangal (Webland) and District Land Records (DLR) survey extents with Pattadar name correlation, Land Nature, Land Classification, and exact percentage of variation per Khata.
          </p>
          <div className="inline-flex items-center space-x-1.5 px-3 py-1 bg-amber-50 border border-amber-200/80 rounded-lg text-[11px] text-amber-900 font-medium mt-1">
            <Info className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>
              <strong>Webland Extent:</strong> Calculated strictly based on <strong>అనుభవ విస్తీర్ణం</strong> (Enjoyer / Pattadar Extent) per Khata account, excluding total survey extent (<strong>పూర్తి విస్తీర్ణం</strong>).
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            onClick={() => setShowMismatchModal(true)}
            className="inline-flex items-center space-x-2 px-3.5 py-2.5 bg-amber-50 hover:bg-amber-100 text-amber-900 rounded-xl text-xs font-bold transition shadow-2xs cursor-pointer border border-amber-200"
          >
            <UserX className="w-4 h-4 text-amber-700" />
            <span>Name Mismatches ({stats.pattadarNotMatchedCount})</span>
          </button>
          <button
            onClick={handleExportCSV}
            disabled={isExportingCSV}
            className="inline-flex items-center space-x-2 px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold transition shadow-2xs cursor-pointer border border-slate-200 disabled:opacity-50"
          >
            <Download className="w-4 h-4 text-slate-600" />
            <span>{isExportingCSV ? 'Exporting...' : 'Export CSV'}</span>
          </button>
          <button
            onClick={handleExportExcel}
            disabled={isExportingExcel}
            className="inline-flex items-center space-x-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer disabled:bg-slate-700"
          >
            {isExportingExcel ? (
              <>
                <RefreshCw className="w-4 h-4 text-emerald-400 animate-spin" />
                <span>Auto-fitting & Exporting...</span>
              </>
            ) : (
              <>
                <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                <span>Export Excel (.xlsx)</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Primary KPI & Analytics Section */}
      <div className="space-y-3">
        {/* Row 1: Khata Accounts & Name Audit Status (As Requested) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
          {/* Adangal Khata Count */}
          <div className="bg-white p-3.5 rounded-2xl border border-sky-100 bg-linear-to-br from-white to-sky-50/40 shadow-2xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-sky-700 mb-1 flex items-center justify-between">
              <span>Adangal Khatas</span>
              <FileText className="w-3.5 h-3.5 text-sky-500" />
            </div>
            <div className="text-xl font-black text-slate-900">
              {stats.adangalKhataCount}
            </div>
            <div className="text-[10px] text-slate-500 font-medium mt-0.5">
              In Webland / Pahani
            </div>
          </div>

          {/* DLR Khata Count */}
          <div className="bg-white p-3.5 rounded-2xl border border-indigo-100 bg-linear-to-br from-white to-indigo-50/40 shadow-2xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 mb-1 flex items-center justify-between">
              <span>DLR Khatas</span>
              <Database className="w-3.5 h-3.5 text-indigo-500" />
            </div>
            <div className="text-xl font-black text-slate-900">
              {stats.dlrKhataCount}
            </div>
            <div className="text-[10px] text-slate-500 font-medium mt-0.5">
              In District Land Records
            </div>
          </div>

          {/* Pattadar Name Matched */}
          <div 
            onClick={() => { setFilterType('NAME_MATCHED'); setCurrentPage(1); }}
            className={`p-3.5 rounded-2xl border transition cursor-pointer shadow-2xs ${
              filterType === 'NAME_MATCHED' 
                ? 'bg-emerald-50 border-emerald-300 ring-2 ring-emerald-500/20' 
                : 'bg-white border-emerald-100 hover:border-emerald-200'
            }`}
          >
            <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 mb-1 flex items-center justify-between">
              <span>Name Matched</span>
              <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
            </div>
            <div className="text-xl font-black text-emerald-700">
              {stats.pattadarMatchedCount}
            </div>
            <div className="text-[10px] text-slate-500 font-medium mt-0.5">
              Pattadar names agree
            </div>
          </div>

          {/* Pattadar Name NOT Matched */}
          <div 
            onClick={() => { setFilterType('NAME_MISMATCH'); setCurrentPage(1); }}
            className={`p-3.5 rounded-2xl border transition cursor-pointer shadow-2xs ${
              filterType === 'NAME_MISMATCH' 
                ? 'bg-amber-50 border-amber-300 ring-2 ring-amber-500/20' 
                : 'bg-white border-amber-200/80 hover:border-amber-300'
            }`}
          >
            <div className="text-[11px] font-bold uppercase tracking-wider text-amber-800 mb-1 flex items-center justify-between">
              <span>Name NOT Matched</span>
              <UserX className="w-3.5 h-3.5 text-amber-600" />
            </div>
            <div className="text-xl font-black text-amber-700">
              {stats.pattadarNotMatchedCount}
            </div>
            <div className="text-[10px] text-amber-800 font-medium mt-0.5 flex items-center justify-between">
              <span>Pattadar name differs</span>
              <span className="text-[9px] font-bold underline">Click to view</span>
            </div>
          </div>

          {/* Newly Added in DLR */}
          <div 
            onClick={() => { setFilterType('NEW_IN_DLR'); setCurrentPage(1); }}
            className={`p-3.5 rounded-2xl border transition cursor-pointer shadow-2xs ${
              filterType === 'NEW_IN_DLR' 
                ? 'bg-purple-50 border-purple-300 ring-2 ring-purple-500/20' 
                : 'bg-white border-purple-100 hover:border-purple-200'
            }`}
          >
            <div className="text-[11px] font-bold uppercase tracking-wider text-purple-700 mb-1 flex items-center justify-between">
              <span>New in DLR</span>
              <PlusCircle className="w-3.5 h-3.5 text-purple-600" />
            </div>
            <div className="text-xl font-black text-purple-700">
              {stats.newInDlrCount}
            </div>
            <div className="text-[10px] text-slate-500 font-medium mt-0.5">
              Not in Webland registry
            </div>
          </div>

          {/* Webland Only (Not Used in DLR) */}
          <div 
            onClick={() => { setFilterType('WEBLAND_ONLY'); setCurrentPage(1); }}
            className={`p-3.5 rounded-2xl border transition cursor-pointer shadow-2xs ${
              filterType === 'WEBLAND_ONLY' 
                ? 'bg-slate-100 border-slate-400 ring-2 ring-slate-500/20' 
                : 'bg-white border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1 flex items-center justify-between">
              <span>Webland Only</span>
              <FolderMinus className="w-3.5 h-3.5 text-slate-500" />
            </div>
            <div className="text-xl font-black text-slate-800">
              {stats.weblandOnlyCount}
            </div>
            <div className="text-[10px] text-slate-500 font-medium mt-0.5">
              Not used in DLR
            </div>
          </div>
        </div>

        {/* Row 2: Extent Acreage KPIs */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
          <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-2xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Total Khatas (Union)
            </div>
            <div className="text-xl font-black text-slate-900">
              {stats.totalKhatas}
            </div>
            <div className="text-[10px] text-slate-500 font-medium mt-0.5">
              Combined Unique Accounts
            </div>
          </div>

          <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-2xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Webland Extent
            </div>
            <div className="text-xl font-black text-slate-900">
              {stats.totalWebland.toFixed(3)} <span className="text-xs text-slate-500 font-normal">Ac</span>
            </div>
            <div className="text-[10px] text-slate-500 font-medium mt-0.5">
              అనుభవ విస్తీర్ణం
            </div>
          </div>

          <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-2xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              DLR Extent
            </div>
            <div className="text-xl font-black text-slate-900">
              {stats.totalDlr.toFixed(3)} <span className="text-xs text-slate-500 font-normal">Ac</span>
            </div>
            <div className="text-[10px] text-slate-500 font-medium mt-0.5">
              Unique LPMs (duplicates excluded)
            </div>
          </div>

          <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-2xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Net Acreage Var.
            </div>
            <div className={`text-xl font-black ${stats.netVariance < 0 ? 'text-rose-600' : stats.netVariance > 0 ? 'text-emerald-600' : 'text-slate-900'}`}>
              {stats.netVariance >= 0 ? `+${stats.netVariance.toFixed(3)}` : stats.netVariance.toFixed(3)} <span className="text-xs font-normal">Ac</span>
            </div>
            <div className="text-[10px] font-bold text-slate-600 mt-0.5">
              ({stats.netPct >= 0 ? `+${stats.netPct.toFixed(2)}` : stats.netPct.toFixed(2)}%)
            </div>
          </div>

          <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-2xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 mb-1 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>0% Variation</span>
            </div>
            <div className="text-xl font-black text-slate-900">
              {stats.matchCount}
            </div>
            <div className="text-[10px] text-slate-500 font-medium mt-0.5">
              Exact extent matches
            </div>
          </div>

          <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-2xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-rose-600 mb-1 flex items-center gap-1">
              <AlertCircle className="w-3.5 h-3.5" />
              <span>High Var. (≥5%)</span>
            </div>
            <div className="text-xl font-black text-rose-600">
              {stats.highVarCount}
            </div>
            <div className="text-[10px] text-slate-500 font-medium mt-0.5">
              Requires field audit
            </div>
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs space-y-3">
        <div className="flex flex-col md:flex-row items-center justify-between gap-3">
          {/* Search Input */}
          <div className="relative w-full md:w-96">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search Khata, Pattadar (Telugu/Eng), Sy.No, LPM..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-sky-500 focus:border-transparent transition"
            />
          </div>

          {/* Rows Per Page */}
          <div className="flex items-center space-x-2 self-end md:self-auto text-xs text-slate-500 font-medium">
            <span>Showing {filteredBlocks.length} Khatas</span>
            <span className="text-slate-300">|</span>
            <span>Per page:</span>
            <select
              value={itemsPerPage}
              onChange={(e) => {
                setItemsPerPage(Number(e.target.value));
                setCurrentPage(1);
              }}
              className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-xs font-semibold focus:outline-hidden"
            >
              <option value={10}>10</option>
              <option value={15}>15</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
              <option value={1000}>1000</option>
            </select>
          </div>
        </div>

        {/* Filter Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {[
            { id: 'ALL', label: `All Khatas (${allBlocks.length})` },
            { id: 'NAME_MISMATCH', label: `⚠️ Name NOT Matched (${stats.pattadarNotMatchedCount})`, highlight: true },
            { id: 'NAME_MATCHED', label: `✓ Name Matched (${stats.pattadarMatchedCount})` },
            { id: 'NEW_IN_DLR', label: `➕ New in DLR (${stats.newInDlrCount})` },
            { id: 'WEBLAND_ONLY', label: `📋 Webland Only (${stats.weblandOnlyCount})` },
            { id: 'VARIATION_ONLY', label: `Variations Only (${stats.deficitCount + stats.surplusCount})` },
            { id: 'DEFICIT', label: `Deficit / DLR < Webland (${stats.deficitCount})` },
            { id: 'SURPLUS', label: `Surplus / DLR > Webland (${stats.surplusCount})` },
            { id: 'EXACT_MATCH', label: `Exact Match 0% (${stats.matchCount})` },
            { id: 'HIGH_VARIATION', label: `High Variance ≥5% (${stats.highVarCount})` },
          ].map(chip => (
            <button
              key={chip.id}
              onClick={() => {
                setFilterType(chip.id as FilterType);
                setCurrentPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                filterType === chip.id
                  ? 'bg-sky-900 text-white shadow-2xs'
                  : chip.highlight
                  ? 'bg-amber-100 text-amber-900 hover:bg-amber-200 border border-amber-300'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Formatted Comparison Table */}
      <div className="w-full bg-white rounded-2xl border-t-4 border-t-[#8c2828] border-x border-b border-slate-200/80 shadow-xs overflow-hidden">
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-max table-auto text-xs border-collapse">
            <thead>
              {/* Group Header Row 1 */}
              <tr className="bg-[#e8f1f5] border-b border-slate-300 text-[#154360] font-black text-[11px]">
                <th rowSpan={2} className="py-2.5 px-3 border-r border-slate-300 text-center w-12">
                  S No
                </th>
                <th rowSpan={2} className="py-2.5 px-3 border-r border-slate-300 text-center w-16">
                  Khata No
                </th>
                <th rowSpan={2} className="py-2.5 px-3 border-r border-slate-300 text-left min-w-44">
                  Pattadar Name<br />
                  <span className="text-[10px] font-semibold text-slate-500">(as per Webland)</span>
                </th>
                <th rowSpan={2} className="py-2.5 px-3 border-r border-slate-300 text-left min-w-44">
                  Pattadar Name<br />
                  <span className="text-[10px] font-semibold text-slate-500">(as per DLR)</span>
                </th>
                <th colSpan={4} className="py-1.5 px-3 border-r border-slate-300 text-center font-extrabold bg-[#dceaf0] border-b border-slate-300">
                  Data as Per Webland
                </th>
                <th rowSpan={2} className="py-2.5 px-3 border-r border-slate-300 text-left min-w-32">
                  Correlated LN
                </th>
                <th colSpan={8} className="py-1.5 px-3 border-r border-slate-300 text-center font-extrabold bg-[#dceaf0] border-b border-slate-300">
                  Data as Per DLR
                </th>
                <th rowSpan={2} className="py-2.5 px-3 border-r border-slate-300 text-right min-w-24">
                  Variance (Ac)
                </th>
                <th rowSpan={2} className="py-2.5 px-3 border-r border-slate-300 text-right min-w-24">
                  Percentage of Variation
                </th>
                <th rowSpan={2} className="py-2.5 px-3 text-center min-w-36 font-black">
                  Remarks
                </th>
              </tr>
              {/* Sub-Header Row 2 */}
              <tr className="bg-[#e8f1f5] border-b-2 border-slate-400 text-[#154360] font-bold text-[10px]">
                {/* Under Webland */}
                <th className="py-1.5 px-2.5 border-r border-slate-300 text-center">Sy.No</th>
                <th className="py-1.5 px-2.5 border-r border-slate-300 text-center">Sub-Div</th>
                <th className="py-1.5 px-2.5 border-r border-slate-300 text-right" title="అనుభవ విస్తీర్ణం (Enjoyer Extent)">
                  Extent (అనుభవ)
                </th>
                <th className="py-1.5 px-2.5 border-r border-slate-300 text-left">Classifi.</th>
                {/* Under DLR */}
                <th className="py-1.5 px-2.5 border-r border-slate-300 text-center text-red-700">LPM</th>
                <th className="py-1.5 px-2.5 border-r border-slate-300 text-center">Sy.no</th>
                <th className="py-1.5 px-2.5 border-r border-slate-300 text-right text-red-700">Extent</th>
                <th className="py-1.5 px-2.5 border-r border-slate-300 text-left">Nature (Broad Cat.)</th>
                <th className="py-1.5 px-2.5 border-r border-slate-300 text-left">Nature (Sub Cat.)</th>
                <th className="py-1.5 px-2.5 border-r border-slate-300 text-left">Classifi.</th>
                <th className="py-1.5 px-2.5 border-r border-slate-300 text-center">Joint Cult.</th>
                <th className="py-1.5 px-2.5 border-r border-slate-300 text-left">Nature of Land Use</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-200">
              {currentBlocks.length > 0 ? (
                currentBlocks.map((block) => {
                  const isMatch = Math.abs(block.variance) < 0.0001;
                  const diffColor = isMatch
                    ? 'text-slate-700 font-bold'
                    : block.variance < 0
                    ? 'text-[#008ba3] font-bold'
                    : 'text-emerald-700 font-bold';

                  const pctFormatted = isMatch
                    ? '(0.00%)'
                    : `(${block.percentageVariation >= 0 ? '+' : ''}${block.percentageVariation.toFixed(2)}%)`;

                  const isNameMismatch = !block.isNameMatched && block.weblandRecords.length > 0 && block.dlrRecords.length > 0;

                  return (
                    <React.Fragment key={block.khataNo}>
                      {block.rows.map((row, rIdx) => {
                        const isFirst = rIdx === 0;
                        return (
                          <tr 
                            key={rIdx} 
                            className={`hover:bg-slate-50/80 transition ${
                              isNameMismatch && isFirst ? 'bg-amber-50/20' : (rIdx % 2 === 1 ? 'bg-slate-50/30' : 'bg-white')
                            }`}
                          >
                            {/* S.No */}
                            <td className="py-2 px-3 border-r border-slate-200 text-center font-bold text-slate-800">
                              {isFirst ? block.sNo : ''}
                            </td>

                            {/* Khata No */}
                            <td className="py-2 px-3 border-r border-slate-200 text-center font-bold text-slate-900">
                              {isFirst ? (
                                <div className="flex flex-col items-center gap-0.5">
                                  <span>{block.khataNo}</span>
                                  {block.isNewlyAddedInDlr && (
                                    <span className="text-[8px] font-bold px-1 bg-purple-100 text-purple-800 rounded">
                                      New DLR
                                    </span>
                                  )}
                                  {block.isWeblandNotUsedInDlr && (
                                    <span className="text-[8px] font-bold px-1 bg-slate-100 text-slate-700 rounded">
                                      Webland Only
                                    </span>
                                  )}
                                </div>
                              ) : ''}
                            </td>

                            {/* Pattadar Name (Webland) */}
                            <td className="py-2 px-3 border-r border-slate-200 text-left text-slate-800">
                              {isFirst ? (
                                <div className="flex items-start justify-between gap-1">
                                  <span>{block.pattadarWebland || '---'}</span>
                                  {isNameMismatch && (
                                    <span className="shrink-0 text-[9px] font-bold px-1.5 py-0.2 bg-amber-100 text-amber-800 border border-amber-300 rounded" title="Pattadar name does not match DLR record">
                                      Name Diff
                                    </span>
                                  )}
                                </div>
                              ) : ''}
                            </td>

                            {/* Pattadar Name (DLR) */}
                            <td className="py-2 px-3 border-r border-slate-200 text-left text-slate-800">
                              {isFirst ? (
                                <div className="flex items-start justify-between gap-1">
                                  <span>{block.pattadarDlr || '---'}</span>
                                  {isNameMismatch && (
                                    <span className="shrink-0 text-[9px] font-bold px-1.5 py-0.2 bg-amber-100 text-amber-800 border border-amber-300 rounded" title="Pattadar name does not match Webland record">
                                      Name Diff
                                    </span>
                                  )}
                                </div>
                              ) : ''}
                            </td>

                            {/* Webland Sy.No */}
                            <td className="py-2 px-2.5 border-r border-slate-200 text-center text-slate-700 font-mono">
                              {row.weblandSurveyNo ? `'${row.weblandSurveyNo}'` : ''}
                            </td>

                            {/* Webland Sub-Div */}
                            <td className="py-2 px-2.5 border-r border-slate-200 text-center text-slate-700 font-mono">
                              {row.weblandSubdiv || ''}
                            </td>

                            {/* Webland Extent */}
                            <td className="py-2 px-2.5 border-r border-slate-200 text-right font-mono text-slate-800">
                              {typeof row.weblandExtent === 'number'
                                ? row.weblandExtent.toFixed(4)
                                : (row.weblandExtent || '')}
                            </td>

                            {/* Webland Classifi. */}
                            <td className="py-2 px-2.5 border-r border-slate-200 text-left text-slate-700">
                              {row.weblandClassification || ''}
                            </td>

                            {/* Correlated LN */}
                            <td className="py-2 px-3 border-r border-slate-200 text-left text-slate-700">
                              {row.correlatedLN || ''}
                            </td>

                            {/* DLR LPM */}
                            <td className="py-2 px-2.5 border-r border-slate-200 text-center font-bold text-red-600">
                              <div className="flex items-center justify-center gap-1">
                                <span>{row.dlrLpm || ''}</span>
                                {row.isDuplicateLpm && (
                                  <span className="text-[9px] font-normal px-1 py-0.2 bg-amber-100 text-amber-800 rounded border border-amber-300" title="Repeated LPM in Khata (Extent calculated once in total)">
                                    joint
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* DLR Sy.no */}
                            <td className="py-2 px-2.5 border-r border-slate-200 text-center text-slate-800 font-mono">
                              {row.dlrSurveyNo || ''}
                            </td>

                            {/* DLR Extent */}
                            <td className="py-2 px-2.5 border-r border-slate-200 text-right font-mono font-bold text-red-600">
                              {typeof row.dlrExtent === 'number'
                                ? row.dlrExtent.toFixed(4)
                                : (row.dlrExtent || '')}
                            </td>

                            {/* DLR Nature (Broad Category) */}
                            <td className="py-2 px-2.5 border-r border-slate-200 text-left text-slate-800 font-medium">
                              {row.dlrLandNatureBroad || ''}
                            </td>

                            {/* DLR Nature (Sub Category) */}
                            <td className="py-2 px-2.5 border-r border-slate-200 text-left text-slate-700">
                              {row.dlrLandNatureSub || ''}
                            </td>

                            {/* DLR Classifi. */}
                            <td className="py-2 px-2.5 border-r border-slate-200 text-left text-slate-700">
                              {row.dlrClassification || ''}
                            </td>

                            {/* Joint Cult. */}
                            <td className="py-2 px-2.5 border-r border-slate-200 text-center text-slate-600">
                              {row.dlrJointCult || ''}
                            </td>

                            {/* Nature of Land Use */}
                            <td className="py-2 px-2.5 border-r border-slate-200 text-left text-slate-700">
                              {row.dlrLandUse || ''}
                            </td>

                            {/* Variance Cell on individual row is blank per layout */}
                            <td className="py-2 px-2.5 border-r border-slate-200 text-right text-slate-300 font-mono">
                              {/* Blank */}
                            </td>

                            {/* % Variation Cell on individual row is blank per layout */}
                            <td className="py-2 px-2.5 border-r border-slate-200 text-right text-slate-300 font-mono">
                              {/* Blank */}
                            </td>

                            {/* Remarks Cell on individual row is blank per layout */}
                            <td className="py-2 px-2.5 text-center text-slate-300 font-mono">
                              {/* Blank */}
                            </td>
                          </tr>
                        );
                      })}

                      {/* Subtotal Row for this specific Khata */}
                      <tr className="bg-slate-100/90 font-black text-slate-900 border-b-2 border-slate-900">
                        {/* Spanning Total: label */}
                        <td colSpan={4} className="py-2.5 px-4 text-right tracking-wide font-extrabold text-slate-700 border-r border-slate-300">
                          Total :
                        </td>

                        {/* Blank Webland Sy.No */}
                        <td className="py-2.5 px-2.5 border-r border-slate-300 text-center font-bold text-slate-400">
                        </td>

                        {/* Blank Webland Sub-Div */}
                        <td className="py-2.5 px-2.5 border-r border-slate-300 text-center font-bold text-slate-400">
                        </td>

                        {/* Webland Total Extent */}
                        <td className="py-2.5 px-2.5 border-r border-slate-300 text-right font-mono text-sm font-black text-slate-900">
                          {block.weblandTotal.toFixed(4)}
                        </td>

                        {/* Blank Webland Classifi. */}
                        <td className="py-2.5 px-2.5 border-r border-slate-300 text-center text-slate-400">
                        </td>

                        {/* Blank Correlated LN */}
                        <td className="py-2.5 px-3 border-r border-slate-300 text-center text-slate-400">
                        </td>

                        {/* Blank DLR LPM */}
                        <td className="py-2.5 px-2.5 border-r border-slate-300 text-center text-slate-400">
                        </td>

                        {/* Blank DLR Sy.no */}
                        <td className="py-2.5 px-2.5 border-r border-slate-300 text-center text-slate-400">
                        </td>

                        {/* DLR Total Extent */}
                        <td className="py-2.5 px-2.5 border-r border-slate-300 text-right font-mono text-sm font-black text-slate-900">
                          {block.dlrTotal.toFixed(4)}
                        </td>

                        {/* Variance column in Nature position */}
                        <td colSpan={5} className={`py-2.5 px-3 border-r border-slate-300 text-right font-mono font-black text-xs ${diffColor}`}>
                          <div className="flex items-center justify-end gap-2">
                            <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                              Diff:
                            </span>
                            <span>
                              {block.variance === 0 
                                ? '0.0000' 
                                : (block.variance > 0 ? `+${block.variance.toFixed(4)}` : block.variance.toFixed(4))}
                            </span>
                          </div>
                        </td>

                        {/* Direct Variance (Ac) Column */}
                        <td className={`py-2.5 px-2.5 border-r border-slate-300 text-right font-mono font-bold text-xs ${diffColor}`}>
                          {block.variance === 0 ? '0.0000' : (block.variance > 0 ? `+${block.variance.toFixed(4)}` : block.variance.toFixed(4))}
                        </td>

                        {/* Percentage of Variation Column */}
                        <td className="py-2.5 px-3 border-r border-slate-300 text-right font-mono font-black text-slate-900 text-xs">
                          <span className={`inline-block px-2 py-0.5 rounded ${
                            Math.abs(block.percentageVariation) > 5.0
                              ? 'bg-rose-100 text-rose-800'
                              : isMatch
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-200/80 text-slate-800'
                          }`}>
                            {pctFormatted}
                          </span>
                        </td>

                        {/* Remarks Column */}
                        <td className="py-2.5 px-3 text-center text-xs font-bold">
                          <span className={`inline-flex items-center justify-center px-2.5 py-1 rounded-md text-[10px] font-black uppercase tracking-wider ${
                            Math.abs(block.percentageVariation) > 5.0
                              ? 'bg-rose-100 text-rose-800 border border-rose-300'
                              : 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                          }`}>
                            {block.remarks}
                          </span>
                        </td>
                      </tr>
                    </React.Fragment>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={20} className="py-12 text-center text-slate-400">
                    <div className="max-w-xs mx-auto space-y-2">
                      <Search className="w-6 h-6 mx-auto text-slate-300" />
                      <div className="text-sm font-semibold text-slate-600">No matching Khata records found</div>
                      <div className="text-xs text-slate-400">Try adjusting your search keyword or active filter chips</div>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>

            {/* Grand Total Footer for all Khatas */}
            {filteredBlocks.length > 0 && (
              <tfoot>
                <tr className="bg-slate-900 text-white font-black text-xs border-t-2 border-slate-950">
                  <td colSpan={4} className="py-3 px-4 text-right uppercase tracking-wider text-slate-300 border-r border-slate-700">
                    Village Grand Total ({filteredBlocks.length} Khatas):
                  </td>
                  <td className="py-3 px-2.5 border-r border-slate-700 text-center text-slate-500"></td>
                  <td className="py-3 px-2.5 border-r border-slate-700 text-center text-slate-500"></td>
                  <td className="py-3 px-2.5 border-r border-slate-700 text-right font-mono text-emerald-400">
                    {filteredTotals.sumW.toFixed(4)}
                  </td>
                  <td className="py-3 px-2.5 border-r border-slate-700 text-center text-slate-500"></td>
                  <td className="py-3 px-3 border-r border-slate-700 text-center text-slate-500"></td>
                  <td className="py-3 px-2.5 border-r border-slate-700 text-center text-slate-500"></td>
                  <td className="py-3 px-2.5 border-r border-slate-700 text-center text-slate-500"></td>
                  <td className="py-3 px-2.5 border-r border-slate-700 text-right font-mono text-emerald-400" title="Duplicate LPMs excluded (counted once)">
                    {filteredTotals.sumD.toFixed(4)}
                  </td>
                  <td colSpan={5} className="py-3 px-3 border-r border-slate-700 text-right font-mono text-cyan-300">
                    {filteredTotals.diff === 0 
                      ? '0.0000 Ac' 
                      : (filteredTotals.diff > 0 ? `+${filteredTotals.diff.toFixed(4)} Ac` : `${filteredTotals.diff.toFixed(4)} Ac`)}
                  </td>
                  <td className="py-3 px-2.5 border-r border-slate-700 text-right font-mono text-cyan-300">
                    {filteredTotals.diff === 0 
                      ? '0.0000' 
                      : (filteredTotals.diff > 0 ? `+${filteredTotals.diff.toFixed(4)}` : `${filteredTotals.diff.toFixed(4)}`)}
                  </td>
                  <td className="py-3 px-3 border-r border-slate-700 text-right font-mono text-amber-300">
                    {`(${filteredTotals.pct >= 0 ? '+' : ''}${filteredTotals.pct.toFixed(2)}%)`}
                  </td>
                  <td className="py-3 px-3 text-center font-bold">
                    <span className={`inline-flex items-center justify-center px-2.5 py-1 rounded-md text-[10px] font-black uppercase tracking-wider ${
                      filteredTotals.isBeyond
                        ? 'bg-rose-900/80 text-rose-200 border border-rose-600'
                        : 'bg-emerald-900/80 text-emerald-200 border border-emerald-600'
                    }`}>
                      {filteredTotals.isBeyond ? 'Beyond Allowance (>5% variation)' : 'Within Allowance (<5% variation)'}
                    </span>
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        {/* Pagination Navigation Footer */}
        {totalPages > 1 && (
          <div className="bg-slate-50 px-4 py-3 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
            <div>
              Showing page <strong className="text-slate-800">{currentPage}</strong> of <strong className="text-slate-800">{totalPages}</strong> ({filteredBlocks.length} total Khatas)
            </div>

            <div className="flex items-center space-x-1.5">
              <button
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <div className="flex items-center space-x-1">
                {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                  let pageNum: number;
                  if (totalPages <= 5) {
                    pageNum = i + 1;
                  } else if (currentPage <= 3) {
                    pageNum = i + 1;
                  } else if (currentPage >= totalPages - 2) {
                    pageNum = totalPages - 4 + i;
                  } else {
                    pageNum = currentPage - 2 + i;
                  }

                  return (
                    <button
                      key={pageNum}
                      onClick={() => setCurrentPage(pageNum)}
                      className={`w-7 h-7 rounded-lg text-xs font-bold transition cursor-pointer ${
                        currentPage === pageNum
                          ? 'bg-slate-900 text-white'
                          : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {pageNum}
                    </button>
                  );
                })}
              </div>

              <button
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Modal / Slide-out: Pattadar Name NOT Matched Khata Numbers List */}
      {showMismatchModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[85vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="px-6 py-4 bg-amber-50 border-b border-amber-200/80 flex items-center justify-between">
              <div className="flex items-center space-x-3">
                <span className="p-2 bg-amber-100 text-amber-800 rounded-xl">
                  <UserX className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    Pattadar Name NOT Matched Khata Numbers
                  </h3>
                  <p className="text-xs text-amber-900 font-medium">
                    {mismatchedNameBlocks.length} Khata accounts with differing Pattadar names between Webland (Adangal) and DLR
                  </p>
                </div>
              </div>
              <div className="flex items-center space-x-2">
                <button
                  onClick={handleExportMismatchedCSV}
                  className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-white hover:bg-amber-100 text-amber-900 rounded-lg text-xs font-bold border border-amber-300 transition cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export List (CSV)</span>
                </button>
                <button
                  onClick={() => setShowMismatchModal(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-200/60 transition cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal Body Table */}
            <div className="overflow-y-auto p-4">
              {mismatchedNameBlocks.length > 0 ? (
                <table className="w-full text-xs border-collapse border border-slate-200 rounded-xl overflow-hidden">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200 text-left">
                      <th className="py-2.5 px-3 text-center w-12 border-r border-slate-200">S.No</th>
                      <th className="py-2.5 px-3 text-center w-20 border-r border-slate-200">Khata No</th>
                      <th className="py-2.5 px-3 border-r border-slate-200">Pattadar in Webland (Adangal)</th>
                      <th className="py-2.5 px-3 border-r border-slate-200">Pattadar in DLR</th>
                      <th className="py-2.5 px-3 text-right border-r border-slate-200 w-24">Webland (Ac)</th>
                      <th className="py-2.5 px-3 text-right border-r border-slate-200 w-24">DLR (Ac)</th>
                      <th className="py-2.5 px-3 text-right border-r border-slate-200 w-24">Diff (Ac)</th>
                      <th className="py-2.5 px-3 text-center w-24">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {mismatchedNameBlocks.map((b, idx) => {
                      const isMatch = Math.abs(b.variance) < 0.0001;
                      return (
                        <tr key={b.khataNo} className="hover:bg-amber-50/40 transition">
                          <td className="py-2.5 px-3 text-center font-bold text-slate-500 border-r border-slate-200">
                            {idx + 1}
                          </td>
                          <td className="py-2.5 px-3 text-center font-black text-slate-900 border-r border-slate-200">
                            {b.khataNo}
                          </td>
                          <td className="py-2.5 px-3 text-slate-800 font-medium border-r border-slate-200">
                            {b.pattadarWebland || <span className="text-slate-400 italic">Empty in Webland</span>}
                          </td>
                          <td className="py-2.5 px-3 text-slate-800 font-medium border-r border-slate-200">
                            {b.pattadarDlr || <span className="text-slate-400 italic">Empty in DLR</span>}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-800 border-r border-slate-200">
                            {b.weblandTotal.toFixed(4)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-800 border-r border-slate-200">
                            {b.dlrTotal.toFixed(4)}
                          </td>
                          <td className={`py-2.5 px-3 text-right font-mono font-bold border-r border-slate-200 ${
                            isMatch ? 'text-slate-600' : (b.variance < 0 ? 'text-cyan-700' : 'text-emerald-700')
                          }`}>
                            {b.variance === 0 ? '0.0000' : (b.variance > 0 ? `+${b.variance.toFixed(4)}` : b.variance.toFixed(4))}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <button
                              onClick={() => {
                                setSearchTerm(b.khataNo);
                                setFilterType('ALL');
                                setCurrentPage(1);
                                setShowMismatchModal(false);
                              }}
                              className="inline-flex items-center space-x-1 px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded-md text-[11px] font-bold transition cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              <span>View</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                <div className="py-12 text-center text-slate-400">
                  <UserCheck className="w-10 h-10 mx-auto text-emerald-500 mb-2" />
                  <div className="text-sm font-bold text-slate-800">No Pattadar Name Mismatches!</div>
                  <div className="text-xs text-slate-500">All Pattadar names in Webland match their respective DLR accounts.</div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
              <span>Showing {mismatchedNameBlocks.length} mismatched accounts</span>
              <button
                onClick={() => setShowMismatchModal(false)}
                className="px-4 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold rounded-lg transition cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

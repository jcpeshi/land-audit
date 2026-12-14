import React, { useState, useMemo, useEffect, useRef } from 'react';
import { 
  FileSpreadsheet, 
  Search, 
  Download, 
  Brain, 
  Sparkles, 
  HelpCircle, 
  CheckCircle, 
  AlertTriangle, 
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  BookOpen,
  Info,
  RefreshCw,
  Copy,
  Layers,
  ChevronRight,
  Filter,
  CloudUpload,
  MapPin,
  Highlighter,
  Eraser
} from 'lucide-react';
import { LandRecord, ReconciledRecord, DiscrepancySummary } from '../types';
import { RuleViolation } from '../utils/reconciler';
import { generateAll30Reports, ReportSheet } from '../utils/reportGenerator';
import { exportToCSV, exportMultiSheetWorkbook } from '../utils/excelParser';


// ---------- Column filters & highlight helpers ----------
const HL_COLORS: { name: string; hex: string }[] = [
  { name: 'Yellow', hex: '#FFFF00' },
  { name: 'Green', hex: '#92D050' },
  { name: 'Orange', hex: '#FFC000' },
  { name: 'Red', hex: '#FF7C80' },
  { name: 'Cyan', hex: '#00E5FF' },
  { name: 'Purple', hex: '#CBA3FF' },
];
const HL_STORAGE_KEY = 'lda-sheet-highlights-v1';
type HighlightMap = Record<string, Record<string, string>>; // sheetId -> `${rowSig}|${header|*}` -> #rrggbb

/** Text a cell shows (used for filter lists and for matching filter selections). */
function cellText(row: any, h: string): string {
  let v = row?.[h];
  if (typeof v === 'string' && v.startsWith('=')) v = v.includes('||') ? v.split('||')[1] : '';
  if (v === undefined || v === null || v === '') return '(Blanks)';
  if (typeof v === 'number') {
    if (Number.isInteger(v)) return v.toString();
    return v.toFixed(3).replace(/\.?0+$/, '');
  }
  return String(v);
}

/** Stable identity of a row (survives report regeneration) - 53-bit string hash of all header values. */
function rowSig(row: any, headers: string[]): string {
  let str = '';
  for (const h of headers) str += String(row?.[h] ?? '') + '\u0001';
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

function loadHighlights(): HighlightMap {
  try { return JSON.parse(localStorage.getItem(HL_STORAGE_KEY) || '{}') || {}; } catch { return {}; }
}
function saveHighlights(m: HighlightMap) {
  try { localStorage.setItem(HL_STORAGE_KEY, JSON.stringify(m)); } catch { /* storage unavailable */ }
}

interface All30SheetsViewerProps {
  records: LandRecord[];
  reconciled: ReconciledRecord[];
  violations: RuleViolation[];
  summary: DiscrepancySummary;
  vba1Reconciled: ReconciledRecord[];
  precomputedSheets?: ReportSheet[];
  districtName?: string;
  mandalName?: string;
  villageName?: string;
  onSaveToDrive?: () => void;
  isDriveUploading?: boolean;
}

export default function All30SheetsViewer({
  records,
  reconciled,
  violations,
  summary,
  vba1Reconciled,
  precomputedSheets,
  districtName,
  mandalName,
  villageName,
  onSaveToDrive,
  isDriveUploading = false
}: All30SheetsViewerProps) {
  // Use precomputed sheets if available, otherwise generate
  const sheets: ReportSheet[] = useMemo(() => {
    if (precomputedSheets && precomputedSheets.length > 0) {
      return precomputedSheets;
    }
    return generateAll30Reports(records, reconciled, violations, summary, vba1Reconciled);
  }, [precomputedSheets, records, reconciled, violations, summary, vba1Reconciled]);

  const [selectedSheetId, setSelectedSheetId] = useState<string>('S02_RECON_REPORT');
  const [showFormulas, setShowFormulas] = useState<boolean>(false);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [sheetSearchTerm, setSheetSearchTerm] = useState<string>('');
  const [activeCategory, setActiveCategory] = useState<string>('ALL');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [rowsPerPage, setRowsPerPage] = useState<number>(10);
  const [isExporting, setIsExporting] = useState<boolean>(false);

  // Column sorting state
  const [sortColumn, setSortColumn] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  // Excel-style column filters: sheetId -> header -> allowed values
  const [colFilters, setColFilters] = useState<Record<string, Record<string, string[]>>>({});
  const [filterPopup, setFilterPopup] = useState<{ header: string; x: number; y: number } | null>(null);
  const [filterSearch, setFilterSearch] = useState<string>('');
  const [pendingSel, setPendingSel] = useState<Set<string>>(new Set());

  // Highlighting (kept in this browser, and written into the exported .xlsx as real cell fills)
  const [highlights, setHighlights] = useState<HighlightMap>(() => loadHighlights());
  const [paintColor, setPaintColor] = useState<string | null>(null); // null = paint mode off, '' = eraser
  const [paintScope, setPaintScope] = useState<'cell' | 'row'>('cell');
  const hlSaveTimer = useRef<any>(null);
  useEffect(() => {
    clearTimeout(hlSaveTimer.current);
    hlSaveTimer.current = setTimeout(() => saveHighlights(highlights), 400);
    return () => clearTimeout(hlSaveTimer.current);
  }, [highlights]);

  // AI Tool Box States
  const [aiAnalysis, setAiAnalysis] = useState<string>('');
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [aiError, setAiError] = useState<string>('');

  const currentSheet = useMemo(() => {
    return sheets.find(s => s.id === selectedSheetId) || sheets[0];
  }, [sheets, selectedSheetId]);

  // Filter sheets in sidebar
  const filteredSheets = useMemo(() => {
    return sheets.filter(sh => {
      // Category filter
      if (activeCategory === 'RECON') {
        const is23 = sh.id.includes('23A') || sh.id.includes('23B') || sh.name.includes('23(');
        const num = parseInt(sh.name.slice(0, 2), 10);
        if (!is23 && num > 5) return false;
      } else if (activeCategory === 'RULES') {
        const isRule = sh.name.includes('Rule') || sh.name.includes('VRO');
        if (!isRule) return false;
      } else if (activeCategory === 'PIVOTS') {
        const isPivot = sh.name.includes('Pivot') || sh.name.includes('Gaps') || sh.name.includes('Joint');
        if (!isPivot) return false;
      } else if (activeCategory === 'LAND') {
        const isLand = sh.name.includes('Land') && !sh.name.includes('Pivot') && !sh.name.includes('Rule');
        if (!isLand) return false;
      } else if (activeCategory === 'MASTER') {
        if (!sh.name.includes('DLR_Report') && !sh.name.includes('Pahani_Result')) return false;
      }

      // Search term
      if (!sheetSearchTerm.trim()) return true;
      const lower = sheetSearchTerm.toLowerCase();
      return (
        sh.name.toLowerCase().includes(lower) || 
        sh.id.toLowerCase().includes(lower) ||
        (sh.title && sh.title.toLowerCase().includes(lower)) ||
        (sh.subtitle && sh.subtitle.toLowerCase().includes(lower)) ||
        (sh.description && sh.description.toLowerCase().includes(lower))
      );
    });
  }, [sheets, activeCategory, sheetSearchTerm]);

  // Handle column header click for sorting
  const handleSort = (columnKey: string) => {
    if (sortColumn === columnKey) {
      if (sortDirection === 'asc') {
        setSortDirection('desc');
      } else {
        setSortColumn(null);
        setSortDirection('asc');
      }
    } else {
      setSortColumn(columnKey);
      setSortDirection('asc');
    }
  };

  // Search logic and column sort
  const filteredData = useMemo(() => {
    let list = currentSheet.data;

    // 0. Column filters (Excel-style value lists)
    const activeFilters = Object.entries(colFilters[currentSheet.id] || {});
    if (activeFilters.length > 0) {
      const checks = activeFilters.map(([h, vals]) => [h, new Set(vals as string[])] as [string, Set<string>]);
      list = list.filter(row => !row._isTotalRow && !row._isGrandTotalRow && checks.every(([h, set]) => set.has(cellText(row, h))));
    }
    
    // 1. Text Search
    if (searchTerm.trim()) {
      const lowerSearch = searchTerm.toLowerCase();
      list = list.filter(row => {
        return Object.values(row).some(val => 
          String(val || '').toLowerCase().includes(lowerSearch)
        );
      });
    }

    // 2. Column Sorting
    if (sortColumn) {
      const totalRows = list.filter(r => r._isTotalRow || r._isGrandTotalRow);
      const standardRows = list.filter(r => !r._isTotalRow && !r._isGrandTotalRow);

      standardRows.sort((a, b) => {
        let valA = a[sortColumn];
        let valB = b[sortColumn];

        if (typeof valA === 'string' && valA.includes('||')) valA = valA.split('||')[1];
        if (typeof valB === 'string' && valB.includes('||')) valB = valB.split('||')[1];

        // Safe numeric parsing for sorting
        const numA = typeof valA === 'number' ? valA : parseFloat(String(valA || '').replace(/[^\d.-]/g, ''));
        const numB = typeof valB === 'number' ? valB : parseFloat(String(valB || '').replace(/[^\d.-]/g, ''));

        let cmp = 0;
        if (!isNaN(numA) && !isNaN(numB) && String(valA || '').match(/\d/) && String(valB || '').match(/\d/)) {
          cmp = numA - numB;
        } else {
          cmp = String(valA || '').localeCompare(String(valB || ''), undefined, { numeric: true, sensitivity: 'base' });
        }

        return sortDirection === 'asc' ? cmp : -cmp;
      });

      return [...standardRows, ...totalRows];
    }

    return list;
  }, [currentSheet, searchTerm, sortColumn, sortDirection, colFilters]);

  // Pagination
  const paginatedData = useMemo(() => {
    const start = (currentPage - 1) * rowsPerPage;
    return filteredData.slice(start, start + rowsPerPage);
  }, [filteredData, currentPage, rowsPerPage]);

  const totalPages = Math.ceil(filteredData.length / rowsPerPage);

  // ----- Column filter handlers -----
  const sheetFilters = colFilters[currentSheet.id] || {};
  const activeFilterCount = Object.keys(sheetFilters).length;

  // Distinct values of the column whose filter list is open (computed only while the list is open)
  const filterValues = useMemo(() => {
    if (!filterPopup) return [] as { v: string; n: number }[];
    const counts = new Map<string, number>();
    for (const row of currentSheet.data) {
      if (row._isTotalRow || row._isGrandTotalRow) continue;
      const t = cellText(row, filterPopup.header);
      counts.set(t, (counts.get(t) || 0) + 1);
    }
    const arr = Array.from(counts, ([v, n]) => ({ v, n }));
    arr.sort((a, b) => {
      const na = parseFloat(a.v), nb = parseFloat(b.v);
      if (!isNaN(na) && !isNaN(nb) && /^[-\d.]+$/.test(a.v) && /^[-\d.]+$/.test(b.v)) return na - nb;
      return a.v.localeCompare(b.v, undefined, { numeric: true, sensitivity: 'base' });
    });
    return arr;
  }, [filterPopup, currentSheet]);

  const visibleFilterValues = useMemo(() => {
    const q = filterSearch.trim().toLowerCase();
    return q ? filterValues.filter(x => x.v.toLowerCase().includes(q)) : filterValues;
  }, [filterValues, filterSearch]);

  const openFilter = (e: React.MouseEvent, header: string) => {
    e.stopPropagation();
    if (filterPopup?.header === header) { setFilterPopup(null); return; }
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const existing = (colFilters[currentSheet.id] || {})[header];
    setFilterSearch('');
    // selection is initialised once the value list exists (see effect below)
    setPendingSel(existing ? new Set(existing) : new Set(['__ALL__']));
    setFilterPopup({ header, x: Math.max(8, Math.min(rect.left, window.innerWidth - 300)), y: rect.bottom + 4 });
  };

  useEffect(() => {
    // Expand the '__ALL__' marker into the real value list the first time it is known
    if (filterPopup && pendingSel.has('__ALL__')) setPendingSel(new Set(filterValues.map(x => x.v)));
  }, [filterPopup, filterValues]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setFilterPopup(null); }, [selectedSheetId]);

  const applyFilter = () => {
    if (!filterPopup) return;
    const h = filterPopup.header;
    const all = filterValues.length;
    setColFilters(prev => {
      const sheetF = { ...(prev[currentSheet.id] || {}) };
      if (pendingSel.size >= all) delete sheetF[h]; else sheetF[h] = Array.from(pendingSel);
      return { ...prev, [currentSheet.id]: sheetF };
    });
    setCurrentPage(1);
    setFilterPopup(null);
  };
  const clearAllFilters = () => {
    setColFilters(prev => ({ ...prev, [currentSheet.id]: {} }));
    setCurrentPage(1);
  };

  // ----- Highlight handlers -----
  const sheetHl = highlights[currentSheet.id] || {};
  const highlightCount = Object.keys(sheetHl).length;
  const paintCell = (row: any, header: string) => {
    if (paintColor === null) return;
    const sig = rowSig(row, currentSheet.headers);
    const key = `${sig}|${paintScope === 'row' ? '*' : header}`;
    setHighlights(prev => {
      const sheetMap = { ...(prev[currentSheet.id] || {}) };
      if (paintColor === '') {
        // eraser: remove the cell mark and any row mark
        delete sheetMap[`${sig}|${header}`]; delete sheetMap[`${sig}|*`];
      } else if (sheetMap[key] === paintColor) {
        delete sheetMap[key]; // same colour again = toggle off
      } else {
        sheetMap[key] = paintColor;
      }
      return { ...prev, [currentSheet.id]: sheetMap };
    });
  };
  const clearSheetHighlights = () => setHighlights(prev => ({ ...prev, [currentSheet.id]: {} }));

  /** Highlights of one sheet converted to {rowIndex|header: colour} for the rows being exported */
  const buildExportHighlights = (sheetId: string, headers: string[], rows: any[]): Record<string, string> | undefined => {
    const map = highlights[sheetId];
    if (!map || Object.keys(map).length === 0) return undefined;
    const out: Record<string, string> = {};
    rows.forEach((row, idx) => {
      const sig = rowSig(row, headers);
      const rowColor = map[`${sig}|*`];
      if (rowColor) out[`${idx}|*`] = rowColor;
      for (const h of headers) { const c = map[`${sig}|${h}`]; if (c) out[`${idx}|${h}`] = c; }
    });
    return Object.keys(out).length > 0 ? out : undefined;
  };

  const locationPrefix = useMemo(() => {
    return [districtName, mandalName, villageName]
      .filter(Boolean)
      .map(s => String(s || '').trim().replace(/[\s/\\:]+/g, '_'))
      .join('_');
  }, [districtName, mandalName, villageName]);

  const handleExportSingle = () => {
    const sheetSafe = currentSheet.name.replace(/[\s/\\:]+/g, '_');
    const fileName = locationPrefix ? `${locationPrefix}_${sheetSafe}` : sheetSafe;
    exportToCSV(filteredData, fileName);
  };

  // Current sheet as .xlsx exactly as shown now (active column filters + search + sort) with highlights and filter buttons
  const handleExportSheetXlsx = async () => {
    const sheetSafe = currentSheet.name.replace(/[\s/\\:]+/g, '_');
    const fileName = locationPrefix ? `${locationPrefix}_${sheetSafe}` : sheetSafe;
    const rows = filteredData;
    try {
      await exportMultiSheetWorkbook([{
        name: currentSheet.name,
        headers: currentSheet.headers,
        data: rows,
        title: currentSheet.title,
        subtitle: currentSheet.subtitle,
        columnNumbers: currentSheet.columnNumbers,
        excelSheetName: currentSheet.excelSheetName,
        highlights: buildExportHighlights(currentSheet.id, currentSheet.headers, rows),
        autoFilter: true
      }], fileName);
    } catch (err) { console.error('Sheet export error:', err); }
  };

  const handleExportAll = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const baseName = `Village_Comprehensive_${sheets.length}_Sheet_Land_Audit`;
      const fileName = locationPrefix ? `${locationPrefix}_${baseName}` : baseName;
      await exportMultiSheetWorkbook(
        sheets.map(sh => ({
          name: sh.name,
          headers: sh.headers,
          data: sh.data,
          title: sh.title,
          subtitle: sh.subtitle,
          columnNumbers: sh.columnNumbers,
          excelSheetName: sh.excelSheetName,
          highlights: buildExportHighlights(sh.id, sh.headers, sh.data),
          autoFilter: true
        })),
        fileName
      );
    } catch (err: any) {
      console.error('Export error:', err);
    } finally {
      setIsExporting(false);
    }
  };

  // AI Tool Box Audit Trigger
  const triggerAiAuditForSheet = async () => {
    setAiLoading(true);
    setAiError('');
    setAiAnalysis('');

    try {
      // Pick top 20 sample rows to explain to AI to prevent token overflow
      const dataSample = currentSheet.data.slice(0, 20);

      const response = await fetch('/api/audit-summary', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          stats: summary,
          sheetName: currentSheet.name,
          sheetDescription: currentSheet.description,
          discrepancies: dataSample,
          violations: violations.slice(0, 10),
          isSingleSheetAudit: true
        }),
      });

      if (!response.ok) {
        throw new Error('AI Auditor service returned an error.');
      }

      const resData = await response.json();
      setAiAnalysis(resData.report || 'No audit findings reported.');
    } catch (err: any) {
      console.error(err);
      setAiError(err.message || 'Failed to analyze this sheet.');
    } finally {
      setAiLoading(false);
    }
  };

  const parseInlineBold = (text: string) => {
    const parts = text.split(/\*\*([^*]+)\*\*/g);
    return parts.map((part, i) => {
      if (i % 2 === 1) {
        return <strong key={i} className="font-bold text-slate-800">{part}</strong>;
      }
      return part;
    });
  };

  const renderAiMarkdown = (text: string) => {
    return text.split('\n').map((line, idx) => {
      let trimmed = line.trim();
      if (trimmed.startsWith('### ')) {
        return <h5 key={idx} className="text-xs font-bold text-emerald-800 mt-3 mb-1">{trimmed.replace('### ', '')}</h5>;
      }
      if (trimmed.startsWith('## ')) {
        return <h4 key={idx} className="text-sm font-extrabold text-slate-900 border-b border-slate-100 pb-0.5 mt-4 mb-2">{trimmed.replace('## ', '')}</h4>;
      }
      if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
        return (
          <ul key={idx} className="list-disc list-inside text-[11px] text-slate-600 space-y-1 my-0.5">
            <li>{parseInlineBold(trimmed.substring(2))}</li>
          </ul>
        );
      }
      if (trimmed.length === 0) return <div key={idx} className="h-1" />;
      return <p key={idx} className="text-[11px] text-slate-600 leading-relaxed my-1">{parseInlineBold(line)}</p>;
    });
  };

  return (
    <div className="space-y-6">
      {/* Top Banner and Workbook Export action */}
      <div className="bg-white rounded-3xl border border-slate-100 shadow-sm p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="space-y-1">
          <div className="flex items-center space-x-2">
            <span className="p-1.5 rounded-lg bg-emerald-50 text-emerald-600">
              <FileSpreadsheet className="w-5 h-5" />
            </span>
            <h3 className="text-lg font-black text-slate-800">
              Complete Land Audit Sheets Explorer ({sheets.length} Sheets)
            </h3>
          </div>
          <p className="text-xs text-slate-500 max-w-2xl leading-relaxed">
            Consolidates all {sheets.length} Excel reports and pivots sequentially sorted (01 to {sheets.length}) with number-wise data organization. Click any column header to sort number-wise or alphabetically.
          </p>
          {(districtName || mandalName || villageName) && (
            <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-semibold text-slate-600">
              <span className="inline-flex items-center gap-1 text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200/60">
                <MapPin className="w-3 h-3 text-emerald-600" />
                District: <strong>{districtName || '---'}</strong>
              </span>
              <span className="inline-flex items-center gap-1 text-slate-700 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                Mandal: <strong>{mandalName || '---'}</strong>
              </span>
              <span className="inline-flex items-center gap-1 text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                Village: <strong>{villageName || '---'}</strong>
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">

          <button
            onClick={handleExportAll}
            disabled={isExporting}
            className={`inline-flex items-center justify-center space-x-2 px-5 py-3 rounded-xl text-xs font-bold transition shadow-md shrink-0 ${
              isExporting 
                ? 'bg-slate-700 text-slate-300 cursor-not-allowed' 
                : 'bg-slate-900 hover:bg-slate-800 text-white cursor-pointer'
            }`}
          >
            {isExporting ? (
              <>
                <RefreshCw className="w-4 h-4 text-emerald-400 animate-spin" />
                <span>Exporting {sheets.length} Sheets (Auto-fitting)...</span>
              </>
            ) : (
              <>
                <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                <span>Export Multi-Sheet Workbook (.xlsx)</span>
              </>
            )}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Sidebar Selector list */}
        <div className="lg:col-span-3 xl:col-span-2 bg-white rounded-2xl border border-slate-100 shadow-sm p-3.5 space-y-3">
          <div className="border-b border-slate-100 pb-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-extrabold text-slate-400 uppercase tracking-wider">
                Audit Sheets ({filteredSheets.length} / {sheets.length})
              </h4>
              <span className="text-[10px] bg-emerald-50 text-emerald-700 font-bold px-2 py-0.5 rounded-full">
                Numbered 01-{sheets.length}
              </span>
            </div>

            {/* Quick search sheet */}
            <div className="relative">
              <Search className="absolute left-2.5 top-2 w-3.5 h-3.5 text-slate-400" />
              <input
                type="text"
                placeholder="Find sheet (e.g. 02, Patta, Govt)..."
                value={sheetSearchTerm}
                onChange={(e) => setSheetSearchTerm(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 focus:border-emerald-500 focus:bg-white focus:outline-none rounded-lg text-xs placeholder:text-slate-400 text-slate-700 shadow-2xs"
              />
            </div>

            {/* Quick Category Filter Pills */}
            <div className="flex flex-wrap gap-1 pt-1">
              {[
                { id: 'ALL', label: 'All' },
                { id: 'RECON', label: 'Recon & Freehold' },
                { id: 'PIVOTS', label: 'Pivots' },
                { id: 'LAND', label: 'Land Types' },
                { id: 'RULES', label: 'VRO Rules' },
                { id: 'MASTER', label: 'Master' },
              ].map(cat => (
                <button
                  key={cat.id}
                  onClick={() => setActiveCategory(cat.id)}
                  className={`text-[10px] px-2 py-0.5 rounded-md font-semibold transition cursor-pointer ${
                    activeCategory === cat.id
                      ? 'bg-slate-900 text-white shadow-2xs'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1 max-h-[70vh] overflow-y-auto pr-1">
            {filteredSheets.map((sh) => {
              const isSelected = sh.id === selectedSheetId;
              const globalIndex = sheets.findIndex(s => s.id === sh.id) + 1;
              const numPadded = sh.displayBadge || String(globalIndex).padStart(2, '0');

              return (
                <button
                  key={sh.id}
                  onClick={() => {
                    setSelectedSheetId(sh.id);
                    setSearchTerm('');
                    setCurrentPage(1);
                    setSortColumn(null);
                    setSortDirection('asc');
                    setAiAnalysis('');
                    setAiError('');
                  }}
                  className={`w-full text-left px-2.5 py-2 rounded-xl text-xs transition flex items-center justify-between group cursor-pointer ${
                    isSelected 
                      ? 'bg-emerald-600 text-white font-bold shadow-xs' 
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <div className="flex items-center space-x-2 truncate min-w-0">
                    <span className={`font-mono text-[10px] min-w-6 text-center px-1.5 py-0.5 rounded font-bold shrink-0 ${
                      isSelected ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-600'
                    }`}>
                      {numPadded}
                    </span>
                    <div className="truncate min-w-0">
                      <span className="truncate block font-semibold">{sh.name}</span>
                      {sh.subtitle && (
                        <span className={`text-[10px] truncate block ${isSelected ? 'text-emerald-100' : 'text-slate-400'}`}>
                          {sh.subtitle}
                        </span>
                      )}
                    </div>
                  </div>
                  <ChevronRight className={`w-3.5 h-3.5 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity ${
                    isSelected ? 'text-white' : 'text-slate-400'
                  }`} />
                </button>
              );
            })}
          </div>
        </div>

        {/* Dynamic Table & AI Audit Tool Box */}
        <div className="lg:col-span-9 xl:col-span-10 min-w-0 w-full space-y-6">
          {/* Main Table area */}
          <div className="w-full min-w-0 bg-white rounded-2xl border border-slate-100 shadow-sm p-5 space-y-4">
            {/* Sheet Info */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <span className="text-[10px] uppercase font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded">
                  Sheet {sheets.findIndex(s => s.id === selectedSheetId) + 1} of {sheets.length}
                </span>
                <h4 className="text-md font-bold text-slate-800 mt-1 flex items-center gap-1.5">
                  {currentSheet.name}
                </h4>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  {currentSheet.description}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowFormulas(!showFormulas)}
                  className={`inline-flex items-center justify-center space-x-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer border ${
                    showFormulas 
                      ? 'bg-amber-600 border-amber-600 hover:bg-amber-700 text-white shadow-xs' 
                      : 'bg-amber-50 border-amber-100 hover:bg-amber-100 text-amber-700'
                  }`}
                  title="Toggle display of raw Excel/VBA formulas used in this sheet, matching the Excel workbook logic."
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{showFormulas ? 'Hide Formulas' : 'Show Formulas'}</span>
                </button>

                <button
                  onClick={handleExportSingle}
                  className="inline-flex items-center justify-center space-x-1.5 px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>CSV</span>
                </button>
                <button
                  onClick={handleExportSheetXlsx}
                  className="inline-flex items-center justify-center space-x-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition cursor-pointer"
                  title="Export this sheet as .xlsx with the current filters, highlights and Excel filter buttons"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                  <span>This sheet (.xlsx)</span>
                </button>
              </div>
            </div>

            {/* Controls */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/50 p-2.5 rounded-xl border border-slate-100">
              <div className="relative flex-1 max-w-md">
                <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  placeholder={`Search in ${currentSheet.name}...`}
                  value={searchTerm}
                  onChange={(e) => { setSearchTerm(e.target.value); setCurrentPage(1); }}
                  className="w-full pl-9 pr-4 py-1.5 bg-white border border-slate-200 focus:border-emerald-500 focus:outline-none rounded-lg text-xs placeholder:text-slate-400 text-slate-700 shadow-xs"
                />
              </div>

              <div className="flex items-center gap-3 text-xs text-slate-500 font-medium">
                {sortColumn && (
                  <button
                    onClick={() => { setSortColumn(null); setSortDirection('asc'); }}
                    className="text-[11px] text-emerald-700 hover:underline flex items-center gap-1 cursor-pointer bg-emerald-50 px-2 py-0.5 rounded"
                  >
                    <span>Sorted by <strong>{sortColumn}</strong> ({sortDirection.toUpperCase()})</span>
                    <span className="font-bold">&times; Reset</span>
                  </button>
                )}
                {activeFilterCount > 0 && (
                  <button
                    onClick={clearAllFilters}
                    className="text-[11px] text-indigo-700 hover:underline flex items-center gap-1 cursor-pointer bg-indigo-50 px-2 py-0.5 rounded"
                  >
                    <Filter className="w-3 h-3" />
                    <span>{activeFilterCount} column filter{activeFilterCount > 1 ? 's' : ''}</span>
                    <span className="font-bold">&times; Clear all</span>
                  </button>
                )}
                <div>
                  Showing <strong>{filteredData.length}</strong> of {currentSheet.data.length} records
                </div>
              </div>
            </div>

            {/* Highlight toolbar */}
            <div className="flex flex-wrap items-center gap-2 px-2.5 py-2 rounded-xl border border-slate-100 bg-white text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1 font-bold text-slate-700"><Highlighter className="w-3.5 h-3.5 text-amber-500" />Highlight</span>
              {HL_COLORS.map(c => (
                <button
                  key={c.hex}
                  onClick={() => setPaintColor(paintColor === c.hex ? null : c.hex)}
                  title={`${c.name} - click, then click cells in the table`}
                  className={`w-5 h-5 rounded border cursor-pointer ${paintColor === c.hex ? 'ring-2 ring-offset-1 ring-slate-800 border-slate-800' : 'border-slate-300'}`}
                  style={{ backgroundColor: c.hex }}
                />
              ))}
              <label className="inline-flex items-center gap-1 cursor-pointer" title="Pick any colour">
                <input type="color" className="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"
                  value={paintColor && paintColor.length === 7 ? paintColor : '#ffff00'}
                  onChange={e => setPaintColor(e.target.value.toUpperCase())} />
              </label>
              <button
                onClick={() => setPaintColor(paintColor === '' ? null : '')}
                title="Eraser - click cells to remove highlight"
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border cursor-pointer ${paintColor === '' ? 'bg-slate-800 text-white border-slate-800' : 'bg-white border-slate-300'}`}
              ><Eraser className="w-3 h-3" />Eraser</button>
              <select value={paintScope} onChange={e => setPaintScope(e.target.value as 'cell' | 'row')}
                className="px-1.5 py-0.5 border border-slate-300 rounded bg-white">
                <option value="cell">Cell</option>
                <option value="row">Whole row</option>
              </select>
              {paintColor !== null && (
                <span className="text-emerald-700 font-semibold">Paint mode ON - click {paintScope === 'row' ? 'a row' : 'a cell'} ({paintColor === '' ? 'erase' : 'same colour again removes it'}). <button className="underline cursor-pointer" onClick={() => setPaintColor(null)}>Done</button></span>
              )}
              <span className="ml-auto text-slate-400">{highlightCount > 0 ? `${highlightCount} highlighted on this sheet - saved into the Excel export` : 'Highlights are saved into the Excel export'}</span>
              {highlightCount > 0 && <button onClick={clearSheetHighlights} className="underline text-rose-600 cursor-pointer">Clear</button>}
            </div>

            {/* Table wrapper */}
            <div className="w-full overflow-x-auto border border-slate-100 rounded-xl">
              <table className="w-full min-w-max table-auto text-left border-collapse">
                <thead>
                  {currentSheet.title && (
                    <tr className="bg-slate-900 text-white border-b border-slate-700">
                      <th colSpan={currentSheet.headers.length} className="text-center py-2.5 px-4 text-xs font-black tracking-wide uppercase">
                        {currentSheet.title}
                      </th>
                    </tr>
                  )}
                  {currentSheet.subtitle && (
                    <tr className="bg-slate-850 text-slate-100 border-b border-slate-700">
                      <th colSpan={currentSheet.headers.length} className="text-center py-1.5 px-4 text-[11px] font-bold">
                        {currentSheet.subtitle}
                      </th>
                    </tr>
                  )}
                  <tr className="bg-slate-800 text-white text-[10px] font-bold uppercase tracking-wider">
                    {currentSheet.headers.map((h, i) => {
                      const isSorted = sortColumn === h;
                      return (
                        <th 
                          key={i} 
                          onClick={() => handleSort(h)}
                          title="Click to sort number-wise or alphabetically"
                          className={`py-2.5 px-3.5 whitespace-nowrap select-none transition cursor-pointer hover:bg-slate-700 ${
                            !currentSheet.title && i === 0 ? 'rounded-tl-xl' : ''
                          } ${!currentSheet.title && i === currentSheet.headers.length - 1 ? 'rounded-tr-xl' : ''} ${
                            isSorted ? 'bg-slate-700 text-emerald-300' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span>{h}</span>
                            <button
                              type="button"
                              onClick={(e) => openFilter(e, h)}
                              title="Filter this column"
                              className={`shrink-0 p-0.5 rounded cursor-pointer hover:bg-slate-600 ${sheetFilters[h] ? 'text-emerald-300 bg-slate-600' : 'text-slate-400'}`}
                            >
                              <Filter className="w-3 h-3" />
                            </button>
                            <span className="shrink-0 text-slate-400">
                              {isSorted ? (
                                sortDirection === 'asc' ? (
                                  <ArrowUp className="w-3 h-3 text-emerald-400" />
                                ) : (
                                  <ArrowDown className="w-3 h-3 text-emerald-400" />
                                )
                              ) : (
                                <ArrowUpDown className="w-2.5 h-2.5 opacity-40 hover:opacity-100" />
                              )}
                            </span>
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                  {currentSheet.columnNumbers && currentSheet.columnNumbers.length > 0 && (
                    <tr className="bg-slate-700/90 text-slate-300 text-[10px] font-mono font-bold text-center border-b border-slate-600 italic">
                      {currentSheet.headers.map((_, i) => (
                        <th key={i} className="py-1 px-3 text-center border-x border-slate-600/40">
                          {currentSheet.columnNumbers ? currentSheet.columnNumbers[i] : (i + 1)}
                        </th>
                      ))}
                    </tr>
                  )}
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                  {paginatedData.length > 0 ? (
                    paginatedData.map((row, rIdx) => {
                      const isTotal = Boolean(row._isTotalRow);
                      const isGrandTotal = Boolean(row._isGrandTotalRow);
                      const isDelRej = Boolean(row._isDeletedOrRejected) || (
                        (String(row['Status'] || '').toLowerCase().includes('deleted') ||
                         String(row['Status'] || '').toLowerCase().includes('rejected') ||
                         String(row['Status'] || '').toLowerCase().includes('delete') ||
                         String(row['Status'] || '').toLowerCase().includes('reject') ||
                         String(row['Remarks'] || row['Remarks / Explanation'] || '').toLowerCase().includes('deleted') ||
                         String(row['Remarks'] || row['Remarks / Explanation'] || '').toLowerCase().includes('rejected') ||
                         String(row['Remarks'] || row['Remarks / Explanation'] || '').toLowerCase().includes('delete') ||
                         String(row['Remarks'] || row['Remarks / Explanation'] || '').toLowerCase().includes('reject')) &&
                        (row['Sl.No'] === '---' || String(row['Sl.No'] || '').trim() === '' || currentSheet.id === 'S38_DLR_REPORT')
                      );

                      let trClass = 'hover:bg-slate-50 transition';
                      if (isGrandTotal) {
                        trClass = 'bg-slate-900 font-black text-white shadow-xs';
                      } else if (isTotal) {
                        trClass = 'bg-slate-100 font-bold text-slate-900 border-b-2 border-slate-400 shadow-2xs';
                      } else if (isDelRej) {
                        trClass = 'bg-amber-100/90 font-semibold text-amber-950 border-l-4 border-orange-600 hover:bg-amber-200/90 transition shadow-2xs';
                      }

                      const rSig = Object.keys(sheetHl).length > 0 || paintColor !== null ? rowSig(row, currentSheet.headers) : '';
                      return (
                        <tr key={rIdx} className={trClass}>
                          {currentSheet.headers.map((h, cIdx) => {
                            const cellVal = row[h];
                            const isFormula = typeof cellVal === 'string' && cellVal.startsWith('=');
                            let displayVal: any = cellVal;
                            let formulaString = '';

                            if (isFormula) {
                              const rawStr = cellVal as string;
                              if (rawStr.includes('||')) {
                                const parts = rawStr.split('||');
                                formulaString = parts[0];
                                displayVal = parts[1];
                              } else {
                                formulaString = rawStr;
                                displayVal = '';
                              }
                            }

                            // Format styling for discrepancies and highlights
                            let cellStyle = 'py-3 px-3.5';
                            if (isGrandTotal) {
                              cellStyle += ' text-white';
                              if (h.toLowerCase().includes('extent')) cellStyle += ' text-emerald-400 font-mono';
                              if (h.toLowerCase().includes('variance')) cellStyle += ' text-cyan-300 font-mono';
                              if (h.toLowerCase().includes('percentage')) cellStyle += ' text-amber-300 font-mono';
                            } else if (isTotal) {
                              if (h.toLowerCase().includes('variance')) {
                                cellStyle += ' font-black text-cyan-700 bg-cyan-50/50';
                              } else if (h.toLowerCase().includes('percentage')) {
                                cellStyle += ' font-black text-slate-900';
                              } else if (h.toLowerCase().includes('extent')) {
                                cellStyle += ' font-black text-slate-900 font-mono';
                              }
                            } else if (isDelRej) {
                              if (h.toLowerCase().includes('status') || h.toLowerCase().includes('remark') || h.toLowerCase().includes('lpm') || cIdx === 0) {
                                cellStyle += ' font-bold text-orange-950 bg-amber-200/90 border border-orange-400 px-2.5 py-1 rounded-md shadow-xs';
                              } else {
                                cellStyle += ' text-orange-950 bg-amber-100/50';
                              }
                            } else if (h.toLowerCase().includes('status') || h.toLowerCase().includes('variance') || h.toLowerCase().includes('difference')) {
                              if (String(displayVal).includes('Mismatch') || (typeof displayVal === 'number' && displayVal !== 0)) {
                                cellStyle += ' font-bold text-rose-600 bg-rose-50/30';
                              } else if (displayVal === 'OK' || displayVal === 'MATCH') {
                                cellStyle += ' font-bold text-emerald-600 bg-emerald-50/30';
                              }
                            }
                            const formatValue = (v: any) => {
                              if (v === undefined || v === null || v === '') {
                                if (selectedSheetId === 'S04_FREEHOLD_FORMAT_REPORT') return '';
                                return '---';
                              }
                              if (typeof v === 'number') {
                                if (Number.isInteger(v)) return v.toString();
                                // Round float to 4 decimal places for extent comparison, or 3 decimal places for others
                                if (selectedSheetId === 'S04_FREEHOLD_FORMAT_REPORT') {
                                  return v.toFixed(4);
                                }
                                const rounded = v.toFixed(3);
                                return rounded.replace(/\.?0+$/, '');
                              }
                              return String(v);
                            };
                            const strVal = String(displayVal || '');
                            const isBeyondAllowance = strVal.includes('Beyond Allowance');
                            const isWithinAllowance = strVal.includes('Within Allowance');

                            return (
                              <td
                                key={cIdx}
                                className={`${cellStyle} ${paintColor !== null && !isTotal && !isGrandTotal ? 'cursor-cell' : ''}`}
                                style={(() => {
                                  const hc = rSig ? (sheetHl[`${rSig}|${h}`] || sheetHl[`${rSig}|*`]) : undefined;
                                  return hc ? { backgroundColor: hc, color: '#111827' } : undefined;
                                })()}
                                onClick={paintColor !== null && !isTotal && !isGrandTotal ? () => paintCell(row, h) : undefined}
                              >
                                {isFormula && showFormulas ? (
                                  <code className="font-mono text-[10px] text-amber-700 bg-amber-50/60 border border-amber-100/60 rounded px-1.5 py-0.5 break-all block whitespace-normal">
                                    {formulaString}
                                  </code>
                                ) : isBeyondAllowance ? (
                                  <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider ${
                                    isGrandTotal 
                                      ? 'bg-rose-900 text-rose-200 border border-rose-700' 
                                      : 'bg-rose-100 text-rose-800 border border-rose-300'
                                  }`}>
                                    {strVal}
                                  </span>
                                ) : isWithinAllowance ? (
                                  <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider ${
                                    isGrandTotal 
                                      ? 'bg-emerald-900 text-emerald-200 border border-emerald-700' 
                                      : 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                  }`}>
                                    {strVal}
                                  </span>
                                ) : (
                                  <span>{formatValue(displayVal)}</span>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={currentSheet.headers.length} className="py-8 text-center text-slate-400">
                        No matches found. Try adjusting your search query.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls */}
            {filteredData.length > 0 && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500 pt-2">
                <div className="flex items-center space-x-1.5">
                  <span>Show</span>
                  <select
                    value={rowsPerPage}
                    onChange={(e) => { setRowsPerPage(Number(e.target.value)); setCurrentPage(1); }}
                    className="px-2 py-1 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-emerald-500 text-slate-700"
                  >
                    {[10, 25, 50, 100].map(n => <option key={n} value={n}>{n}</option>)}
                  </select>
                  <span>rows per page</span>
                </div>

                <div className="flex items-center space-x-1">
                  <button
                    onClick={() => setCurrentPage(1)}
                    disabled={currentPage === 1}
                    className="px-2 py-1.5 bg-white border border-slate-200 text-slate-600 rounded-lg hover:bg-slate-50 disabled:opacity-40 transition cursor-pointer"
                  >
                    First
                  </button>
                  <button
                    onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                    disabled={currentPage === 1}
                    className="px-2 py-1.5 bg-white border border-slate-200 text-slate-600 rounded-lg hover:bg-slate-50 disabled:opacity-40 transition cursor-pointer"
                  >
                    Prev
                  </button>
                  <span className="px-3 text-slate-700 font-medium">Page {currentPage} of {totalPages || 1}</span>
                  <button
                    onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                    disabled={currentPage === totalPages || totalPages === 0}
                    className="px-2 py-1.5 bg-white border border-slate-200 text-slate-600 rounded-lg hover:bg-slate-50 disabled:opacity-40 transition cursor-pointer"
                  >
                    Next
                  </button>
                  <button
                    onClick={() => setCurrentPage(totalPages)}
                    disabled={currentPage === totalPages || totalPages === 0}
                    className="px-2 py-1.5 bg-white border border-slate-200 text-slate-600 rounded-lg hover:bg-slate-50 disabled:opacity-40 transition cursor-pointer"
                  >
                    Last
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* AI Auditor Tool Box Panel */}
          <div className="bg-slate-900 text-white rounded-2xl border border-slate-800 shadow-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center space-x-2">
                <Sparkles className="w-5 h-5 text-amber-400 animate-pulse" />
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-300">
                  AI Auditor Tool Box
                </h4>
              </div>

              {!aiAnalysis && !aiLoading && (
                <button
                  onClick={triggerAiAuditForSheet}
                  className="inline-flex items-center space-x-1 px-3 py-1.5 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white rounded-lg text-[10px] font-bold shadow-sm transition cursor-pointer"
                >
                  <Brain className="w-3 h-3" />
                  <span>Audit Current Sheet</span>
                </button>
              )}
            </div>

            {/* Display status */}
            {!aiAnalysis && !aiLoading && !aiError && (
              <p className="text-xs text-slate-400 leading-relaxed">
                Click <strong className="text-slate-200 font-semibold">Audit Current Sheet</strong> above to invoke Gemini 1.5 to analyze the active data rows of <strong className="text-emerald-400 font-semibold">"{currentSheet.name}"</strong>, assessing potential tax/revenue leakages, mapping anomalies, and compliance suggestions.
              </p>
            )}

            {/* Loading */}
            {aiLoading && (
              <div className="flex items-center space-x-3 py-2">
                <div className="w-4 h-4 border-2 border-slate-700 border-t-amber-400 rounded-full animate-spin"></div>
                <span className="text-xs text-slate-300">Gemini analyzing dataset patterns and mapping discrepancies...</span>
              </div>
            )}

            {/* Error */}
            {aiError && (
              <p className="text-xs text-red-400 font-medium">
                Analysis Failed: {aiError}
              </p>
            )}

            {/* AI Insights Display */}
            {aiAnalysis && (
              <div className="space-y-3 animate-fade-in">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <span className="text-[10px] font-bold uppercase text-slate-400">
                    Gemini Insight Report: {currentSheet.name}
                  </span>
                  <button
                    onClick={triggerAiAuditForSheet}
                    className="text-[10px] font-bold text-amber-400 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-2.5 h-2.5" /> Re-audit Sheet
                  </button>
                </div>

                <div className="bg-slate-950 p-4 rounded-xl border border-slate-800/60 max-h-56 overflow-y-auto shadow-inner text-xs font-sans">
                  {renderAiMarkdown(aiAnalysis)}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      {/* Column filter popup (Excel-style) */}
      {filterPopup && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setFilterPopup(null)} />
          <div
            className="fixed z-50 w-72 bg-white border border-slate-300 rounded-lg shadow-2xl text-slate-800 text-xs"
            style={{ left: filterPopup.x, top: Math.min(filterPopup.y, window.innerHeight - 420) }}
          >
            <div className="px-3 pt-2.5 pb-1.5 font-bold border-b border-slate-100 truncate">Filter: {filterPopup.header}</div>
            <div className="p-2">
              <input
                autoFocus
                value={filterSearch}
                onChange={(e) => setFilterSearch(e.target.value)}
                placeholder="Search"
                className="w-full px-2 py-1.5 border border-slate-300 rounded focus:outline-none focus:border-emerald-500"
              />
            </div>
            <div className="max-h-64 overflow-y-auto px-2 pb-1">
              <label className="flex items-center gap-2 py-1 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={visibleFilterValues.length > 0 && visibleFilterValues.every(x => pendingSel.has(x.v))}
                  onChange={(e) => {
                    setPendingSel(prev => {
                      const next = new Set(prev);
                      visibleFilterValues.forEach(x => e.target.checked ? next.add(x.v) : next.delete(x.v));
                      return next;
                    });
                  }}
                />
                <span>(Select All{filterSearch.trim() ? ' search results' : ''})</span>
              </label>
              {visibleFilterValues.slice(0, 1500).map(x => (
                <label key={x.v} className="flex items-center gap-2 py-0.5 cursor-pointer hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={pendingSel.has(x.v)}
                    onChange={(e) => setPendingSel(prev => { const n = new Set(prev); e.target.checked ? n.add(x.v) : n.delete(x.v); return n; })}
                  />
                  <span className="truncate flex-1" title={x.v}>{x.v}</span>
                  <span className="text-slate-400 shrink-0">{x.n}</span>
                </label>
              ))}
              {visibleFilterValues.length > 1500 && (
                <div className="text-[10px] text-slate-400 py-1">Showing first 1500 of {visibleFilterValues.length} values - type in Search to narrow down.</div>
              )}
              {visibleFilterValues.length === 0 && <div className="text-slate-400 py-2">No values match.</div>}
            </div>
            <div className="flex items-center justify-between gap-2 px-3 py-2 border-t border-slate-100">
              <button
                className="text-slate-500 hover:underline cursor-pointer"
                onClick={() => {
                  const h = filterPopup.header;
                  setColFilters(prev => { const f = { ...(prev[currentSheet.id] || {}) }; delete f[h]; return { ...prev, [currentSheet.id]: f }; });
                  setCurrentPage(1); setFilterPopup(null);
                }}
              >Clear filter</button>
              <div className="flex gap-2">
                <button className="px-3 py-1 border border-slate-300 rounded cursor-pointer" onClick={() => setFilterPopup(null)}>Cancel</button>
                <button className="px-3 py-1 bg-emerald-600 text-white rounded font-bold cursor-pointer" onClick={applyFilter}>OK</button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

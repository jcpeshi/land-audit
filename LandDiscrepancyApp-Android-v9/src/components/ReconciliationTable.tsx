import React, { useState, useMemo } from 'react';
import { Search, Filter, Download, ArrowUpDown, Info, RefreshCw, Layers } from 'lucide-react';
import { ReconciledRecord } from '../types';
import { exportToCSV } from '../utils/excelParser';

interface ReconciliationTableProps {
  reconciled: ReconciledRecord[];
}

export default function ReconciliationTable({ reconciled }: ReconciliationTableProps) {
  const [viewTab, setViewTab] = useState<'ALL' | 'FREEHOLD_2023'>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [sortField, setSortField] = useState<keyof ReconciledRecord>('surveyNo');
  const [sortAsc, setSortAsc] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  // Freehold records subset
  const freeholdRecords = useMemo(() => {
    return reconciled.filter(r => {
      const catStr = `${r.adangalCategory} ${r.dlrLandNatureBroad} ${r.dlrLandNatureSub} ${r.category} ${r.remarks}`.toLowerCase();
      return (
        catStr.includes('freehold') ||
        catStr.includes('free hold') ||
        catStr.includes('govt land alloted') ||
        catStr.includes('service inam') ||
        catStr.includes('assigned land made free') ||
        catStr.includes('village service inam made free') ||
        catStr.includes('inam') ||
        catStr.includes('assigned')
      );
    });
  }, [reconciled]);

  const activeDataset = viewTab === 'FREEHOLD_2023' ? freeholdRecords : reconciled;

  // Sorting handler
  const handleSort = (field: keyof ReconciledRecord) => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(true);
    }
  };

  // Filter and Search logic
  const filteredRecords = useMemo(() => {
    return activeDataset.filter(r => {
      const matchesSearch = 
        String(r.surveyNo).toLowerCase().includes(searchTerm.toLowerCase()) ||
        String(r.khataNo).toLowerCase().includes(searchTerm.toLowerCase()) ||
        String(r.lpmNo).toLowerCase().includes(searchTerm.toLowerCase()) ||
        String(r.adangalCategory).toLowerCase().includes(searchTerm.toLowerCase()) ||
        String(r.dlrLandNatureBroad).toLowerCase().includes(searchTerm.toLowerCase()) ||
        String(r.dlrLandNatureSub).toLowerCase().includes(searchTerm.toLowerCase()) ||
        String(r.remarks).toLowerCase().includes(searchTerm.toLowerCase());
      
      if (statusFilter === 'ALL') return matchesSearch;
      if (statusFilter === 'ASSIGNED_FREEHOLD') {
        const catStr = `${r.adangalCategory} ${r.dlrLandNatureBroad} ${r.dlrLandNatureSub}`.toLowerCase();
        return matchesSearch && (catStr.includes('assigned') || catStr.includes('govt land alloted'));
      }
      if (statusFilter === 'INAM_FREEHOLD') {
        const catStr = `${r.adangalCategory} ${r.dlrLandNatureBroad} ${r.dlrLandNatureSub}`.toLowerCase();
        return matchesSearch && (catStr.includes('service inam') || catStr.includes('village service') || catStr.includes('inam'));
      }
      if (statusFilter === 'MISMATCH') {
        return matchesSearch && r.status.includes('Mismatch');
      }
      if (statusFilter === 'OK') {
        return matchesSearch && r.status === 'OK';
      }
      if (statusFilter === 'ORPHAN') {
        return matchesSearch && r.status.includes('Orphan');
      }
      return matchesSearch && r.status === statusFilter;
    });
  }, [activeDataset, searchTerm, statusFilter, viewTab]);

  // Sort logic
  const sortedRecords = useMemo(() => {
    return [...filteredRecords].sort((a, b) => {
      let valA = a[sortField] ?? '';
      let valB = b[sortField] ?? '';

      if (typeof valA === 'number' && typeof valB === 'number') {
        return sortAsc ? valA - valB : valB - valA;
      }

      // Natural/numerical sorting for Survey Numbers
      const strA = String(valA);
      const strB = String(valB);
      return sortAsc 
        ? strA.localeCompare(strB, undefined, { numeric: true, sensitivity: 'base' })
        : strB.localeCompare(strA, undefined, { numeric: true, sensitivity: 'base' });
    });
  }, [filteredRecords, sortField, sortAsc]);

  // Pagination
  const paginatedRecords = useMemo(() => {
    const startIndex = (currentPage - 1) * rowsPerPage;
    return sortedRecords.slice(startIndex, startIndex + rowsPerPage);
  }, [sortedRecords, currentPage, rowsPerPage]);

  const totalPages = Math.ceil(sortedRecords.length / rowsPerPage);

  const handleExport = () => {
    const filename = viewTab === 'FREEHOLD_2023' ? 'Freehold_Land_Discrepancies_2023' : 'Village_Land_Audit_Discrepancy_Report';
    exportToCSV(
      sortedRecords.map(r => ({
        'Survey No': r.surveyNo,
        'Khata No': r.khataNo,
        'LPM Number(s)': r.lpmNo,
        'Adangal Category': r.adangalCategory,
        'Land Nature (Broad Category)': r.dlrLandNatureBroad || r.dlrCategory || '---',
        'Land Nature (Sub Category)': r.dlrLandNatureSub || r.dlrCategory || '---',
        'Adangal Extent Sum': r.adangalSum,
        'DLR Extent Sum': r.dlrSum,
        'Difference (Ac)': r.difference,
        'Audit Status': r.status,
        'Remarks': r.remarks
      })),
      filename
    );
  };

  const getRowStyle = (status: string) => {
    if (status === 'OK') return 'bg-emerald-50/40 hover:bg-emerald-50 text-slate-700';
    if (status.includes('Orphan')) return 'bg-purple-50/40 hover:bg-purple-50 text-slate-700';
    if (status === 'Khata Mismatch') return 'bg-rose-50/40 hover:bg-rose-50 text-slate-700 border-l-4 border-rose-500';
    return 'bg-amber-50/40 hover:bg-amber-50 text-slate-700 border-l-4 border-amber-500'; // Mismatches
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'OK':
        return <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">OK</span>;
      case 'Mismatch':
        return <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800">Mismatch</span>;
      case 'Khata Mismatch':
        return <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-800">Khata Mismatch</span>;
      case 'Orphan Adangal':
        return <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-purple-100 text-purple-800">Orphan Adangal</span>;
      case 'Orphan DLR':
        return <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-fuchsia-100 text-fuchsia-800">Orphan DLR</span>;
      default:
        return <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-800">{status}</span>;
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden space-y-4 p-5">
      {/* Sub-Tab Navigation inside Discrepancy Sheet */}
      <div className="flex items-center justify-between border-b border-slate-100 pb-3">
        <div className="flex items-center space-x-2 bg-slate-100 p-1 rounded-xl">
          <button
            onClick={() => { setViewTab('ALL'); setStatusFilter('ALL'); setCurrentPage(1); }}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
              viewTab === 'ALL'
                ? 'bg-white text-slate-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Adangal vs DLR Discrepancies ({reconciled.length})
          </button>
          <button
            onClick={() => { setViewTab('FREEHOLD_2023'); setStatusFilter('ALL'); setCurrentPage(1); }}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
              viewTab === 'FREEHOLD_2023'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Freehold Discrepancies 2023 ({freeholdRecords.length})
          </button>
        </div>

        {/* Action Buttons */}
        <button
          onClick={handleExport}
          className="inline-flex items-center justify-center space-x-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-medium transition shadow-sm cursor-pointer"
        >
          <Download className="w-4 h-4" />
          <span>Export {viewTab === 'FREEHOLD_2023' ? 'Freehold 2023 (CSV)' : 'Reconciled (CSV)'}</span>
        </button>
      </div>

      {/* Header Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h4 className="text-md font-bold text-slate-800 flex items-center gap-2">
            <Layers className="w-5 h-5 text-emerald-600" />
            {viewTab === 'FREEHOLD_2023' ? (
              <span>Freehold Land Discrepancies (2023 Conversions Audit)</span>
            ) : (
              <span>Land Record Reconciliation (DLR vs PahaniResult / Adangal)</span>
            )}
          </h4>
          <p className="text-xs text-slate-500 mt-0.5">
            {viewTab === 'FREEHOLD_2023' ? (
              <span>
                Auditing Pahani Result Freehold records: <strong>Govt Land Alloted (Assigned land made free hold in 2023)</strong> and <strong>Service Inam (Village service Inam made freehold in 2023)</strong> against DLR survey extents.
              </span>
            ) : (
              <span>
                Connected via <strong>Survey Number (సర్వే నం)</strong> &amp; <strong>Khata Number (ఖాతా నం)</strong>. PahaniResult does not contain LPM numbers; verification compares Pahani enjoyed extent against sum of DLR LPM extents.
              </span>
            )}
          </p>
        </div>
      </div>

      {/* Filter and Search rail */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-slate-50/50 p-3 rounded-xl border border-slate-100">
        {/* Search */}
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder="Search Survey, Khata, LPM No, or remarks..."
            value={searchTerm}
            onChange={(e) => { setSearchTerm(e.target.value); setCurrentPage(1); }}
            className="w-full pl-9 pr-4 py-1.5 bg-white border border-slate-200 focus:border-emerald-500 focus:outline-none rounded-lg text-xs placeholder:text-slate-400 text-slate-700 shadow-xs"
          />
        </div>

        {/* Filter categories */}
        <div className="flex flex-wrap items-center gap-1.5">
          {viewTab === 'FREEHOLD_2023' ? (
            [
              { label: 'All Freehold 2023', value: 'ALL' },
              { label: 'Assigned Freehold', value: 'ASSIGNED_FREEHOLD' },
              { label: 'Service Inam Freehold', value: 'INAM_FREEHOLD' },
              { label: 'Mismatches Only', value: 'MISMATCH' },
              { label: 'Reconciled (OK)', value: 'OK' }
            ].map(opt => (
              <button
                key={opt.value}
                onClick={() => { setStatusFilter(opt.value); setCurrentPage(1); }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                  statusFilter === opt.value
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {opt.label}
              </button>
            ))
          ) : (
            [
              { label: 'All Records', value: 'ALL' },
              { label: 'Mismatches Only', value: 'MISMATCH' },
              { label: 'Orphans Only', value: 'ORPHAN' },
              { label: 'Khata Differs', value: 'Khata Mismatch' },
              { label: 'Reconciled (OK)', value: 'OK' }
            ].map(opt => (
              <button
                key={opt.value}
                onClick={() => { setStatusFilter(opt.value); setCurrentPage(1); }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                  statusFilter === opt.value
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {opt.label}
              </button>
            ))
          )}
        </div>
      </div>

      {/* Responsive Table Grid */}
      <div className="w-full overflow-x-auto border border-slate-100 rounded-xl">
        <table className="w-full min-w-max table-auto text-left border-collapse">
          <thead>
            <tr className="bg-slate-800 text-white text-[11px] font-bold uppercase tracking-wider">
              <th className="py-3 px-4 rounded-tl-xl cursor-pointer select-none" onClick={() => handleSort('surveyNo')}>
                <div className="flex items-center gap-1.5">
                  Survey No <ArrowUpDown className="w-3.5 h-3.5" />
                </div>
              </th>
              <th className="py-3 px-4 cursor-pointer select-none" onClick={() => handleSort('khataNo')}>
                <div className="flex items-center gap-1.5">
                  Khata No <ArrowUpDown className="w-3.5 h-3.5" />
                </div>
              </th>
              <th className="py-3 px-4 cursor-pointer select-none" onClick={() => handleSort('lpmNo')}>
                <div className="flex items-center gap-1.5">
                  DLR LPM No. <ArrowUpDown className="w-3.5 h-3.5" />
                </div>
              </th>
              <th className="py-3 px-4">Adangal Land Nature</th>
              <th className="py-3 px-4">Land Nature (Broad Category)</th>
              <th className="py-3 px-4">Land Nature (Sub Category)</th>
              <th className="py-3 px-4 text-right cursor-pointer select-none" onClick={() => handleSort('adangalSum')}>
                <div className="flex items-center justify-end gap-1.5">
                  Adangal Ac <ArrowUpDown className="w-3.5 h-3.5" />
                </div>
              </th>
              <th className="py-3 px-4 text-right cursor-pointer select-none" onClick={() => handleSort('dlrSum')}>
                <div className="flex items-center justify-end gap-1.5">
                  DLR Ac <ArrowUpDown className="w-3.5 h-3.5" />
                </div>
              </th>
              <th className="py-3 px-4 text-right cursor-pointer select-none" onClick={() => handleSort('difference')}>
                <div className="flex items-center justify-end gap-1.5">
                  Variance <ArrowUpDown className="w-3.5 h-3.5" />
                </div>
              </th>
              <th className="py-3 px-4">Audit Status</th>
              <th className="py-3 px-4 rounded-tr-xl">Remarks / Explanation</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            {paginatedRecords.length > 0 ? (
              paginatedRecords.map((r, i) => (
                <tr key={`${r.surveyNo}-${r.khataNo}-${r.category}-${i}`} className={getRowStyle(r.status)}>
                  <td className="py-3 px-4 font-semibold text-slate-800">{r.surveyNo}</td>
                  <td className="py-3 px-4">{r.khataNo}</td>
                  <td className="py-3 px-4 font-mono text-xs">{r.lpmNo || '---'}</td>
                  <td className="py-3 px-4 italic text-slate-500">{r.adangalCategory || '---'}</td>
                  <td className="py-3 px-4 italic text-slate-500">{r.dlrLandNatureBroad || r.dlrCategory || '---'}</td>
                  <td className="py-3 px-4 italic text-slate-500">{r.dlrLandNatureSub || r.dlrCategory || '---'}</td>
                  <td className="py-3 px-4 text-right font-medium">{r.adangalSum ? r.adangalSum.toFixed(3) : '0.000'}</td>
                  <td className="py-3 px-4 text-right font-medium">{r.dlrSum ? r.dlrSum.toFixed(3) : '0.000'}</td>
                  <td className="py-3 px-4 text-right">
                    <span className={`font-bold ${r.difference > 0 ? 'text-amber-600' : r.difference < 0 ? 'text-blue-600' : 'text-slate-500'}`}>
                      {r.difference !== 0 ? (r.difference > 0 ? `+${r.difference.toFixed(3)}` : r.difference.toFixed(3)) : '0.000'}
                    </span>
                  </td>
                  <td className="py-3 px-4">{getStatusBadge(r.status)}</td>
                  <td className="py-3 px-4 text-slate-500 min-w-56" title={r.remarks}>{r.remarks}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={11} className="py-8 text-center text-slate-400 bg-slate-50/50">
                  <div className="flex flex-col items-center justify-center space-y-2">
                    <Info className="w-6 h-6 text-slate-300" />
                    <span>No records found matching your filters.</span>
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination control */}
      {sortedRecords.length > 0 && (
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs text-slate-500">
          <div className="flex items-center space-x-1.5">
            <span>Show</span>
            <select
              value={rowsPerPage}
              onChange={(e) => { setRowsPerPage(Number(e.target.value)); setCurrentPage(1); }}
              className="px-2 py-1 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-emerald-500 text-slate-700"
            >
              {[10, 25, 50, 100].map(n => <option key={n} value={n}>{n}</option>)}
            </select>
            <span>entries of {sortedRecords.length} records</span>
          </div>

          <div className="flex items-center space-x-1">
            <button
              onClick={() => setCurrentPage(1)}
              disabled={currentPage === 1}
              className="px-2.5 py-1.5 bg-white border border-slate-200 text-slate-600 rounded-lg hover:bg-slate-50 disabled:opacity-40 transition cursor-pointer"
            >
              First
            </button>
            <button
              onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
              disabled={currentPage === 1}
              className="px-2.5 py-1.5 bg-white border border-slate-200 text-slate-600 rounded-lg hover:bg-slate-50 disabled:opacity-40 transition cursor-pointer"
            >
              Prev
            </button>
            <span className="px-3 text-slate-700 font-medium">Page {currentPage} of {totalPages || 1}</span>
            <button
              onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
              disabled={currentPage === totalPages || totalPages === 0}
              className="px-2.5 py-1.5 bg-white border border-slate-200 text-slate-600 rounded-lg hover:bg-slate-50 disabled:opacity-40 transition cursor-pointer"
            >
              Next
            </button>
            <button
              onClick={() => setCurrentPage(totalPages)}
              disabled={currentPage === totalPages || totalPages === 0}
              className="px-2.5 py-1.5 bg-white border border-slate-200 text-slate-600 rounded-lg hover:bg-slate-50 disabled:opacity-40 transition cursor-pointer"
            >
              Last
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

import React, { useState, useMemo } from 'react';
import { Search, Download, CheckCircle, AlertTriangle, ShieldCheck } from 'lucide-react';
import { ReconciledRecord } from '../types';
import { exportToCSV } from '../utils/excelParser';

interface Vba1TableProps {
  vba1Reconciled: ReconciledRecord[];
}

export default function Vba1Table({ vba1Reconciled }: Vba1TableProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [allowanceFilter, setAllowanceFilter] = useState<string>('ALL');
  const [visibleCount, setVisibleCount] = useState<number>(200); // render rows in chunks; thousands of table rows at once froze the UI

  const filtered = useMemo(() => {
    return vba1Reconciled.filter(r => {
      const matchesSearch = 
        (r.lpmNo && r.lpmNo.toLowerCase().includes(searchTerm.toLowerCase())) ||
        r.surveyNo.includes(searchTerm) || 
        r.khataNo.includes(searchTerm) || 
        r.remarks.toLowerCase().includes(searchTerm.toLowerCase());
      
      const matchesCategory = categoryFilter === 'ALL' || r.category === categoryFilter;
      
      let matchesAllowance = true;
      if (allowanceFilter === 'OK') matchesAllowance = r.remarks === 'OK';
      else if (allowanceFilter === 'WITHIN_ALLOWANCE') matchesAllowance = r.remarks.includes('Within allowance');
      else if (allowanceFilter === 'BEYOND_ALLOWANCE') matchesAllowance = r.remarks.includes('Beyond allowance');

      return matchesSearch && matchesCategory && matchesAllowance;
    });
  }, [vba1Reconciled, searchTerm, categoryFilter, allowanceFilter]);

  const handleExport = () => {
    exportToCSV(
      filtered.map(r => ({
        'LPM No': r.lpmNo || '---',
        'Notional Sub Div.No.': r.subdivNo || '---',
        'Survey No': r.surveyNo,
        'Khata No': r.khataNo,
        'Freehold Category': r.category,
        'Adangal Sum (Ac)': r.adangalSum,
        'DLR Sum (Ac)': r.dlrSum,
        'Difference (Ac)': r.difference,
        'Status': r.status,
        'Remarks': r.remarks
      })),
      'Freehold_Inam_Assigned_Audit_Report'
    );
  };

  const beyondAllowanceCount = filtered.filter(r => r.remarks.includes('Beyond allowance')).length;
  const healthyCount = filtered.filter(r => r.remarks === 'OK' || r.remarks.includes('Within allowance')).length;

  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h4 className="text-md font-bold text-slate-800 flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-600" />
            Freehold Data Check (Inam / Assigned Lands)
          </h4>
          <p className="text-xs text-slate-500 mt-0.5">
            Exact execution of Macro <code className="bg-slate-100 px-1 py-0.5 rounded text-rose-600">FindLandDiscrepancies_FINAL_TRUE</code>. Compares Inam and Assigned Freehold acreages between databases.
          </p>
        </div>

        <button
          onClick={handleExport}
          className="inline-flex items-center justify-center space-x-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-medium transition cursor-pointer"
        >
          <Download className="w-4 h-4" />
          <span>Export Freehold Report (CSV)</span>
        </button>
      </div>

      {/* Mini stats row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-slate-50/50 p-4 rounded-xl border border-slate-100">
        <div className="text-center md:text-left">
          <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">Total Audited Parcels</span>
          <p className="text-xl font-bold text-slate-800 mt-0.5">{filtered.length}</p>
        </div>
        <div className="text-center md:text-left">
          <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">Beyond Allowance (&gt;5%)</span>
          <p className={`text-xl font-bold mt-0.5 ${beyondAllowanceCount > 0 ? 'text-red-600' : 'text-emerald-600'}`}>
            {beyondAllowanceCount}
          </p>
        </div>
        <div className="text-center md:text-left">
          <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">Validation Health</span>
          <p className="text-xl font-bold text-emerald-600 mt-0.5">
            {filtered.length > 0 ? `${((healthyCount / filtered.length) * 100).toFixed(1)}%` : '100%'}
          </p>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="flex flex-col gap-3 bg-slate-50/20 p-2.5 rounded-lg border border-slate-100/50">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-xs">
            <Search className="absolute left-3 top-2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              placeholder="Search LPM / Survey / Khata..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-4 py-1.5 bg-white border border-slate-200 focus:border-emerald-500 focus:outline-none rounded-lg text-xs text-slate-700 placeholder:text-slate-400 shadow-xs"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { label: 'All Categories', value: 'ALL' },
              { label: 'INAM FREEHOLD', value: 'INAM FREEHOLD' },
              { label: 'ASSIGNED FREEHOLD', value: 'ASSIGNED FREEHOLD' }
            ].map(opt => (
              <button
                key={opt.value}
                onClick={() => setCategoryFilter(opt.value)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                  categoryFilter === opt.value
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium text-slate-500 mr-2">Remarks Filter:</span>
          {[
            { label: 'All Remarks', value: 'ALL' },
            { label: 'Exact Match (OK)', value: 'OK' },
            { label: 'Within Allowance (≤5%)', value: 'WITHIN_ALLOWANCE' },
            { label: 'Beyond Allowance (>5%)', value: 'BEYOND_ALLOWANCE' }
          ].map(opt => (
            <button
              key={opt.value}
              onClick={() => setAllowanceFilter(opt.value)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                allowanceFilter === opt.value
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="w-full overflow-x-auto border border-slate-100 rounded-xl">
        <table className="w-full min-w-max table-auto text-left border-collapse">
          <thead>
            <tr className="bg-slate-800 text-white text-[11px] font-bold uppercase tracking-wider">
              <th className="py-3 px-4 rounded-tl-xl">LPM No</th>
              <th className="py-3 px-4">Notional Sub Div.No.</th>
              <th className="py-3 px-4">Survey No</th>
              <th className="py-3 px-4">Khata No</th>
              <th className="py-3 px-4">Category</th>
              <th className="py-3 px-4 text-right">Adangal Sum (Ac)</th>
              <th className="py-3 px-4 text-right">DLR Sum (Ac)</th>
              <th className="py-3 px-4 text-right">Difference (Ac)</th>
              <th className="py-3 px-4">Audit Status</th>
              <th className="py-3 px-4 rounded-tr-xl">Remarks</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
            {filtered.length > 0 ? (
              filtered.slice(0, visibleCount).map((r, i) => (
                <tr 
                  key={`${r.surveyNo}-${r.khataNo}-${r.category}-${i}`}
                  className={r.status === 'OK' ? 'bg-emerald-50/20 hover:bg-emerald-50/40' : 'bg-red-50/30 hover:bg-red-50/50'}
                >
                  <td className="py-3 px-4 font-semibold text-slate-800">{r.lpmNo || '---'}</td>
                  <td className="py-3 px-4 text-slate-600">{r.subdivNo || '---'}</td>
                  <td className="py-3 px-4 font-semibold text-slate-800">{r.surveyNo}</td>
                  <td className="py-3 px-4">{r.khataNo}</td>
                  <td className="py-3 px-4">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold ${
                      r.category.includes('INAM') ? 'bg-indigo-100 text-indigo-800' : 'bg-amber-100 text-amber-800'
                    }`}>
                      {r.category}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right font-medium">{r.adangalSum.toFixed(3)}</td>
                  <td className="py-3 px-4 text-right font-medium">{r.dlrSum.toFixed(3)}</td>
                  <td className="py-3 px-4 text-right font-bold text-slate-800">
                    <span className={r.difference !== 0 ? 'text-red-600' : 'text-emerald-600'}>
                      {r.difference !== 0 ? (r.difference > 0 ? `+${r.difference.toFixed(3)}` : r.difference.toFixed(3)) : '0.000'}
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    {r.status === 'OK' ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                        <CheckCircle className="w-3.5 h-3.5" /> OK
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-red-700 font-semibold">
                        <AlertTriangle className="w-3.5 h-3.5" /> Mismatch
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    {r.remarks === 'OK' ? (
                      <span className="text-slate-500">{r.remarks}</span>
                    ) : r.remarks.includes('Beyond allowance') ? (
                      <span className="text-rose-600 font-medium">{r.remarks}</span>
                    ) : (
                      <span className="text-amber-600 font-medium">{r.remarks}</span>
                    )}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={10} className="py-6 text-center text-slate-400">
                  No Freehold records loaded. Load or upload audit dataset.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {filtered.length > visibleCount && (
          <div className="p-3 text-center border-t border-slate-100">
            <button
              onClick={() => setVisibleCount(c => c + 300)}
              className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-slate-800 text-white hover:bg-slate-700"
            >
              Showing {Math.min(visibleCount, filtered.length).toLocaleString()} of {filtered.length.toLocaleString()} rows - show 300 more
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

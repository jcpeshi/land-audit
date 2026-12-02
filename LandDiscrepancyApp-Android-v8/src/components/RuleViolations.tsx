import React, { useState, useMemo } from 'react';
import { Search, CheckCircle, Download, FileWarning } from 'lucide-react';
import { RuleViolation } from '../utils/reconciler';
import { exportToCSV } from '../utils/excelParser';

interface RuleViolationsProps {
  violations: RuleViolation[];
}

export default function RuleViolations({ violations }: RuleViolationsProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [ruleFilter, setRuleFilter] = useState<string>('ALL');
  const [visibleCount, setVisibleCount] = useState<number>(200); // render rows in chunks; thousands of table rows at once froze the UI

  // Filter lists
  const filteredViolations = useMemo(() => {
    return violations.filter(v => {
      const matchesSearch = 
        String(v.ruleName).toLowerCase().includes(searchTerm.toLowerCase()) ||
        String(v.pattadarName || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        String(v.lpmNo || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        String(v.description).toLowerCase().includes(searchTerm.toLowerCase());

      const matchesRule = ruleFilter === 'ALL' || v.ruleId === ruleFilter;

      return matchesSearch && matchesRule;
    });
  }, [violations, searchTerm, ruleFilter]);

  const ruleOptions = useMemo(() => {
    const ids = new Set(violations.map(v => v.ruleId));
    return Array.from(ids).map(id => {
      const v = violations.find(x => x.ruleId === id);
      return { id, name: v ? v.ruleName : id };
    });
  }, [violations]);

  const handleExport = () => {
    exportToCSV(
      filteredViolations.map(v => ({
        'Rule ID': v.ruleId,
        'Rule Name': v.ruleName,
        'LPM No': v.lpmNo || '---',
        'Survey No': v.surveyNo || '---',
        'Khata No': v.khataNo || '---',
        'Pattadar Name': v.pattadarName || '---',
        'Value Found': v.valueFound,
        'Description': v.description
      })),
      'Land_Registry_Rule_Violations_Report'
    );
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h4 className="text-md font-bold text-slate-800 flex items-center gap-2">
            <FileWarning className="w-5 h-5 text-emerald-600" />
            VRO Duties: Land Registry Integrity Checks
          </h4>
          <p className="text-xs text-slate-500 mt-0.5">
            Integrates Village Revenue Officer (VRO) integrity checks (Pivot Validations 14, 16, 17a/b, 19a/b, 20). Flags private Aadhaar cards on govt/D-Patta land, blank Patta Aadhaar cards, invalid characters, and multiple Khatas.
          </p>
        </div>

        <button
          onClick={handleExport}
          className="inline-flex items-center justify-center space-x-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-medium transition cursor-pointer"
        >
          <Download className="w-4 h-4" />
          <span>Export Violations (CSV)</span>
        </button>
      </div>

      {/* Stats Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-slate-50/50 p-4 rounded-xl border border-slate-100">
        <div>
          <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Total Anomalies</span>
          <p className="text-xl font-extrabold text-slate-800 mt-0.5">{violations.length}</p>
        </div>
        <div>
          <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Unique Rules Triggered</span>
          <p className="text-xl font-extrabold text-amber-600 mt-0.5">
            {new Set(violations.map(v => v.ruleId)).size}
          </p>
        </div>
        <div>
          <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Registry Health Score</span>
          <p className="text-xl font-extrabold text-emerald-600 mt-0.5">
            {violations.length > 0 ? `${Math.max(100 - violations.length, 0)}%` : '100%'}
          </p>
        </div>
      </div>

      {/* Filters bar */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-slate-50/20 p-3 rounded-lg border border-slate-100/50">
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder="Search anomalies..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-4 py-1.5 bg-white border border-slate-200 focus:border-emerald-500 focus:outline-none rounded-lg text-xs placeholder:text-slate-400 text-slate-700 shadow-xs"
          />
        </div>

        <div>
          <select
            value={ruleFilter}
            onChange={(e) => setRuleFilter(e.target.value)}
            className="w-full px-3 py-2 bg-white border border-slate-200 focus:border-emerald-500 focus:outline-none rounded-lg text-xs text-slate-700 shadow-xs"
          >
            <option value="ALL">All Rules / Audits</option>
            {ruleOptions.map(opt => (
              <option key={opt.id} value={opt.id}>{opt.name}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Grid of Violations */}
      <div className="w-full overflow-x-auto border border-slate-100 rounded-xl">
        <table className="w-full min-w-max table-auto text-left border-collapse">
          <thead>
            <tr className="bg-slate-800 text-white text-[11px] font-bold uppercase tracking-wider">
              <th className="py-3 px-4 rounded-tl-xl">LPM / Sy. No</th>
              <th className="py-3 px-4">Khata</th>
              <th className="py-3 px-4">Pattadar Name</th>
              <th className="py-3 px-4">Broad Category</th>
              <th className="py-3 px-4">Sub Category</th>
              <th className="py-3 px-4">Rule Violated</th>
              <th className="py-3 px-4">Offending Value</th>
              <th className="py-3 px-4 rounded-tr-xl">Detailed Impact / Remediation</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
            {filteredViolations.length > 0 ? (
              filteredViolations.slice(0, visibleCount).map((v, i) => (
                <tr key={`${v.ruleId}-${i}`} className="hover:bg-slate-50 transition">
                  <td className="py-3.5 px-4 font-mono font-semibold">
                    {v.lpmNo ? `LPM ${v.lpmNo}` : ''} {v.surveyNo ? `(Sy. ${v.surveyNo})` : '---'}
                  </td>
                  <td className="py-3.5 px-4">{v.khataNo || '---'}</td>
                  <td className="py-3.5 px-4 font-medium text-slate-800">{v.pattadarName || '---'}</td>
                  <td className="py-3.5 px-4 text-slate-600">{v.landNatureBroad || '---'}</td>
                  <td className="py-3.5 px-4 text-slate-600">{v.landNatureSub || '---'}</td>
                  <td className="py-3.5 px-4 text-slate-600 font-semibold">{v.ruleName}</td>
                  <td className="py-3.5 px-4 font-mono text-red-600 bg-red-50/30 px-2 py-0.5 rounded">{v.valueFound}</td>
                  <td className="py-3.5 px-4 text-slate-500 min-w-64" title={v.description}>{v.description}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={8} className="py-8 text-center text-slate-400 bg-slate-50/20">
                  <div className="flex flex-col items-center justify-center space-y-1.5">
                    <CheckCircle className="w-6 h-6 text-emerald-500" />
                    <span className="font-semibold text-emerald-700">Audit Complete & Clean</span>
                    <span className="text-xs text-slate-400">No rule violations or land registry compromises found.</span>
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {filteredViolations.length > visibleCount && (
          <div className="p-3 text-center border-t border-slate-100">
            <button
              onClick={() => setVisibleCount(c => c + 300)}
              className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-slate-800 text-white hover:bg-slate-700"
            >
              Showing {Math.min(visibleCount, filteredViolations.length).toLocaleString()} of {filteredViolations.length.toLocaleString()} rows - show 300 more
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

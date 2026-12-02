import React, { useMemo, useState } from 'react';
import { Layers, ListFilter, Download, ChevronRight, ChevronDown, Folder, FolderOpen, ShieldCheck } from 'lucide-react';
import { LandRecord } from '../types';
import { exportToCSV } from '../utils/excelParser';
import { isDeletedByOfficerRemark } from '../utils/reconciler';

interface BroadCategoryPivotProps {
  records: LandRecord[];
}

export default function BroadCategoryPivot({ records }: BroadCategoryPivotProps) {
  // Count excluded records with remarks (Deleted by JC & Deleted by MRO & Deleted by RDO)
  const excludedDeletedCount = useMemo(() => {
    return records.filter(r => r.isDlr && isDeletedByOfficerRemark(r)).length;
  }, [records]);

  // Filter unique DLR records taking unique LPM extent, excluding records marked Deleted by JC, Deleted by MRO, or Deleted by RDO
  const uniqueDlrRecords = useMemo(() => {
    const dlr = records.filter(r => r.isDlr && !isDeletedByOfficerRemark(r));
    const seenLpms = new Set<string>();
    const result: LandRecord[] = [];
    dlr.forEach(r => {
      const lpm = (r.lpmNo || '').trim();
      if (lpm && lpm !== '---') {
        if (!seenLpms.has(lpm)) {
          seenLpms.add(lpm);
          result.push(r);
        }
      } else {
        result.push(r);
      }
    });
    return result;
  }, [records]);

  // Expanded state for broad category accordion rows
  const [expandedLN, setExpandedLN] = useState<Record<string, boolean>>({});
  const [expandedLC, setExpandedLC] = useState<Record<string, boolean>>({});

  const toggleLN = (name: string) => {
    setExpandedLN(prev => ({ ...prev, [name]: !prev[name] }));
  };

  const toggleLC = (name: string) => {
    setExpandedLC(prev => ({ ...prev, [name]: !prev[name] }));
  };

  const expandAllLN = (expand: boolean) => {
    const newState: Record<string, boolean> = {};
    naturePivot.forEach(n => { newState[n.broadName] = expand; });
    setExpandedLN(newState);
  };

  const expandAllLC = (expand: boolean) => {
    const newState: Record<string, boolean> = {};
    classificationPivot.forEach(c => { newState[c.broadName] = expand; });
    setExpandedLC(newState);
  };

  // Pivot 1: Land Nature (Broad Col I & Sub Col J)
  const naturePivot = useMemo(() => {
    const broadMap: Record<string, {
      broadName: string;
      count: number;
      extent: number;
      agExtent: number;
      nonAgExtent: number;
      subMap: Record<string, { subName: string; count: number; extent: number; agExtent: number; nonAgExtent: number }>;
    }> = {};

    let totalExtent = 0;

    uniqueDlrRecords.forEach(r => {
      const broadName = r.landNatureBroad || 'Other';
      const subName = r.landNatureSub || 'Other';
      const val = r.lpmNoExtent !== undefined ? r.lpmNoExtent : r.extent;

      if (!broadMap[broadName]) {
        broadMap[broadName] = { broadName, count: 0, extent: 0, agExtent: 0, nonAgExtent: 0, subMap: {} };
      }

      broadMap[broadName].count += 1;
      broadMap[broadName].extent += val;
      totalExtent += val;

      if (r.landUse === 'Agriculture') {
        broadMap[broadName].agExtent += val;
      } else {
        broadMap[broadName].nonAgExtent += val;
      }

      if (!broadMap[broadName].subMap[subName]) {
        broadMap[broadName].subMap[subName] = { subName, count: 0, extent: 0, agExtent: 0, nonAgExtent: 0 };
      }

      broadMap[broadName].subMap[subName].count += 1;
      broadMap[broadName].subMap[subName].extent += val;
      if (r.landUse === 'Agriculture') {
        broadMap[broadName].subMap[subName].agExtent += val;
      } else {
        broadMap[broadName].subMap[subName].nonAgExtent += val;
      }
    });

    return Object.values(broadMap).map(b => {
      const subCategories = Object.values(b.subMap).map(s => ({
        subName: s.subName,
        count: s.count,
        extent: Math.round(s.extent * 1000) / 1000,
        agExtent: Math.round(s.agExtent * 1000) / 1000,
        nonAgExtent: Math.round(s.nonAgExtent * 1000) / 1000,
        percentage: totalExtent > 0 ? (s.extent / totalExtent) * 100 : 0
      })).sort((a, b) => b.extent - a.extent);

      return {
        broadName: b.broadName,
        count: b.count,
        extent: Math.round(b.extent * 1000) / 1000,
        agExtent: Math.round(b.agExtent * 1000) / 1000,
        nonAgExtent: Math.round(b.nonAgExtent * 1000) / 1000,
        percentage: totalExtent > 0 ? (b.extent / totalExtent) * 100 : 0,
        subCategories
      };
    }).sort((a, b) => b.extent - a.extent);
  }, [uniqueDlrRecords]);

  // Pivot 2: Land Classification (Broad Col K & Sub Col L)
  const classificationPivot = useMemo(() => {
    const broadMap: Record<string, {
      broadName: string;
      count: number;
      extent: number;
      verifiedExtent: number;
      unverifiedExtent: number;
      subMap: Record<string, { subName: string; count: number; extent: number; verifiedExtent: number; unverifiedExtent: number }>;
    }> = {};

    let totalExtent = 0;

    uniqueDlrRecords.forEach(r => {
      const broadName = r.landClassificationBroad || 'Other';
      const subName = r.landClassificationSub || 'Other';
      const val = r.lpmNoExtent !== undefined ? r.lpmNoExtent : r.extent;

      if (!broadMap[broadName]) {
        broadMap[broadName] = { broadName, count: 0, extent: 0, verifiedExtent: 0, unverifiedExtent: 0, subMap: {} };
      }

      broadMap[broadName].count += 1;
      broadMap[broadName].extent += val;
      totalExtent += val;

      if (r.titleConfirmation === 'YES') {
        broadMap[broadName].verifiedExtent += val;
      } else {
        broadMap[broadName].unverifiedExtent += val;
      }

      if (!broadMap[broadName].subMap[subName]) {
        broadMap[broadName].subMap[subName] = { subName, count: 0, extent: 0, verifiedExtent: 0, unverifiedExtent: 0 };
      }

      broadMap[broadName].subMap[subName].count += 1;
      broadMap[broadName].subMap[subName].extent += val;
      if (r.titleConfirmation === 'YES') {
        broadMap[broadName].subMap[subName].verifiedExtent += val;
      } else {
        broadMap[broadName].subMap[subName].unverifiedExtent += val;
      }
    });

    return Object.values(broadMap).map(b => {
      const subCategories = Object.values(b.subMap).map(s => ({
        subName: s.subName,
        count: s.count,
        extent: Math.round(s.extent * 1000) / 1000,
        verifiedExtent: Math.round(s.verifiedExtent * 1000) / 1000,
        unverifiedExtent: Math.round(s.unverifiedExtent * 1000) / 1000,
        percentage: totalExtent > 0 ? (s.extent / totalExtent) * 100 : 0
      })).sort((a, b) => b.extent - a.extent);

      return {
        broadName: b.broadName,
        count: b.count,
        extent: Math.round(b.extent * 1000) / 1000,
        verifiedExtent: Math.round(b.verifiedExtent * 1000) / 1000,
        unverifiedExtent: Math.round(b.unverifiedExtent * 1000) / 1000,
        percentage: totalExtent > 0 ? (b.extent / totalExtent) * 100 : 0,
        subCategories
      };
    }).sort((a, b) => b.extent - a.extent);
  }, [uniqueDlrRecords]);

  const handleExportNature = () => {
    const rows: any[] = [];
    naturePivot.forEach(b => {
      b.subCategories.forEach(s => {
        rows.push({
          'Land Nature Broad Category (Col I)': b.broadName,
          'Land Nature Sub-Category (Col J)': s.subName,
          'Parcels Count': s.count,
          'Total Extent (Ac)': s.extent,
          'Agriculture Extent (Ac)': s.agExtent,
          'Non-Agriculture Extent (Ac)': s.nonAgExtent,
          'Percentage (%)': s.percentage.toFixed(2)
        });
      });
    });
    exportToCSV(rows, 'Village_Land_Nature_Broad_Sub_Pivot');
  };

  const handleExportClass = () => {
    const rows: any[] = [];
    classificationPivot.forEach(b => {
      b.subCategories.forEach(s => {
        rows.push({
          'Land Classification Broad Category (Col K)': b.broadName,
          'Land Classification Sub-Category (Col L)': s.subName,
          'Parcels Count': s.count,
          'Total Extent (Ac)': s.extent,
          'Title Confirmed Extent (Ac)': s.verifiedExtent,
          'Title Missing Extent (Ac)': s.unverifiedExtent,
          'Percentage (%)': s.percentage.toFixed(2)
        });
      });
    });
    exportToCSV(rows, 'Village_Land_Classification_Broad_Sub_Pivot');
  };

  return (
    <div className="space-y-4">
      {excludedDeletedCount > 0 && (
        <div className="bg-amber-50/80 border border-amber-200/80 rounded-xl px-4 py-2.5 text-xs text-amber-800 flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-2">
            <span className="font-bold uppercase tracking-wider text-[10px] bg-amber-200/80 text-amber-900 px-2 py-0.5 rounded shrink-0">
              Authority Exclusion Active
            </span>
            <span>
              <strong>{excludedDeletedCount}</strong> DLR parcel(s) with remarks <code>(Deleted by JC &amp; Deleted by MRO &amp; Deleted by RDO)</code> are excluded from Broad Pivots (LN/LC) to prevent extent distortion.
            </span>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Land Nature Broad & Sub Category Pivot (Cols I & J) */}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h4 className="text-md font-bold text-slate-800 flex items-center gap-2">
              <Layers className="w-5 h-5 text-emerald-600" />
              Land Nature Pivot (Columns I & J)
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Categorized by <span className="font-semibold text-slate-700">Broad Category (Col I)</span> & <span className="font-semibold text-slate-700">Sub-Category (Col J)</span>
            </p>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={() => expandAllLN(true)}
              className="px-2.5 py-1 bg-slate-50 hover:bg-slate-100 text-slate-600 border border-slate-200 rounded text-[11px] font-medium transition cursor-pointer"
            >
              Expand All
            </button>
            <button
              onClick={() => expandAllLN(false)}
              className="px-2.5 py-1 bg-slate-50 hover:bg-slate-100 text-slate-600 border border-slate-200 rounded text-[11px] font-medium transition cursor-pointer"
            >
              Collapse
            </button>
            <button
              onClick={handleExportNature}
              className="inline-flex items-center space-x-1 px-3 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg text-xs font-semibold transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export LN (CSV)</span>
            </button>
          </div>
        </div>

        <div className="w-full overflow-x-auto border border-slate-100 rounded-xl">
          <table className="w-full min-w-max table-auto text-left border-collapse">
            <thead>
              <tr className="bg-slate-800 text-white text-[10px] font-bold uppercase tracking-wider">
                <th className="py-2.5 px-3 rounded-tl-xl">Nature Category (Col I & J)</th>
                <th className="py-2.5 px-3 text-center">Parcels</th>
                <th className="py-2.5 px-3 text-right">Agriculture (Ac)</th>
                <th className="py-2.5 px-3 text-right">Non-Ag (Ac)</th>
                <th className="py-2.5 px-3 text-right">Total Area (Ac)</th>
                <th className="py-2.5 px-3 text-right rounded-tr-xl">Share (%)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
              {naturePivot.map(n => {
                const isExpanded = !!expandedLN[n.broadName];
                return (
                  <React.Fragment key={n.broadName}>
                    {/* Broad Category Row (Col I) */}
                    <tr
                      onClick={() => toggleLN(n.broadName)}
                      className="bg-slate-50/80 hover:bg-slate-100 transition cursor-pointer font-semibold text-slate-800"
                    >
                      <td className="py-2.5 px-3 flex items-center space-x-2">
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                        )}
                        <Folder className="w-4 h-4 text-emerald-600/80 shrink-0" />
                        <span className="text-slate-900 font-bold">{n.broadName}</span>
                        <span className="text-[10px] font-normal px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                          Col I
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-800">{n.count}</td>
                      <td className="py-2.5 px-3 text-right text-emerald-600 font-semibold">{n.agExtent.toFixed(3)}</td>
                      <td className="py-2.5 px-3 text-right text-slate-600 font-semibold">{n.nonAgExtent.toFixed(3)}</td>
                      <td className="py-2.5 px-3 text-right font-bold text-slate-900">{n.extent.toFixed(3)}</td>
                      <td className="py-2.5 px-3 text-right font-bold text-slate-700">{n.percentage.toFixed(1)}%</td>
                    </tr>

                    {/* Sub-Category Rows (Col J) */}
                    {isExpanded && n.subCategories.map(s => (
                      <tr key={s.subName} className="bg-white hover:bg-slate-50 transition border-l-2 border-emerald-500">
                        <td className="py-2 px-3 pl-8 text-slate-600 flex items-center space-x-2">
                          <span className="text-slate-300">↳</span>
                          <span>{s.subName}</span>
                          <span className="text-[9px] font-normal px-1 py-0.2 rounded bg-slate-100 text-slate-500">
                            Col J
                          </span>
                        </td>
                        <td className="py-2 px-3 text-center font-mono text-slate-600">{s.count}</td>
                        <td className="py-2 px-3 text-right text-emerald-600">{s.agExtent.toFixed(3)}</td>
                        <td className="py-2 px-3 text-right text-slate-500">{s.nonAgExtent.toFixed(3)}</td>
                        <td className="py-2 px-3 text-right font-medium text-slate-800">{s.extent.toFixed(3)}</td>
                        <td className="py-2 px-3 text-right text-slate-500">{s.percentage.toFixed(1)}%</td>
                      </tr>
                    ))}
                  </React.Fragment>
                );
              })}
              {naturePivot.length > 0 && (
                <tr className="bg-slate-100 font-bold border-t-2 border-slate-300 text-slate-900">
                  <td className="py-3 px-3">Grand Total</td>
                  <td className="py-3 px-3 text-center">
                    {naturePivot.reduce((acc, curr) => acc + curr.count, 0)}
                  </td>
                  <td className="py-3 px-3 text-right text-emerald-700">
                    {naturePivot.reduce((acc, curr) => acc + curr.agExtent, 0).toFixed(3)}
                  </td>
                  <td className="py-3 px-3 text-right text-slate-700">
                    {naturePivot.reduce((acc, curr) => acc + curr.nonAgExtent, 0).toFixed(3)}
                  </td>
                  <td className="py-3 px-3 text-right text-slate-900">
                    {naturePivot.reduce((acc, curr) => acc + curr.extent, 0).toFixed(3)}
                  </td>
                  <td className="py-3 px-3 text-right">100.0%</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Land Classification Broad & Sub Category Pivot (Cols K & L) */}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h4 className="text-md font-bold text-slate-800 flex items-center gap-2">
              <ListFilter className="w-5 h-5 text-emerald-600" />
              Land Classification Pivot (Columns K & L)
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Categorized by <span className="font-semibold text-slate-700">Broad Category (Col K)</span> & <span className="font-semibold text-slate-700">Sub-Category (Col L)</span>
            </p>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={() => expandAllLC(true)}
              className="px-2.5 py-1 bg-slate-50 hover:bg-slate-100 text-slate-600 border border-slate-200 rounded text-[11px] font-medium transition cursor-pointer"
            >
              Expand All
            </button>
            <button
              onClick={() => expandAllLC(false)}
              className="px-2.5 py-1 bg-slate-50 hover:bg-slate-100 text-slate-600 border border-slate-200 rounded text-[11px] font-medium transition cursor-pointer"
            >
              Collapse
            </button>
            <button
              onClick={handleExportClass}
              className="inline-flex items-center space-x-1 px-3 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg text-xs font-semibold transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export LC (CSV)</span>
            </button>
          </div>
        </div>

        <div className="w-full overflow-x-auto border border-slate-100 rounded-xl">
          <table className="w-full min-w-max table-auto text-left border-collapse">
            <thead>
              <tr className="bg-slate-800 text-white text-[10px] font-bold uppercase tracking-wider">
                <th className="py-2.5 px-3 rounded-tl-xl">Classification (Col K & L)</th>
                <th className="py-2.5 px-3 text-center">Parcels</th>
                <th className="py-2.5 px-3 text-right">Title Confirmed (YES)</th>
                <th className="py-2.5 px-3 text-right">Title Missing (NO)</th>
                <th className="py-2.5 px-3 text-right">Total Area (Ac)</th>
                <th className="py-2.5 px-3 text-right rounded-tr-xl">Share (%)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
              {classificationPivot.map(c => {
                const isExpanded = !!expandedLC[c.broadName];
                return (
                  <React.Fragment key={c.broadName}>
                    {/* Broad Category Row (Col K) */}
                    <tr
                      onClick={() => toggleLC(c.broadName)}
                      className="bg-slate-50/80 hover:bg-slate-100 transition cursor-pointer font-semibold text-slate-800"
                    >
                      <td className="py-2.5 px-3 flex items-center space-x-2">
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                        )}
                        <Folder className="w-4 h-4 text-emerald-600/80 shrink-0" />
                        <span className="text-slate-900 font-bold">{c.broadName}</span>
                        <span className="text-[10px] font-normal px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                          Col K
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-800">{c.count}</td>
                      <td className="py-2.5 px-3 text-right text-emerald-600 font-semibold">{c.verifiedExtent.toFixed(3)}</td>
                      <td className="py-2.5 px-3 text-right text-red-500 font-semibold">{c.unverifiedExtent.toFixed(3)}</td>
                      <td className="py-2.5 px-3 text-right font-bold text-slate-900">{c.extent.toFixed(3)}</td>
                      <td className="py-2.5 px-3 text-right font-bold text-slate-700">{c.percentage.toFixed(1)}%</td>
                    </tr>

                    {/* Sub-Category Rows (Col L) */}
                    {isExpanded && c.subCategories.map(s => (
                      <tr key={s.subName} className="bg-white hover:bg-slate-50 transition border-l-2 border-emerald-500">
                        <td className="py-2 px-3 pl-8 text-slate-600 flex items-center space-x-2">
                          <span className="text-slate-300">↳</span>
                          <span>{s.subName}</span>
                          <span className="text-[9px] font-normal px-1 py-0.2 rounded bg-slate-100 text-slate-500">
                            Col L
                          </span>
                        </td>
                        <td className="py-2 px-3 text-center font-mono text-slate-600">{s.count}</td>
                        <td className="py-2 px-3 text-right text-emerald-600">{s.verifiedExtent.toFixed(3)}</td>
                        <td className="py-2 px-3 text-right text-red-500">{s.unverifiedExtent.toFixed(3)}</td>
                        <td className="py-2 px-3 text-right font-medium text-slate-800">{s.extent.toFixed(3)}</td>
                        <td className="py-2 px-3 text-right text-slate-500">{s.percentage.toFixed(1)}%</td>
                      </tr>
                    ))}
                  </React.Fragment>
                );
              })}
              {classificationPivot.length > 0 && (
                <tr className="bg-slate-100 font-bold border-t-2 border-slate-300 text-slate-900">
                  <td className="py-3 px-3">Grand Total</td>
                  <td className="py-3 px-3 text-center">
                    {classificationPivot.reduce((acc, curr) => acc + curr.count, 0)}
                  </td>
                  <td className="py-3 px-3 text-right text-emerald-700">
                    {classificationPivot.reduce((acc, curr) => acc + curr.verifiedExtent, 0).toFixed(3)}
                  </td>
                  <td className="py-3 px-3 text-right text-red-600">
                    {classificationPivot.reduce((acc, curr) => acc + curr.unverifiedExtent, 0).toFixed(3)}
                  </td>
                  <td className="py-3 px-3 text-right text-slate-900">
                    {classificationPivot.reduce((acc, curr) => acc + curr.extent, 0).toFixed(3)}
                  </td>
                  <td className="py-3 px-3 text-right">100.0%</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </div>
  );
}


import React, { useMemo } from 'react';
import { isExcludedRecord } from '../utils/reconciler';
import { Users, HelpCircle, Map, AlertTriangle, AlertCircle, CheckCircle } from 'lucide-react';
import { LandRecord } from '../types';

interface JointAndSequenceAuditProps {
  records: LandRecord[];
}

export default function JointAndSequenceAudit({ records }: JointAndSequenceAuditProps) {
  const dlrRecords = useMemo(() => records.filter(r => r.isDlr && !isExcludedRecord(r)), [records]);

  // 1. Joint Cultivation List (Multiple DLR entries for the same LPM/Survey, or marked as 'Yes' in joint cultivator column)
  const jointCultivatorsList = useMemo(() => {
    return dlrRecords.filter(r => r.jointCultivator?.toLowerCase() === 'yes' || r.jointCultivator === 'Yes');
  }, [dlrRecords]);

  // Group by Survey/LPM to see who are joint cultivators
  const jointGroups = useMemo(() => {
    const groups: Record<string, LandRecord[]> = {};
    jointCultivatorsList.forEach(r => {
      const key = `${r.surveyNo}|${r.khataNo}`;
      if (!groups[key]) groups[key] = [];
      groups[key].push(r);
    });
    return Object.entries(groups).map(([key, list]) => {
      const [surveyNo, khataNo] = key.split('|');
      return {
        surveyNo,
        khataNo,
        pattadars: list.map(r => r.pattadarName).join(', '),
        relations: list.map(r => r.relationName).join(', '),
        lpmNo: list[0]?.lpmNo || '---',
        totalExtent: list.reduce((acc, curr) => acc + curr.extent, 0),
        count: list.length
      };
    });
  }, [jointCultivatorsList]);

  // 2. Duplicate LPMs: LPM number sequence appears multiple times on DLR
  const duplicateLPMs = useMemo(() => {
    const counts: Record<string, LandRecord[]> = {};
    dlrRecords.forEach(r => {
      if (r.lpmNo) {
        if (!counts[r.lpmNo]) counts[r.lpmNo] = [];
        counts[r.lpmNo].push(r);
      }
    });

    return Object.entries(counts)
      .filter(([_, list]) => list.length > 1)
      .map(([lpmNo, list]) => {
        // Distinct surveys/khatas
        const surveys = Array.from(new Set(list.map(r => r.surveyNo)));
        const khatas = Array.from(new Set(list.map(r => r.khataNo)));
        return {
          lpmNo,
          count: list.length,
          surveys: surveys.join(', '),
          khatas: khatas.join(', '),
          details: list.map(r => `${r.pattadarName} (Sy. ${r.surveyNo}, Kh. ${r.khataNo}, Area: ${r.extent} Ac)`).join('; ')
        };
      });
  }, [dlrRecords]);

  // 3. Sequence Gaps (Missing LPM Numbers) - grouped into ranges (e.g. "From LPM Number 1300 to 9998 is missing")
  const sequenceAudit = useMemo(() => {
    const lpms = dlrRecords
      .map(r => {
        const str = String(r.lpmNo || '').trim();
        const num = parseInt(str, 10);
        return (!isNaN(num) && num > 0 && num <= 1000000 && Number.isSafeInteger(num)) ? num : null;
      })
      .filter((n): n is number => n !== null);

    const sortedLpms: number[] = Array.from<number>(new Set(lpms)).sort((a: number, b: number) => a - b);

    if (sortedLpms.length < 2) {
      return {
        hasData: sortedLpms.length > 0,
        min: sortedLpms[0] || 0,
        max: sortedLpms[0] || 0,
        gaps: [] as { from: number; to: number; count: number }[],
        totalMissing: 0
      };
    }

    const min = sortedLpms[0];
    const max = sortedLpms[sortedLpms.length - 1];
    const gaps: { from: number; to: number; count: number }[] = [];
    let totalMissing = 0;

    for (let i = 0; i < sortedLpms.length - 1; i++) {
      const curr = sortedLpms[i];
      const next = sortedLpms[i + 1];
      if (next > curr + 1) {
        const from = curr + 1;
        const to = next - 1;
        const count = to - from + 1;
        gaps.push({ from, to, count });
        totalMissing += count;
      }
    }

    return {
      hasData: true,
      min,
      max,
      gaps,
      totalMissing
    };
  }, [dlrRecords]);

  return (
    <div className="space-y-6">
      {/* Sequence & Duplicate Audits */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Sequence Audit Gaps */}
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 space-y-4">
          <div>
            <h4 className="text-md font-bold text-slate-800 flex items-center gap-2">
              <Map className="w-5 h-5 text-emerald-600" />
              LPM Sequence Audit (Survey Gaps)
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Identifies gaps in LPM numbers across surveyed parcels (VBA Pivot 1 / Pivot 18 sequence validation).
            </p>
          </div>

          <div className="flex items-center gap-3 bg-emerald-50/50 p-4 rounded-xl border border-emerald-100">
            {sequenceAudit.gaps.length > 0 ? (
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                <div>
                  <h5 className="text-xs font-bold text-slate-800">Sequence Gaps Detected</h5>
                  <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                    Found <strong className="text-amber-600 font-semibold">{sequenceAudit.totalMissing.toLocaleString()}</strong> missing LPM numbers across <strong className="text-slate-800 font-semibold">{sequenceAudit.gaps.length}</strong> sequence gap{sequenceAudit.gaps.length > 1 ? 's' : ''} (surveyed sequence: LPM {sequenceAudit.min} to {sequenceAudit.max}). Gaps indicate possibly unsurveyed, missing, or omitted parcels.
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-3">
                <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <h5 className="text-xs font-bold text-emerald-800">LPM Sequence Perfect</h5>
                  <p className="text-xs text-emerald-600 mt-0.5">
                    Continuous sequential order from min (LPM {sequenceAudit.min}) to max (LPM {sequenceAudit.max}). Zero omitted sequence numbers.
                  </p>
                </div>
              </div>
            )}
          </div>

          {sequenceAudit.gaps.length > 0 && (
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">
                  List of Missing LPM Sequences ({sequenceAudit.gaps.length} {sequenceAudit.gaps.length === 1 ? 'Gap Range' : 'Gap Ranges'})
                </span>
                <span className="text-[11px] font-bold text-amber-800 bg-amber-100/80 px-2 py-0.5 rounded-md border border-amber-200 font-mono">
                  {sequenceAudit.totalMissing.toLocaleString()} missing LPMs
                </span>
              </div>

              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {sequenceAudit.gaps.map((gap, idx) => (
                  <div 
                    key={`${gap.from}-${gap.to}-${idx}`}
                    className="flex items-center justify-between p-3 bg-amber-50/80 border border-amber-200/90 rounded-xl text-xs hover:bg-amber-100/70 transition shadow-2xs"
                  >
                    <div className="flex items-center space-x-2 font-mono">
                      <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                      {gap.from === gap.to ? (
                        <span className="font-bold text-amber-950">
                          LPM Number <span className="font-extrabold text-amber-900 bg-amber-200/60 px-1.5 py-0.5 rounded">{gap.from}</span> is missing
                        </span>
                      ) : (
                        <span className="font-bold text-amber-950">
                          From LPM Number <span className="font-extrabold text-amber-900 bg-amber-200/60 px-1.5 py-0.5 rounded">{gap.from}</span> to <span className="font-extrabold text-amber-900 bg-amber-200/60 px-1.5 py-0.5 rounded">{gap.to}</span> is missing
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 ml-3 px-2 py-0.5 bg-white border border-amber-300 text-amber-800 font-bold text-[11px] rounded-md font-mono shadow-2xs">
                      {gap.count === 1 ? '1 missing' : `${gap.count.toLocaleString()} missing`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Duplicate LPM Numbers */}
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 space-y-4">
          <div>
            <h4 className="text-md font-bold text-slate-800 flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-emerald-600" />
              Duplicate LPM Registers (Pivot 1)
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Overlapping mapping checks. Flags single LPM numbers registered to multiple independent land owners.
            </p>
          </div>

          <div className="w-full overflow-x-auto border border-slate-100 rounded-xl max-h-80 overflow-y-auto">
            <table className="w-full min-w-max table-auto text-left border-collapse">
              <thead>
                <tr className="bg-slate-800 text-white text-[10px] font-bold uppercase tracking-wider">
                  <th className="py-2.5 px-3 rounded-tl-xl">Duplicate LPM</th>
                  <th className="py-2.5 px-3 text-center">Registrations</th>
                  <th className="py-2.5 px-3">Surveys</th>
                  <th className="py-2.5 px-3 rounded-tr-xl">Associated Owners & Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                {duplicateLPMs.length > 0 ? (
                  duplicateLPMs.map(dup => (
                    <tr key={dup.lpmNo} className="bg-rose-50/20 hover:bg-rose-50/40">
                      <td className="py-3 px-3 font-mono font-bold text-rose-700">LPM {dup.lpmNo}</td>
                      <td className="py-3 px-3 text-center font-bold text-rose-600">{dup.count}</td>
                      <td className="py-3 px-3">{dup.surveys}</td>
                      <td className="py-3 px-3 text-slate-500 font-medium text-[11px]" title={dup.details}>
                        {dup.details}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-slate-400">
                      <div className="flex flex-col items-center justify-center space-y-1">
                        <CheckCircle className="w-5 h-5 text-emerald-500" />
                        <span className="font-semibold text-emerald-800 text-xs">Zero Duplicate LPMs</span>
                        <span className="text-[10px] text-slate-400">Land Parcel Map boundaries are uniquely registered.</span>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Joint Cultivators Audit List */}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 space-y-4">
        <div>
          <h4 className="text-md font-bold text-slate-800 flex items-center gap-2">
            <Users className="w-5 h-5 text-emerald-600" />
            Joint Cultivators Registry (VBA Pivot 24)
          </h4>
          <p className="text-xs text-slate-500 mt-0.5">
            Summarizes land parcels held under joint tenancy or mutual cultivation crops. Perfect mapping of joint enjoyment ratios.
          </p>
        </div>

        <div className="w-full overflow-x-auto border border-slate-100 rounded-xl">
          <table className="w-full min-w-max table-auto text-left border-collapse">
            <thead>
              <tr className="bg-slate-800 text-white text-[11px] font-bold uppercase tracking-wider">
                <th className="py-3 px-4 rounded-tl-xl">LPM No</th>
                <th className="py-3 px-4">Survey No</th>
                <th className="py-3 px-4">Khata No</th>
                <th className="py-3 px-4">Joint Cultivators</th>
                <th className="py-3 px-4">Relation Names</th>
                <th className="py-3 px-4 text-center font-bold">Owners Count</th>
                <th className="py-3 px-4 text-right rounded-tr-xl">Combined Extent (Ac)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
              {jointGroups.length > 0 ? (
                jointGroups.map((g, idx) => (
                  <tr key={`${g.surveyNo}-${g.khataNo}-${idx}`} className="hover:bg-slate-50 transition">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-800">LPM {g.lpmNo}</td>
                    <td className="py-3 px-4 font-semibold">{g.surveyNo}</td>
                    <td className="py-3 px-4">{g.khataNo}</td>
                    <td className="py-3 px-4 font-medium text-emerald-700">{g.pattadars}</td>
                    <td className="py-3 px-4 text-slate-500 italic">{g.relations}</td>
                    <td className="py-3 px-4 text-center font-bold text-slate-700">{g.count}</td>
                    <td className="py-3 px-4 text-right font-bold text-slate-800">{g.totalExtent.toFixed(3)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-slate-400">
                    No Joint cultivation records detected.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

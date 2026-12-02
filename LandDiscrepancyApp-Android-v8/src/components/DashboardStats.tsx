import React from 'react';
import { motion } from 'motion/react';
import { 
  TrendingDown, 
  MapPin, 
  Layers, 
  FileCheck, 
  AlertTriangle, 
  Users,
  Percent,
  TrendingUp
} from 'lucide-react';
import { 
  ResponsiveContainer, 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  Tooltip, 
  Legend, 
  PieChart, 
  Pie, 
  Cell 
} from 'recharts';
import { DiscrepancySummary, LandRecord } from '../types';
import { isDeletedByOfficerRemark } from '../utils/reconciler';

interface DashboardStatsProps {
  summary: DiscrepancySummary;
  records: LandRecord[];
}

export default function DashboardStats({ summary, records }: DashboardStatsProps) {
  // Exclude records with (Deleted by JC & Deleted by MRO & Deleted by RDO) under remarks column
  const activeDlrRecords = records.filter(r => r.isDlr && !isDeletedByOfficerRemark(r));
  const excludedDeletedCount = records.filter(r => r.isDlr && isDeletedByOfficerRemark(r)).length;

  // Compute error rate
  const totalDlrAcreage = summary.totalAcreageDLR;
  const totalAdangalAcreage = summary.totalAcreageAdangal;
  const acreageDiff = Math.abs(totalDlrAcreage - totalAdangalAcreage);
  const errorRatePercent = totalDlrAcreage > 0 
    ? (summary.totalMismatches / Math.max(1, records.length - excludedDeletedCount)) * 100 
    : 0;

  // Prepare data for Recharts: Land Nature Breakdown (DLR) - unique LPM extent only once
  const natureCounts: Record<string, number> = {};
  const seenLpms = new Set<string>();
  const uniqueDlrRecords: LandRecord[] = [];

  activeDlrRecords.forEach(r => {
    const lpm = (r.lpmNo || '').trim();
    if (lpm && lpm !== '---') {
      if (!seenLpms.has(lpm)) {
        seenLpms.add(lpm);
        uniqueDlrRecords.push(r);
      }
    } else {
      uniqueDlrRecords.push(r);
    }
  });

  uniqueDlrRecords.forEach(r => {
    const nat = (r.landNatureSub || r.landNatureBroad || r.landNature || 'Other').trim();
    const val = r.lpmNoExtent !== undefined ? r.lpmNoExtent : r.extent;
    natureCounts[nat] = (natureCounts[nat] || 0) + val;
  });

  const natureChartData = Object.entries(natureCounts).map(([name, value]) => ({
    name,
    value: Math.round(value * 1000) / 1000
  }));

  // Colors for Pie Chart
  const COLORS = ['#10b981', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6', '#6b7280', '#ec4899'];

  // Prepare data for Recharts: Land Nature Broad & Land Classification Broad Extent
  const natureBroadExtents: Record<string, number> = {};
  const classificationBroadExtents: Record<string, number> = {};

  uniqueDlrRecords.forEach(r => {
    const val = r.lpmNoExtent !== undefined ? r.lpmNoExtent : r.extent;

    const nat = (r.landNatureBroad || r.landNature || 'Other').trim();
    if (nat) {
      natureBroadExtents[nat] = (natureBroadExtents[nat] || 0) + val;
    }

    const cls = (r.landClassificationBroad || r.landClassification || 'Other').trim();
    if (cls) {
      classificationBroadExtents[cls] = (classificationBroadExtents[cls] || 0) + val;
    }
  });

  const broadCategories = Array.from(
    new Set([...Object.keys(natureBroadExtents), ...Object.keys(classificationBroadExtents)])
  );

  const broadCategoryChartData = broadCategories.map(cat => ({
    category: cat,
    'Land Nature (Broad)': Math.round((natureBroadExtents[cat] || 0) * 1000) / 1000,
    'Land Classification (Broad)': Math.round((classificationBroadExtents[cat] || 0) * 1000) / 1000,
  }));

  const statCards = [
    {
      title: 'Total Audited LPMs',
      value: summary.totalLPMCount,
      sub: 'Unique Land Parcel Maps',
      icon: MapPin,
      color: 'text-emerald-600 bg-emerald-50 border-emerald-100',
    },
    {
      title: 'Total Surveyed (DLR)',
      value: `${summary.totalAcreageDLR.toFixed(3)} Ac`,
      sub: `Adangal Enjoyers: ${summary.totalAcreageAdangal.toFixed(3)} Ac`,
      icon: Layers,
      color: 'text-blue-600 bg-blue-50 border-blue-100',
    },
    {
      title: 'Acreage Variance',
      value: `${acreageDiff.toFixed(3)} Ac`,
      sub: totalDlrAcreage > totalAdangalAcreage ? 'DLR Excess' : 'Adangal Excess',
      icon: acreageDiff > 10 ? TrendingUp : TrendingDown,
      color: acreageDiff > 0.01 ? 'text-amber-600 bg-amber-50 border-amber-100' : 'text-slate-600 bg-slate-50 border-slate-100',
    },
    {
      title: 'Total Discrepancies',
      value: summary.totalMismatches,
      sub: `${errorRatePercent.toFixed(1)}% Audit Error Rate`,
      icon: AlertTriangle,
      color: summary.totalMismatches > 0 ? 'text-red-600 bg-red-50 border-red-100' : 'text-emerald-600 bg-emerald-50 border-emerald-100',
    }
  ];

  return (
    <div className="space-y-6">
      {/* Stat Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map((card, i) => (
          <motion.div
            key={card.title}
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.08 }}
            className={`p-5 rounded-2xl border ${card.color} flex items-center justify-between shadow-sm`}
          >
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{card.title}</p>
              <h3 className="text-2xl font-bold mt-1 text-slate-800 tracking-tight">{card.value}</h3>
              <p className="text-xs text-slate-400 mt-1">{card.sub}</p>
            </div>
            <div className="p-3 rounded-xl bg-white/80 shadow-xs">
              <card.icon className="w-6 h-6" />
            </div>
          </motion.div>
        ))}
      </div>

      {excludedDeletedCount > 0 && (
        <div className="bg-amber-50/80 border border-amber-200/80 rounded-xl px-4 py-2.5 text-xs text-amber-800 flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-2">
            <span className="font-bold uppercase tracking-wider text-[10px] bg-amber-200/80 text-amber-900 px-2 py-0.5 rounded shrink-0">
              Authority Exclusion Active
            </span>
            <span>
              <strong>{excludedDeletedCount}</strong> DLR parcel(s) with remarks <code>(Deleted by JC &amp; Deleted by MRO &amp; Deleted by RDO)</code> are excluded from Executive Stats to preserve accurate sum of extent covered.
            </span>
          </div>
        </div>
      )}

      {/* Charts Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Bar Chart: Acreage Comparison */}
        <motion.div 
          initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          className="lg:col-span-2 bg-white p-6 rounded-2xl border border-slate-100 shadow-xs flex flex-col justify-between"
        >
          <div>
            <h4 className="text-md font-bold text-slate-800 tracking-tight">Land Nature & Land Classification Acreage Analysis</h4>
            <p className="text-xs text-slate-500 mt-0.5">Comparing total extent (Ac) on Y-axis across Land Nature Broad Categories and Land Classification Broad Categories on X-axis</p>
          </div>
          <div className="h-80 w-full mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={broadCategoryChartData} margin={{ top: 10, right: 10, left: -10, bottom: 25 }}>
                <XAxis dataKey="category" tick={{ fontSize: 11, fill: '#64748b' }} interval={0} angle={-15} textAnchor="end" height={45} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} label={{ value: 'Extent (Ac)', angle: -90, position: 'insideLeft', fontSize: 11, fill: '#64748b', offset: 10 }} />
                <Tooltip contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0', fontSize: '12px' }} />
                <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '10px' }} />
                <Bar dataKey="Land Nature (Broad)" fill="#10b981" radius={[4, 4, 0, 0]} name="Land Nature Broad Extent (Ac)" />
                <Bar dataKey="Land Classification (Broad)" fill="#3b82f6" radius={[4, 4, 0, 0]} name="Land Classification Broad Extent (Ac)" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </motion.div>

        {/* Pie Chart: Land Nature Breakdown */}
        <motion.div 
          initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.1 }}
          className="bg-white p-6 rounded-2xl border border-slate-100 shadow-xs flex flex-col justify-between"
        >
          <div>
            <h4 className="text-md font-bold text-slate-800 tracking-tight">Land Portfolio Distribution</h4>
            <p className="text-xs text-slate-500 mt-0.5">Distribution of surveyed village acreage by Land Nature sub-categories</p>
          </div>
          <div className="h-64 w-full mt-4 relative flex items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={natureChartData}
                  cx="50%"
                  cy="50%"
                  innerRadius={60}
                  outerRadius={80}
                  paddingAngle={3}
                  dataKey="value"
                >
                  {natureChartData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0', fontSize: '12px' }} />
              </PieChart>
            </ResponsiveContainer>
            {/* Center label */}
            <div className="absolute text-center">
              <span className="block text-xs font-semibold text-slate-400">Total Acres</span>
              <span className="block text-lg font-bold text-slate-700">{totalDlrAcreage.toFixed(2)}</span>
            </div>
          </div>
          {/* Legend */}
          <div className="grid grid-cols-2 gap-2 mt-2 text-[11px] text-slate-500 overflow-y-auto max-h-24">
            {natureChartData.map((item, i) => (
              <div key={item.name} className="flex items-center space-x-1.5">
                <span className="w-2.5 h-2.5 rounded-full inline-block shrink-0" style={{ backgroundColor: COLORS[i % COLORS.length] }}></span>
                <span className="truncate">{item.name}: <strong className="text-slate-700">{item.value}</strong></span>
              </div>
            ))}
          </div>
        </motion.div>
      </div>

      {/* Discrepancy Breakdown Section */}
      <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-xs">
        <h4 className="text-sm font-bold text-slate-800 uppercase tracking-wider text-slate-500 mb-4">Reconciliation Discrepancy Breakdown</h4>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          <div className="p-4 rounded-xl bg-red-50/50 border border-red-100/50">
            <span className="text-xs font-medium text-red-500">Extent Mismatches</span>
            <p className="text-2xl font-bold text-red-700 mt-1">{summary.extentMismatches}</p>
          </div>
          <div className="p-4 rounded-xl bg-orange-50/50 border border-orange-100/50">
            <span className="text-xs font-medium text-orange-500">Category Mismatches</span>
            <p className="text-2xl font-bold text-orange-700 mt-1">{summary.categoryMismatches}</p>
          </div>
          <div className="p-4 rounded-xl bg-amber-50/50 border border-amber-100/50">
            <span className="text-xs font-medium text-amber-500">Khata Mismatches</span>
            <p className="text-2xl font-bold text-amber-700 mt-1">{summary.khataMismatches}</p>
          </div>
          <div className="p-4 rounded-xl bg-purple-50/50 border border-purple-100/50">
            <span className="text-xs font-medium text-purple-500">Orphan Adangal</span>
            <p className="text-2xl font-bold text-purple-700 mt-1">{summary.orphanAdangalCount}</p>
          </div>
          <div className="p-4 rounded-xl bg-rose-50/50 border border-rose-100/50 col-span-2 md:col-span-1">
            <span className="text-xs font-medium text-rose-500">Orphan DLR</span>
            <p className="text-2xl font-bold text-rose-700 mt-1">{summary.orphanDLRCount}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

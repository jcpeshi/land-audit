import React, { useState } from 'react';
import { Sparkles, Brain, Clipboard, HelpCircle, AlertCircle, RefreshCw, FileText, Download } from 'lucide-react';
import { DiscrepancySummary, ReconciledRecord, LandRecord, ShpRecord } from '../types';
import { RuleViolation } from '../utils/reconciler';
import { generateAll30Reports } from '../utils/reportGenerator';
import { exportMultiSheetWorkbook } from '../utils/excelParser';

interface AIAuditorProps {
  summary: DiscrepancySummary;
  reconciled: ReconciledRecord[];
  violations: RuleViolation[];
  records: LandRecord[];
  vba1Reconciled: ReconciledRecord[];
  shpRecords?: ShpRecord[];
}

export default function AIAuditor({ summary, reconciled, violations, records, vba1Reconciled, shpRecords = [] }: AIAuditorProps) {
  const [report, setReport] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [isExporting, setIsExporting] = useState<boolean>(false);

  const generateAIReport = async () => {
    setLoading(true);
    setError('');
    setReport('');

    try {
      // Pick top discrepancies to prevent token bloat
      const topDiscrepancies = reconciled
        .filter(r => r.status !== 'OK')
        .slice(0, 15)
        .map(r => ({
          surveyNo: r.surveyNo,
          khataNo: r.khataNo,
          status: r.status,
          difference: r.difference,
          remarks: r.remarks
        }));

      const topViolations = violations
        .slice(0, 15)
        .map(v => ({
          ruleName: v.ruleName,
          lpmNo: v.lpmNo,
          pattadarName: v.pattadarName,
          valueFound: v.valueFound,
          description: v.description
        }));

      const response = await fetch('/api/audit-summary', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          stats: summary,
          discrepancies: topDiscrepancies,
          violations: topViolations
        }),
      });

      if (!response.ok) {
        throw new Error('Server returned an error while generating report');
      }

      const data = await response.json();
      setReport(data.report || 'No audit report generated.');
    } catch (err: any) {
      console.error(err);
      setError(err.message || 'Failed to communicate with Gemini AI auditor backend.');
    } finally {
      setLoading(false);
    }
  };

  const handleExportAll = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const sheets = generateAll30Reports(records, reconciled, violations, summary, vba1Reconciled, shpRecords);
      await exportMultiSheetWorkbook(
        sheets.map(sh => ({
          name: sh.name,
          headers: sh.headers,
          data: sh.data
        })),
        `Village_Comprehensive_${sheets.length}_Sheet_Land_Audit`
      );
    } catch (err: any) {
      console.error('Export error:', err);
    } finally {
      setIsExporting(false);
    }
  };

  // Simple, custom high-performance markdown parser to protect dependencies and speed up rendering
  const renderMarkdown = (text: string) => {
    return text.split('\n').map((line, idx) => {
      let trimmed = line.trim();

      // Headers
      if (trimmed.startsWith('### ')) {
        return <h5 key={idx} className="text-sm font-bold text-slate-800 mt-4 mb-2">{trimmed.replace('### ', '')}</h5>;
      }
      if (trimmed.startsWith('## ')) {
        return <h4 key={idx} className="text-md font-bold text-slate-900 border-b border-slate-100 pb-1 mt-6 mb-3">{trimmed.replace('## ', '')}</h4>;
      }
      if (trimmed.startsWith('# ')) {
        return <h3 key={idx} className="text-lg font-black text-slate-950 mt-8 mb-4">{trimmed.replace('# ', '')}</h3>;
      }

      // Bullet points
      if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
        return (
          <ul key={idx} className="list-disc list-inside pl-4 text-slate-600 space-y-1.5 my-1">
            <li>{parseInlineBold(trimmed.substring(2))}</li>
          </ul>
        );
      }

      // Numbered lists
      if (/^\d+\.\s/.test(trimmed)) {
        const matches = trimmed.match(/^(\d+)\.\s(.*)/);
        if (matches) {
          return (
            <ol key={idx} className="list-decimal list-inside pl-4 text-slate-600 space-y-1.5 my-1">
              <li value={parseInt(matches[1])}>{parseInlineBold(matches[2])}</li>
            </ol>
          );
        }
      }

      // Plain paragraph
      if (trimmed.length === 0) return <div key={idx} className="h-2" />;
      return <p key={idx} className="text-xs text-slate-600 leading-relaxed my-2">{parseInlineBold(line)}</p>;
    });
  };

  // Helper to parse **bold** text inline
  const parseInlineBold = (text: string) => {
    const parts = text.split(/\*\*([^*]+)\*\*/g);
    return parts.map((part, i) => {
      if (i % 2 === 1) {
        return <strong key={i} className="font-bold text-slate-800">{part}</strong>;
      }
      return part;
    });
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h4 className="text-md font-bold text-slate-800 flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-emerald-600 animate-pulse" />
            AI-Powered Village Land Revenue Auditor
          </h4>
          <p className="text-xs text-slate-500 mt-0.5">
            Leverage Google Gemini 3.5 Flash to automatically compile an executive revenue summary, legal risk assessment, and field correction recommendations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleExportAll}
            disabled={isExporting}
            className={`inline-flex items-center justify-center space-x-2 px-4 py-2.5 rounded-xl text-xs font-bold transition shadow-xs ${
              isExporting 
                ? 'bg-slate-700 text-slate-300 cursor-not-allowed' 
                : 'bg-slate-900 hover:bg-slate-800 text-white cursor-pointer'
            }`}
            title="Download full 37-sheet Excel workbook with auto-fitted columns"
          >
            {isExporting ? (
              <>
                <RefreshCw className="w-4 h-4 text-emerald-400 animate-spin" />
                <span>Exporting 37 Sheets...</span>
              </>
            ) : (
              <>
                <Download className="w-4 h-4 text-emerald-400" />
                <span>Export Multi-Sheet Workbook (.xlsx)</span>
              </>
            )}
          </button>

          {!report && !loading && (
            <button
              onClick={generateAIReport}
              className="inline-flex items-center justify-center space-x-2 px-5 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white rounded-xl text-xs font-bold transition shadow-md cursor-pointer"
            >
              <Brain className="w-4 h-4 animate-bounce" />
              <span>Draft Executive Audit Summary</span>
            </button>
          )}
        </div>
      </div>

      {/* Loading State */}
      {loading && (
        <div className="flex flex-col items-center justify-center py-16 space-y-4 text-center">
          <div className="relative">
            <div className="w-12 h-12 border-4 border-slate-200 border-t-emerald-600 rounded-full animate-spin"></div>
            <Brain className="w-5 h-5 text-emerald-600 absolute top-3.5 left-3.5 animate-pulse" />
          </div>
          <div className="space-y-1">
            <h5 className="text-xs font-bold text-slate-700">Gemini Land Auditor drafting report...</h5>
            <p className="text-[11px] text-slate-400 max-w-sm">
              Analyzing acreages, cross-matching khata sequences, auditing land classifications and cataloging Aadhaar rule violations. Please stand by.
            </p>
          </div>
        </div>
      )}

      {/* Error state */}
      {error && (
        <div className="p-4 bg-red-50 border border-red-100 rounded-xl flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
          <div>
            <h5 className="text-xs font-bold text-red-800">Draft Generation Failed</h5>
            <p className="text-xs text-red-600 mt-0.5">{error}</p>
            <button
              onClick={generateAIReport}
              className="mt-2 text-xs font-semibold text-red-700 hover:underline flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" /> Retry Audit Drafting
            </button>
          </div>
        </div>
      )}

      {/* Report Viewer */}
      {report && (
        <div className="space-y-4 animate-fade-in">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-400 uppercase tracking-wider">
              <FileText className="w-4 h-4" /> Official Draft Report
            </span>

            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  navigator.clipboard.writeText(report);
                  alert('AI Report copied to clipboard!');
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-medium transition cursor-pointer"
              >
                <Clipboard className="w-3.5 h-3.5" /> Copy Draft
              </button>
              <button
                onClick={generateAIReport}
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg text-xs font-medium transition cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh Draft
              </button>
            </div>
          </div>

          <div className="p-6 bg-slate-50/50 rounded-2xl border border-slate-100 max-h-[500px] overflow-y-auto font-sans shadow-inner">
            <div className="prose prose-sm prose-slate max-w-none text-slate-800">
              {renderMarkdown(report)}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

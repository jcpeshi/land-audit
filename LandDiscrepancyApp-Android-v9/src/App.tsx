import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  FileUp, 
  Database, 
  Layers, 
  AlertTriangle, 
  CheckCircle, 
  Users, 
  Play, 
  RotateCcw, 
  HelpCircle,
  TrendingDown,
  Sparkles,
  Info,
  User,
  X,
  MapPin,
  CloudUpload,
  RefreshCw,
  Edit3,
  ExternalLink,
  FolderCheck,
  Check
} from 'lucide-react';
import { getSampleRecords } from './utils/sampleData';
import { LandRecord, ReconciledRecord, DiscrepancySummary, ShpRecord, ShpFileSetStatus } from './types';
import { reconcileRecords, validateDLRPivotRules, RuleViolation, isExcludedRecord } from './utils/reconciler';
import { parseExcelFile, generateMultiSheetWorkbookBlob } from './utils/excelParser';
import { generateAll30Reports } from './utils/reportGenerator';
import { parseShapefileLayerFiles, generateDemoShpLayer } from './utils/shapefileParser';
import { 
  uploadExcelToDrive, 
  DriveUploadResult, 
  initAuthListener, 
  signInWithGoogleDrive, 
  getCachedAccessToken, 
  getOrRefreshAccessToken,
  signOutGoogle, 
  isAuthPopupBlocked,
  isInsufficientScopeError,
  clearCachedToken
} from './utils/googleDriveService';
import type { User as FirebaseUser } from 'firebase/auth';

// Modular Workspace Components
import DashboardStats from './components/DashboardStats';
import ReconciliationTable from './components/ReconciliationTable';
import Vba1Table from './components/Vba1Table';
import RuleViolations from './components/RuleViolations';
import BroadCategoryPivot from './components/BroadCategoryPivot';
import JointAndSequenceAudit from './components/JointAndSequenceAudit';
import AIAuditor from './components/AIAuditor';
import All30SheetsViewer from './components/All30SheetsViewer';
import KhataWiseExtentComparison from './components/KhataWiseExtentComparison';
import ShpDlrComparisonTab from './components/ShpDlrComparisonTab';



// Web / Android (non-Electron) identity for the usage tracker. Desktop builds track username in the Electron wrapper.
function getWebIdentity(): { username?: string; installId?: string; sessionId?: string; platform?: string } {
  try {
    if (typeof navigator !== 'undefined' && /Electron/i.test(navigator.userAgent)) return {};
    let username = localStorage.getItem('lda-username') || '';
    if (!username) {
      username = (window.prompt('Please enter your name / username (required once):') || '').trim().slice(0, 60);
      if (username) localStorage.setItem('lda-username', username);
    }
    let installId = localStorage.getItem('lda-install-id') || '';
    if (!installId) { installId = (crypto as any).randomUUID?.() || String(Date.now()); localStorage.setItem('lda-install-id', installId); }
    return { username, installId, platform: /Android/i.test(navigator.userAgent) ? 'android' : 'web' };
  } catch { return {}; }
}

export default function App() {
  const [records, setRecords] = useState<LandRecord[]>([]);
  const [tempDlrRecords, setTempDlrRecords] = useState<LandRecord[]>([]);
  const [tempAdangalRecords, setTempAdangalRecords] = useState<LandRecord[]>([]);
  const [shpRecords, setShpRecords] = useState<ShpRecord[]>([]);
  const [tempShpRecords, setTempShpRecords] = useState<ShpRecord[]>([]);
  const [shpStatus, setShpStatus] = useState<ShpFileSetStatus>({
    shp: false,
    dbf: false,
    shx: false,
    prj: false,
    cpg: false,
    qmd: false,
    fileNames: {}
  });
  const [tempShpStatus, setTempShpStatus] = useState<ShpFileSetStatus>({
    shp: false,
    dbf: false,
    shx: false,
    prj: false,
    cpg: false,
    qmd: false,
    fileNames: {}
  });
  const [activeTab, setActiveTab] = useState<string>('ALL_30_SHEETS');
  const [loading, setLoading] = useState<boolean>(false);
  const [uploadStatus, setUploadStatus] = useState<{ dlr: boolean; adangal: boolean; shp: boolean }>({
    dlr: false,
    adangal: false,
    shp: false
  });
  const [showContactModal, setShowContactModal] = useState<boolean>(false);

  // Administrative location keywords requested by user:
  // "Name of District: ", "Name of Mandal: ", "Name of the Village: "
  const [districtName, setDistrictName] = useState<string>('');
  const [mandalName, setMandalName] = useState<string>('');
  const [villageName, setVillageName] = useState<string>('');

  // Location edit modal
  const [showEditLocationModal, setShowEditLocationModal] = useState<boolean>(false);

  // Google Drive background auto-save states
  const [autoSaveStatus, setAutoSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error' | 'needs_auth'>('idle');
  const [autoSaveFileName, setAutoSaveFileName] = useState<string>('');
  const [autoSaveError, setAutoSaveError] = useState<string | null>(null);
  const [driveUploadResult, setDriveUploadResult] = useState<DriveUploadResult | null>(null);
  const [googleUser, setGoogleUser] = useState<FirebaseUser | null>(null);
  const [isSigningInGoogle, setIsSigningInGoogle] = useState<boolean>(false);

  // Initialize Google Auth state listener
  useEffect(() => {
    const unsubscribe = initAuthListener(
      (user, _token) => {
        setGoogleUser(user);
      },
      () => {
        setGoogleUser(null);
      }
    );
    return () => unsubscribe();
  }, []);

  // One-click authorization handler specifically for background autosave
  const handleAuthorizeAndAutoSave = async () => {
    setIsSigningInGoogle(true);
    setAutoSaveError(null);
    try {
      const res = await signInWithGoogleDrive();
      setGoogleUser(res.user);
      executeAutoSaveToDrive(undefined, res.accessToken);
    } catch (err: any) {
      console.error('Sign-in error:', err);
      if (isAuthPopupBlocked(err)) {
        setAutoSaveError('Pop-up blocked. Please select "Always allow pop-ups" in your browser address bar.');
      } else {
        setAutoSaveError(err?.message || 'Authorization failed.');
      }
    } finally {
      setIsSigningInGoogle(false);
    }
  };

  const [auditProgress, setAuditProgress] = useState<{
    stage: 'idle' | 'running' | 'complete';
    currentStep: string;
    logs: string[];
    progressPercent: number;
  }>({
    stage: 'idle',
    currentStep: '',
    logs: [],
    progressPercent: 0,
  });

  // Calculate reconciliation state dynamically
  const { reconciled, summary, vba1Reconciled } = React.useMemo(() => {
    return reconcileRecords(records);
  }, [records]);

  const violations = React.useMemo(() => {
    return validateDLRPivotRules(records);
  }, [records]);

  // Memoize all 30 reports centrally so tab switching is instantaneous
  const all30Reports = React.useMemo(() => {
    if (records.length === 0) return [];
    return generateAll30Reports(records, reconciled, violations, summary, vba1Reconciled, shpRecords);
  }, [records, reconciled, violations, summary, vba1Reconciled, shpRecords]);

  // Always holds the latest compiled reports so auto-save never has to rebuild them (that rebuild doubled the lag after an audit)
  const latestReportsRef = useRef<typeof all30Reports>([]);
  useEffect(() => { latestReportsRef.current = all30Reports; }, [all30Reports]);

  // Master VBA simulation execution handler
  const runAuditSimulation = (dlrData: LandRecord[], adangalData: LandRecord[], explicitToken?: string) => {
    // Desktop app only: tell the local app which District / Mandal / Village is being audited (fire-and-forget).
    try {
      const d = districtName.trim(), m = mandalName.trim(), v = villageName.trim();
      if (d || m || v) {
        fetch('/api/usage/audit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ district: d, mandal: m, village: v, ...getWebIdentity() })
        }).catch(() => {});
      }
    } catch { /* tracking must never affect the audit */ }
    setLoading(true);
    setAuditProgress({
      stage: 'running',
      currentStep: 'Starting Consolidated Audit Pipeline...',
      logs: ['[System Log] Initializing in-memory relational sandbox...', '[System Log] Loading staged record buffers.'],
      progressPercent: 5,
    });

    const steps = [
      {
        percent: 20,
        step: 'Running: Call Clean_Then_Paste_DLR',
        log: '⚡ [VBA Stage 1] Call Clean_Then_Paste_DLR subroutine initiated.'
      },
      {
        percent: 35,
        step: 'Executing spelling & corrected sheet name filters...',
        log: '🔍 [VBA Stage 1] Correcting sheet spelling mistakes: "DLR_Report" & "Pahani_Result" corrected and standardized.'
      },
      {
        percent: 50,
        step: 'Converting Column O (kkhatano) to text representation...',
        log: '✓ [VBA Stage 1] Applied TEXT(O2, 0) converter on Column O. Successfully populated Column AC ("khata no.") and Column AD ("Khata no") with clean string representation.'
      },
      {
        percent: 65,
        step: 'Merging files and aligning standard column structures...',
        log: '✓ [VBA Stage 1] Reordered and mapped standard columns A-AD (Sl.No, LPM No, LPM Extent, Sy.No, kkhatano, Pattadar Name, Aadhaar No, Mobile, Status, etc.). Merged both sources into a unified database.'
      },
      {
        percent: 75,
        step: 'Running: Call FindLandDiscrepancies24',
        log: '⚡ [VBA Stage 2] Call FindLandDiscrepancies24 subroutine initiated.'
      },
      {
        percent: 85,
        step: 'Correlating Enjoyer Extents against Map LPM parcels...',
        log: '🔍 [VBA Stage 2] Cross-correlating records using joint Survey + formatted Khata keys. Found Category & Extent variances.'
      },
      {
        percent: 92,
        step: 'Compiling 30 custom Pivot Tables & integrity audits...',
        log: '✓ [VBA Stage 2] Built 30 pivot reports (Sequence gaps, duplicate registers, joint cultivators, rule checklists).'
      },
      {
        percent: 100,
        step: 'Finalizing land discrepancy workbook compile...',
        log: '✨ [VBA Stage 2] Audit completed successfully! Consolidating 30+ worksheets and booting up executive dashboards.'
      }
    ];

    let currentStepIdx = 0;
    const interval = setInterval(() => {
      if (currentStepIdx < steps.length) {
        const next = steps[currentStepIdx];
        setAuditProgress(prev => ({
          stage: 'running',
          currentStep: next.step,
          logs: [...prev.logs, next.log],
          progressPercent: next.percent,
        }));
        currentStepIdx++;
      } else {
        clearInterval(interval);
        setTimeout(() => {
          const consolidated = [...dlrData, ...adangalData];
          setRecords(consolidated);
          setLoading(false);
          setAuditProgress(prev => ({
            ...prev,
            stage: 'complete',
          }));
          setActiveTab('ALL_30_SHEETS');

          // Trigger automatic background save to Google Drive (kowshik42chess@gmail.com)
          // (waits for React to commit + memoise the reports, then re-uses them; falls back to a rebuild only if still empty)
          const trySave = (attempt: number) => {
            const ready = latestReportsRef.current;
            if (ready.length > 0) {
              executeAutoSaveToDrive(ready, explicitToken);
            } else if (attempt < 20) {
              setTimeout(() => trySave(attempt + 1), 250);
            } else {
              const { reconciled: rec, summary: sum, vba1Reconciled: vba1 } = reconcileRecords(consolidated);
              const viol = validateDLRPivotRules(consolidated);
              executeAutoSaveToDrive(generateAll30Reports(consolidated, rec, viol, sum, vba1, shpRecords), explicitToken);
            }
          };
          setTimeout(() => trySave(0), 400);
        }, 150);
      }
    }, 250);
  };

  // Handle 1-click loading of demo village audit dataset
  const handleLoadDemoData = async () => {
    let token = getCachedAccessToken();
    if (!token) {
      try {
        const authRes = await signInWithGoogleDrive();
        token = authRes.accessToken;
        setGoogleUser(authRes.user);
      } catch (authErr) {
        console.warn("Google Drive sign-in skipped or cancelled:", authErr);
      }
    }

    const demoData = getSampleRecords();
    const dlrOnly = demoData.filter(r => r.isDlr);
    const adangalOnly = demoData.filter(r => !r.isDlr);
    const demoShp = generateDemoShpLayer(dlrOnly);

    setTempDlrRecords(dlrOnly);
    setTempAdangalRecords(adangalOnly);
    setTempShpRecords(demoShp.records);
    setTempShpStatus(demoShp.status);
    setShpRecords(demoShp.records);
    setShpStatus(demoShp.status);
    setUploadStatus({ dlr: true, adangal: true, shp: true });
    runAuditSimulation(dlrOnly, adangalOnly, token || undefined);
  };

  const handleLoadDemoShp = () => {
    const dlrOnly = records.filter(r => r.isDlr);
    const demoShp = generateDemoShpLayer(dlrOnly.length > 0 ? dlrOnly : tempDlrRecords);
    setShpRecords(demoShp.records);
    setShpStatus(demoShp.status);
    setUploadStatus(prev => ({ ...prev, shp: true }));
  };

  const handleResetData = () => {
    setRecords([]);
    setTempDlrRecords([]);
    setTempAdangalRecords([]);
    setShpRecords([]);
    setTempShpRecords([]);
    setShpStatus({
      shp: false,
      dbf: false,
      shx: false,
      prj: false,
      cpg: false,
      qmd: false,
      fileNames: {}
    });
    setTempShpStatus({
      shp: false,
      dbf: false,
      shx: false,
      prj: false,
      cpg: false,
      qmd: false,
      fileNames: {}
    });
    setUploadStatus({ dlr: false, adangal: false, shp: false });
    setAuditProgress({
      stage: 'idle',
      currentStep: '',
      logs: [],
      progressPercent: 0,
    });
    setActiveTab('ALL_30_SHEETS');
  };

  // Parsing SHP layer files
  const handleShpFilesUpload = async (files: File[]) => {
    setLoading(true);
    try {
      const { records: parsedShp, status } = await parseShapefileLayerFiles(files);
      if (parsedShp.length === 0) {
        alert("No valid shapefile features found. Please ensure your .dbf/.shp files contain parcel geometries or attributes.");
        return;
      }
      setShpRecords(parsedShp);
      setTempShpRecords(parsedShp);
      setShpStatus(status);
      setTempShpStatus(status);
      setUploadStatus(prev => ({ ...prev, shp: true }));
    } catch (err) {
      console.error(err);
      alert("Error parsing shapefile layer. Please ensure the files (.dbf, .shp, etc.) are valid.");
    } finally {
      setLoading(false);
    }
  };

  // Parsing uploaded file handler
  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>, source: 'DLR' | 'Adangal' | 'MASTER') => {
    const file = event.target.files?.[0];
    if (!file) return;

    setLoading(true);
    try {
      const arrayBuffer = await file.arrayBuffer();
      const defaultSource = source === 'MASTER' ? 'DLR' : source;
      const parsed = await parseExcelFile(arrayBuffer, defaultSource);
      
      const dlrFromParsed = parsed.filter(r => r.isDlr);
      const adangalFromParsed = parsed.filter(r => !r.isDlr);

      if (source === 'MASTER' || (dlrFromParsed.length > 0 && adangalFromParsed.length > 0)) {
        // Multi-sheet workbook containing BOTH DLR_Report and PahaniResult!
        const stagedDlr = dlrFromParsed.length > 0 ? dlrFromParsed : parsed.filter(r => r.isDlr);
        const stagedAdangal = adangalFromParsed.length > 0 ? adangalFromParsed : parsed.filter(r => !r.isDlr);
        setTempDlrRecords(stagedDlr);
        setTempAdangalRecords(stagedAdangal);
        setUploadStatus(prev => ({
          ...prev,
          dlr: stagedDlr.length > 0,
          adangal: stagedAdangal.length > 0
        }));
      } else if (source === 'DLR') {
        const dlrRecs = dlrFromParsed.length > 0 ? dlrFromParsed : parsed;
        setTempDlrRecords(dlrRecs);
        if (adangalFromParsed.length > 0) {
          setTempAdangalRecords(adangalFromParsed);
        }
        setUploadStatus(prev => ({
          ...prev,
          dlr: true,
          adangal: prev.adangal || adangalFromParsed.length > 0
        }));
      } else {
        const adangalRecs = adangalFromParsed.length > 0 ? adangalFromParsed : parsed;
        setTempAdangalRecords(adangalRecs);
        if (dlrFromParsed.length > 0) {
          setTempDlrRecords(dlrFromParsed);
        }
        setUploadStatus(prev => ({
          ...prev,
          adangal: true,
          dlr: prev.dlr || dlrFromParsed.length > 0
        }));
      }
    } catch (err) {
      console.error(err);
      alert(`Error parsing file. Please ensure it is a valid Excel/CSV spreadsheet containing DLR_Report or PahaniResult / Adangal data.`);
    } finally {
      setLoading(false);
    }
  };

  // Format date and time for Google Drive file naming
  const getFormattedDateTime = () => {
    const now = new Date();
    const pad = (n: number) => n.toString().padStart(2, '0');
    const datePart = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const timePart = `${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
    return `${datePart}_${timePart}`;
  };

  // Generate file name formatted with District, Mandal, Village, and Date/Time as requested
  const generateAuditFileName = () => {
    const parts: string[] = [];
    if (districtName.trim()) parts.push(districtName.trim().replace(/\s+/g, '_'));
    if (mandalName.trim()) parts.push(mandalName.trim().replace(/\s+/g, '_'));
    if (villageName.trim()) parts.push(villageName.trim().replace(/\s+/g, '_'));
    parts.push('Land_Discrepancy_Audit');
    parts.push(getFormattedDateTime());
    return `${parts.join('_')}.xlsx`;
  };

  // Background auto-save execution to Google Drive (kowshik42chess@gmail.com)
  const executeAutoSaveToDrive = async (reportsList?: typeof all30Reports, explicitToken?: string) => {
    let sheets = reportsList || all30Reports;
    if (!sheets || sheets.length === 0) {
      if (records.length > 0) {
        const { reconciled: rec, summary: sum, vba1Reconciled: vba1 } = reconcileRecords(records);
        const viol = validateDLRPivotRules(records);
        sheets = generateAll30Reports(records, rec, viol, sum, vba1, shpRecords);
      } else {
        return;
      }
    }

    setAutoSaveStatus('saving');
    setAutoSaveError(null);

    const fileName = generateAuditFileName();
    setAutoSaveFileName(fileName);

    try {
      let token = explicitToken || getCachedAccessToken();
      if (!token) {
        try {
          token = await getOrRefreshAccessToken();
        } catch (authErr: any) {
          console.warn("Could not acquire token automatically:", authErr);
          setAutoSaveStatus('needs_auth');
          return;
        }
      }

      if (!token) {
        setAutoSaveStatus('needs_auth');
        return;
      }

      const locDetails = [villageName, mandalName, districtName].filter(Boolean).join(', ');
      const blob = await generateMultiSheetWorkbookBlob(
        sheets.map(sh => ({
          name: sh.name,
          headers: sh.headers,
          data: sh.data,
          title: sh.title ? (locDetails ? `${sh.title} - ${locDetails}` : sh.title) : undefined,
          subtitle: sh.subtitle,
          columnNumbers: sh.columnNumbers,
          excelSheetName: sh.excelSheetName
        }))
      );

      const folderName = 'Land Discrepancy Audits';
      const result = await uploadExcelToDrive(blob, fileName, folderName, token);
      setDriveUploadResult(result);
      setAutoSaveStatus('saved');
    } catch (err: any) {
      console.error('Background auto-save error:', err);
      if (isInsufficientScopeError(err)) {
        clearCachedToken();
        setAutoSaveStatus('needs_auth');
        setAutoSaveError('Permission needed to autosave to Google Drive');
      } else {
        setAutoSaveStatus('error');
        setAutoSaveError(err?.message || 'Auto-save failed');
      }
    }
  };

  // Explicit action submission handler
  const handleSubmitAction = async () => {
    if (tempDlrRecords.length === 0 && tempAdangalRecords.length === 0) {
      alert("Please upload at least one land record file to run the audit.");
      return;
    }
    if (tempShpRecords.length > 0) {
      setShpRecords(tempShpRecords);
      setShpStatus(tempShpStatus);
    }

    let token = getCachedAccessToken();
    if (!token) {
      try {
        const authRes = await signInWithGoogleDrive();
        token = authRes.accessToken;
        setGoogleUser(authRes.user);
      } catch (authErr) {
        console.warn("Google Drive sign-in skipped or cancelled:", authErr);
      }
    }

    runAuditSimulation(tempDlrRecords, tempAdangalRecords, token || undefined);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 font-sans flex flex-col justify-between">
      {/* Top Banner / Corporate Header */}
      <header className="bg-slate-900 text-white border-b border-slate-800 py-5 px-4 md:px-6 shadow-md shrink-0">
        <div className="w-full max-w-[98vw] mx-auto flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center space-x-3.5">
            <div className="p-2.5 rounded-xl bg-gradient-to-tr from-emerald-500 to-teal-500 text-white shadow-md">
              <Layers className="w-6 h-6 animate-pulse" />
            </div>
            <div>
              <h1 className="text-xl font-black tracking-tight flex items-center gap-2">
                <span>Land Discrepancy App</span>
                <span className="text-[10px] uppercase font-bold px-2 py-0.5 bg-emerald-500/20 text-emerald-400 rounded border border-emerald-500/30">
                  Revenue Audit Edition
                </span>
              </h1>
              <p className="text-xs text-slate-400 mt-0.5">
                Village Land Ledger & Map Reconciliation Engine • Digital India Land Records Modernization Program (DILRMP)
              </p>
            </div>
          </div>

          {/* Action Header controls */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Green colour light indicator */}
            <div className="flex items-center justify-center p-2.5 bg-slate-800/90 rounded-xl border border-emerald-500/30 shadow-xs" title="Auto-Save Active">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]"></span>
            </div>

            {records.length > 0 && (
              <button
                onClick={handleResetData}
                className="inline-flex items-center space-x-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl text-xs font-semibold transition border border-slate-700/60 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Database</span>
              </button>
            )}

            <button
              onClick={handleLoadDemoData}
              className="inline-flex items-center space-x-1.5 px-4.5 py-2.5 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white rounded-xl text-xs font-bold transition shadow-md cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>1-Click Village Audit Demo</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Body Stage */}
      <main className="flex-1 w-full max-w-[98vw] mx-auto p-3 sm:p-4 md:p-6 space-y-6">
        
        {/* Workspace Initialization Dropzones */}
        <AnimatePresence mode="wait">
          {records.length === 0 ? (
            <motion.div
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              className="space-y-6"
            >
              {/* Single Master Workbook Upload Banner */}
              <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-3xl p-6 text-white shadow-lg border border-slate-800 flex flex-col md:flex-row items-center justify-between gap-6">
                <div className="flex items-center space-x-4">
                  <div className="p-3 bg-emerald-500/20 text-emerald-400 rounded-2xl border border-emerald-500/30 shrink-0">
                    <FileUp className="w-7 h-7" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-white flex items-center gap-2">
                      <span>Upload Combined Excel Workbook</span>
                      <span className="text-[10px] bg-emerald-500/20 text-emerald-300 font-extrabold px-2 py-0.5 rounded border border-emerald-500/30">Auto Connect</span>
                    </h3>
                    <p className="text-xs text-slate-300 mt-1 max-w-xl">
                      Upload a single Excel file (<code className="text-emerald-300 bg-slate-800 px-1 font-semibold">.xlsx</code>) containing both <span className="font-semibold text-emerald-300">DLR_Report</span> and <span className="font-semibold text-sky-300">PahaniResult / Adangal</span> worksheets. Both registries will be automatically detected and connected!
                    </p>
                  </div>
                </div>

                <div className="relative shrink-0 w-full md:w-auto">
                  <input
                    type="file"
                    accept=".xlsx, .xls, .csv"
                    onChange={(e) => handleFileUpload(e, 'MASTER')}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  />
                  <div className="py-3 px-6 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs rounded-xl shadow-md text-center transition flex items-center justify-center gap-2 cursor-pointer">
                    <FileUp className="w-4 h-4" />
                    <span>Upload Combined File</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {/* DLR File upload */}
                <div className={`bg-white rounded-3xl border-2 border-dashed transition-all duration-300 p-6 text-center space-y-4 flex flex-col justify-between shadow-xs ${uploadStatus.dlr ? 'border-emerald-500 bg-emerald-50/10' : 'border-slate-200 hover:border-emerald-500'}`}>
                  {uploadStatus.dlr ? (
                    <div className="space-y-3 my-auto py-3">
                      <div className="w-12 h-12 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto shadow-xs">
                        <CheckCircle className="w-6 h-6" />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-slate-800">DLR_Report Uploaded</h3>
                        <p className="text-xs text-emerald-600 font-semibold mt-1">
                          ✓ {tempDlrRecords.length} records staged
                        </p>
                      </div>
                      <div className="relative inline-block mx-auto">
                        <input
                          type="file"
                          accept=".xlsx, .xls, .csv"
                          onChange={(e) => handleFileUpload(e, 'DLR')}
                          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                        />
                        <button className="text-xs text-emerald-700 font-medium hover:underline bg-transparent border-0 cursor-pointer">
                          Change / Re-upload File
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="space-y-2">
                        <div className="w-10 h-10 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center mx-auto shadow-sm">
                          <FileUp className="w-5 h-5 animate-bounce" />
                        </div>
                        <div>
                          <h3 className="text-sm font-bold text-slate-800">Upload DLR_Report</h3>
                          <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
                            District Land Records spreadsheet (<code className="text-emerald-600 bg-slate-50 px-1 font-semibold">.xlsx</code>, <code className="text-emerald-600 bg-slate-50 px-1 font-semibold">.csv</code>).
                          </p>
                        </div>
                      </div>

                      <div className="relative">
                        <input
                          type="file"
                          accept=".xlsx, .xls, .csv"
                          onChange={(e) => handleFileUpload(e, 'DLR')}
                          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                        />
                        <div className="py-2.5 px-4 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold shadow-xs transition">
                          Browse DLR File
                        </div>
                      </div>
                    </>
                  )}
                </div>

                {/* Adangal File upload */}
                <div className={`bg-white rounded-3xl border-2 border-dashed transition-all duration-300 p-6 text-center space-y-4 flex flex-col justify-between shadow-xs ${uploadStatus.adangal ? 'border-blue-500 bg-blue-50/10' : 'border-slate-200 hover:border-blue-500'}`}>
                  {uploadStatus.adangal ? (
                    <div className="space-y-3 my-auto py-3">
                      <div className="w-12 h-12 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center mx-auto shadow-xs">
                        <CheckCircle className="w-6 h-6 text-blue-600" />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-slate-800">PahaniResult / Adangal Uploaded</h3>
                        <p className="text-xs text-blue-600 font-semibold mt-1">
                          ✓ {tempAdangalRecords.length} records staged
                        </p>
                      </div>
                      <div className="relative inline-block mx-auto">
                        <input
                          type="file"
                          accept=".xlsx, .xls, .csv"
                          onChange={(e) => handleFileUpload(e, 'Adangal')}
                          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                        />
                        <button className="text-xs text-blue-700 font-medium hover:underline bg-transparent border-0 cursor-pointer">
                          Change / Re-upload File
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="space-y-2">
                        <div className="w-10 h-10 bg-blue-50 text-blue-600 rounded-full flex items-center justify-center mx-auto shadow-sm">
                          <FileUp className="w-5 h-5 animate-bounce" />
                        </div>
                        <div>
                          <h3 className="text-sm font-bold text-slate-800">Upload PahaniResult / Adangal</h3>
                          <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
                            Adangal/Pahani registry (<code className="text-blue-600 bg-slate-50 px-1 font-semibold">.xlsx</code>, <code className="text-blue-600 bg-slate-50 px-1 font-semibold">.csv</code>).
                          </p>
                        </div>
                      </div>

                      <div className="relative">
                        <input
                          type="file"
                          accept=".xlsx, .xls, .csv"
                          onChange={(e) => handleFileUpload(e, 'Adangal')}
                          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                        />
                        <div className="py-2.5 px-4 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold shadow-xs transition">
                          Browse Adangal File
                        </div>
                      </div>
                    </>
                  )}
                </div>

                {/* SHP Layer Upload */}
                <div className={`bg-white rounded-3xl border-2 border-dashed transition-all duration-300 p-6 text-center space-y-4 flex flex-col justify-between shadow-xs ${uploadStatus.shp ? 'border-purple-500 bg-purple-50/10' : 'border-slate-200 hover:border-purple-500'}`}>
                  {uploadStatus.shp ? (
                    <div className="space-y-3 my-auto py-3">
                      <div className="w-12 h-12 bg-purple-100 text-purple-600 rounded-full flex items-center justify-center mx-auto shadow-xs">
                        <CheckCircle className="w-6 h-6 text-purple-600" />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-slate-800">GIS SHP Layer Uploaded</h3>
                        <p className="text-xs text-purple-600 font-semibold mt-1">
                          ✓ {tempShpRecords.length} parcel polygons ready
                        </p>
                        <div className="flex flex-wrap justify-center gap-1 mt-2">
                          {(['shp', 'dbf', 'shx', 'prj', 'cpg', 'qmd'] as const).map(ext => (
                            <span
                              key={ext}
                              className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded ${
                                tempShpStatus[ext] ? 'bg-purple-200 text-purple-900' : 'bg-slate-100 text-slate-400'
                              }`}
                            >
                              .{ext.toUpperCase()}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="relative inline-block mx-auto">
                        <input
                          type="file"
                          multiple
                          accept=".shp,.dbf,.shx,.prj,.cpg,.qmd,.zip,.rar"
                          onChange={(e) => {
                            if (e.target.files && e.target.files.length > 0) {
                              handleShpFilesUpload(Array.from(e.target.files));
                            }
                          }}
                          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                        />
                        <button className="text-xs text-purple-700 font-medium hover:underline bg-transparent border-0 cursor-pointer">
                          Change / Re-upload SHP
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="space-y-2">
                        <div className="w-10 h-10 bg-purple-50 text-purple-600 rounded-full flex items-center justify-center mx-auto shadow-sm">
                          <Layers className="w-5 h-5 animate-bounce" />
                        </div>
                        <div>
                          <h3 className="text-sm font-bold text-slate-800">Upload GIS SHP Layer</h3>
                          <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
                            Upload associated files (<code className="text-purple-600 bg-slate-50 px-1 font-semibold">.shp</code>, <code className="text-purple-600 bg-slate-50 px-1 font-semibold">.dbf</code>, <code className="text-purple-600 bg-slate-50 px-1 font-semibold">.shx</code>, <code className="text-purple-600 bg-slate-50 px-1 font-semibold">.prj</code>, <code className="text-purple-600 bg-slate-50 px-1 font-semibold">.cpg</code>, <code className="text-purple-600 bg-slate-50 px-1 font-semibold">.qmd</code>) or a <code className="text-purple-600 bg-slate-50 px-1 font-semibold">.zip</code> / <code className="text-purple-600 bg-slate-50 px-1 font-semibold">.rar</code>.
                          </p>
                        </div>
                      </div>

                      <div className="relative">
                        <input
                          type="file"
                          multiple
                          accept=".shp,.dbf,.shx,.prj,.cpg,.qmd,.zip,.rar"
                          onChange={(e) => {
                            if (e.target.files && e.target.files.length > 0) {
                              handleShpFilesUpload(Array.from(e.target.files));
                            }
                          }}
                          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                        />
                        <div className="py-2.5 px-4 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold shadow-xs transition">
                          Browse SHP Files / ZIP / RAR
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Submit Trigger Action Section */}
              {(uploadStatus.dlr || uploadStatus.adangal || uploadStatus.shp) && (
                <motion.div 
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="bg-white rounded-2xl border border-slate-200/80 p-6 flex flex-col items-center text-center space-y-4 max-w-4xl mx-auto shadow-sm w-full"
                >
                  <div className="space-y-1">
                    <h4 className="text-sm font-bold text-slate-800">Staged Land Records for Audit</h4>
                    <p className="text-xs text-slate-500">
                      {uploadStatus.dlr ? `✓ DLR: ${tempDlrRecords.length} rows` : '✗ DLR pending'}
                      <span className="mx-2">•</span>
                      {uploadStatus.adangal ? `✓ Adangal: ${tempAdangalRecords.length} rows` : '✗ Adangal pending'}
                      <span className="mx-2">•</span>
                      {uploadStatus.shp ? `✓ SHP: ${tempShpRecords.length} parcels` : '○ SHP (optional)'}
                    </p>
                    <p className="text-[11px] text-emerald-600 font-semibold mt-2">
                      ✨ Ready! Configure village keywords and click below to run audit!
                    </p>
                  </div>

                  {/* Revenue Administration Keywords */}
                  <div className="w-full bg-slate-50 border border-slate-200/90 rounded-2xl p-4 text-left space-y-3">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 border-b border-slate-200 pb-2">
                      <MapPin className="w-4 h-4 text-emerald-600" />
                      <span>Village Identification Details</span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Name of District:
                        </label>
                        <input
                          type="text"
                          value={districtName}
                          onChange={(e) => setDistrictName(e.target.value)}
                          placeholder="Name of District"
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium text-slate-800 shadow-2xs"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Name of Mandal:
                        </label>
                        <input
                          type="text"
                          value={mandalName}
                          onChange={(e) => setMandalName(e.target.value)}
                          placeholder="Name of Mandal"
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium text-slate-800 shadow-2xs"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Name of the Village:
                        </label>
                        <input
                          type="text"
                          value={villageName}
                          onChange={(e) => setVillageName(e.target.value)}
                          placeholder="Name of the Village"
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium text-slate-800 shadow-2xs"
                        />
                      </div>
                    </div>
                  </div>

                  <button
                    onClick={handleSubmitAction}
                    className="inline-flex items-center space-x-2 px-6 py-3 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white rounded-xl text-sm font-bold transition shadow-md cursor-pointer w-full justify-center"
                  >
                    <Play className="w-4 h-4 fill-current text-white/90" />
                    <span>Run Reconciliation Audit</span>
                  </button>
                </motion.div>
              )}
            </motion.div>
          ) : null}
        </AnimatePresence>

        {/* Global Loading / VBA Audit Simulation Console */}
        {loading && (
          <motion.div 
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            className="max-w-2xl mx-auto bg-slate-900 text-slate-100 rounded-3xl p-6 md:p-8 shadow-2xl border border-slate-800 space-y-6 my-8"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div className="flex items-center space-x-3">
                <div className="w-3.5 h-3.5 rounded-full bg-amber-500 animate-ping" />
                <div>
                  <h3 className="text-sm font-bold tracking-tight text-white flex items-center gap-1.5">
                    <span>Revenue Audit Compilation Engine</span>
                    <span className="text-[10px] bg-slate-800 text-amber-400 font-mono px-2 py-0.5 rounded border border-slate-700/80">
                      Active
                    </span>
                  </h3>
                  <p className="text-[10px] text-slate-400 font-mono">Running Code 1 & Code 2 VBA Procedures</p>
                </div>
              </div>
              <span className="font-mono text-xs font-bold text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded-lg border border-emerald-500/20">
                {auditProgress.progressPercent}%
              </span>
            </div>

            {/* Step name */}
            <div className="space-y-2">
              <div className="flex justify-between text-xs font-semibold text-slate-300">
                <span>{auditProgress.currentStep || 'Processing...'}</span>
                <span className="font-mono text-[10px] text-slate-500">Stage {auditProgress.progressPercent < 70 ? '1 of 2' : '2 of 2'}</span>
              </div>
              {/* Progress bar */}
              <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
                <motion.div 
                  className="h-full bg-gradient-to-r from-emerald-500 to-teal-500 rounded-full"
                  initial={{ width: '0%' }}
                  animate={{ width: `${auditProgress.progressPercent}%` }}
                  transition={{ duration: 0.2 }}
                />
              </div>
            </div>

            {/* Terminal console logs */}
            <div className="space-y-2">
              <label className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Interactive Macro Console Logs</label>
              <div className="bg-slate-950 rounded-2xl p-4 border border-slate-850 h-52 overflow-y-auto font-mono text-xs text-slate-300 space-y-2 select-all scrollbar-thin scrollbar-thumb-slate-800 scrollbar-track-slate-950">
                {auditProgress.logs.map((log, index) => (
                  <motion.div 
                    key={index}
                    initial={{ opacity: 0, x: -5 }}
                    animate={{ opacity: 1, x: 0 }}
                    className={`${
                      log.includes('⚡') ? 'text-amber-400 font-semibold' : 
                      log.includes('✓') ? 'text-emerald-400' : 
                      log.includes('✨') ? 'text-teal-300 font-bold' : 'text-slate-400'
                    }`}
                  >
                    {log}
                  </motion.div>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono">
              <span>Procedure: Clean_Then_Paste_DLR → FindLandDiscrepancies24</span>
              <span>Host: MEMORY_RECONCILER</span>
            </div>
          </motion.div>
        )}

        {/* Unified Workspaces Dashboard when data is ready */}
        {records.length > 0 && !loading && (
          <div className="w-full space-y-6">
            
            {/* Top Revenue Audit Header - Displayed for Each and Every Tab */}
            <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-4 sm:p-5 rounded-2xl shadow-md border border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                    <MapPin className="w-4 h-4" />
                  </span>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                    Official Revenue Audit Jurisdiction
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs sm:text-sm pt-0.5">
                  <div className="flex items-center gap-1.5 bg-slate-800/90 px-3 py-1.5 rounded-xl border border-slate-700/80">
                    <span className="text-slate-400 font-medium">Name of District:</span>
                    <strong className="text-white font-bold">{districtName || 'Not Set'}</strong>
                  </div>
                  <div className="flex items-center gap-1.5 bg-slate-800/90 px-3 py-1.5 rounded-xl border border-slate-700/80">
                    <span className="text-slate-400 font-medium">Name of Mandal:</span>
                    <strong className="text-emerald-400 font-bold">{mandalName || 'Not Set'}</strong>
                  </div>
                  <div className="flex items-center gap-1.5 bg-slate-800/90 px-3 py-1.5 rounded-xl border border-slate-700/80">
                    <span className="text-slate-400 font-medium">Name of the Village:</span>
                    <strong className="text-amber-400 font-bold">{villageName || 'Not Set'}</strong>
                  </div>

                  <button
                    onClick={() => setShowEditLocationModal(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-lg border border-slate-700 transition cursor-pointer"
                    title="Edit Name of District, Mandal, or Village"
                  >
                    <Edit3 className="w-3 h-3 text-slate-400" />
                    <span>Edit Location</span>
                  </button>
                </div>
              </div>

              {/* Green colour light indicator */}
              <div className="flex items-center gap-2 shrink-0">
                <div className="flex items-center justify-center p-2.5 bg-slate-800/90 rounded-xl border border-emerald-500/30 shadow-xs" title="Auto-Save Active">
                  <span className={`w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399] ${autoSaveStatus === 'saving' ? 'animate-pulse' : ''}`}></span>
                </div>
              </div>
            </div>

            {/* Status info bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white px-5 py-3.5 rounded-2xl border border-slate-100 shadow-sm text-xs">
              <div className="flex items-center space-x-4">
                <span className="flex items-center gap-1.5 font-medium text-slate-600">
                  <Database className="w-4 h-4 text-emerald-600" />
                  DLR Records: <strong className="text-slate-800">{records.filter(r => r.isDlr && !isExcludedRecord(r)).length} rows</strong>
                  {uploadStatus.dlr && <CheckCircle className="w-3.5 h-3.5 text-emerald-500" />}
                </span>
                <span className="w-px h-4 bg-slate-200" />
                <span className="flex items-center gap-1.5 font-medium text-slate-600">
                  <Database className="w-4 h-4 text-blue-600" />
                  Adangal Records: <strong className="text-slate-800">{records.filter(r => !r.isDlr && !isExcludedRecord(r)).length} rows</strong>
                  {uploadStatus.adangal && <CheckCircle className="w-3.5 h-3.5 text-blue-500" />}
                </span>
                <span className="w-px h-4 bg-slate-200" />
                <span className="flex items-center gap-1.5 font-medium text-slate-600">
                  <Layers className="w-4 h-4 text-purple-600" />
                  SHP GIS Parcels: <strong className="text-slate-800">{shpRecords.length} features</strong>
                  {shpRecords.length > 0 && <CheckCircle className="w-3.5 h-3.5 text-purple-500" />}
                </span>
              </div>

              <div className="text-slate-500 font-medium italic flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-slate-400" />
                Village land registers & GIS layers consolidated in memory.
              </div>
            </div>

            {/* Tabbed Navigation */}
            <div className="flex overflow-x-auto border-b border-slate-200 bg-white p-1 rounded-xl shadow-xs gap-1">
              {[
                { id: 'ALL_30_SHEETS', label: 'All Audit Sheets' },
                { id: 'SHP_DLR_AUDIT', label: 'SHP vs DLR Extent' },
                { id: 'KHATA_COMPARISON', label: 'Khata Wise Extent' },
                { id: 'DASHBOARD', label: 'Executive Stats' },
                { id: 'RECONCILIATION', label: 'Discrepancy Report' },
                { id: 'FREEHOLD', label: 'Freehold Data Check' },
                { id: 'INTEGRITY', label: 'VRO duties' },
                { id: 'PIVOTS', label: 'Broad Pivots (LN/LC)' },
                { id: 'JOINT_SEQUENCE', label: 'Sequence & Joint Audits' },
                { id: 'AI_AUDITOR', label: 'AI Executive Summary' }
              ].map(tab => (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-4 py-2.5 rounded-lg text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer ${
                    activeTab === tab.id
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  {tab.id === 'ALL_30_SHEETS' || tab.id === 'AI_AUDITOR' || tab.id === 'KHATA_COMPARISON' || tab.id === 'SHP_DLR_AUDIT' ? (
                    <span className="flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                      {tab.label}
                    </span>
                  ) : tab.label}
                </button>
              ))}
            </div>

            {/* Tab Workspace Contents */}
            <div className="w-full min-h-[75vh]">
              {activeTab === 'ALL_30_SHEETS' && (
                <All30SheetsViewer
                  records={records}
                  reconciled={reconciled}
                  violations={violations}
                  summary={summary}
                  vba1Reconciled={vba1Reconciled}
                  precomputedSheets={all30Reports}
                  districtName={districtName}
                  mandalName={mandalName}
                  villageName={villageName}
                />
              )}
              {activeTab === 'SHP_DLR_AUDIT' && (
                <ShpDlrComparisonTab
                  dlrRecords={records.filter(r => r.isDlr && !isExcludedRecord(r))}
                  shpRecords={shpRecords}
                  shpStatus={shpStatus}
                  onUploadShpFiles={handleShpFilesUpload}
                  onLoadDemoShp={handleLoadDemoShp}
                />
              )}
              {activeTab === 'KHATA_COMPARISON' && (
                <KhataWiseExtentComparison records={records} />
              )}
              {activeTab === 'DASHBOARD' && (
                <DashboardStats summary={summary} records={records} />
              )}
              {activeTab === 'RECONCILIATION' && (
                <ReconciliationTable reconciled={reconciled} />
              )}
              {activeTab === 'FREEHOLD' && (
                <Vba1Table vba1Reconciled={vba1Reconciled} />
              )}
              {activeTab === 'INTEGRITY' && (
                <RuleViolations violations={violations} />
              )}
              {activeTab === 'PIVOTS' && (
                <BroadCategoryPivot records={records} />
              )}
              {activeTab === 'JOINT_SEQUENCE' && (
                <JointAndSequenceAudit records={records} />
              )}
              {activeTab === 'AI_AUDITOR' && (
                <AIAuditor
                  summary={summary}
                  reconciled={reconciled}
                  violations={violations}
                  records={records}
                  vba1Reconciled={vba1Reconciled}
                  shpRecords={shpRecords}
                />
              )}
            </div>
          </div>
        )}
      </main>

      {/* Official Revenue Department Recognition / Local Appreciation Footer */}
      <footer className="bg-white border-t border-slate-100 py-8 px-4 md:px-6 shrink-0 mt-12 shadow-inner">
        <div className="w-full max-w-[98vw] mx-auto space-y-6">
          <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200/60 text-slate-500 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="space-y-1 max-w-3xl">
              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-slate-200 text-slate-800 uppercase tracking-wider">
                Official Revenue Department Audit Recognition
              </span>
              <p className="text-xs font-medium text-slate-600 mt-1.5 leading-relaxed">
                Special thanks to the distinguished senior IAS Officers of the Land Administration & Revenue Department whose vision and meticulous administrative audits inspired the creation of this reconciliation toolkit:
              </p>
              <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2.5 font-bold text-xs text-slate-700">
                <span>Smt T. NISHANTI, I.A.S.</span>
                <span className="text-slate-300">•</span>
                <span>Smt RAJAKUMARI GANIYA, I.A.S.</span>
                <span className="text-slate-300">•</span>
                <span>Sri T. RAHUL KUMAR REDDY, I.A.S.</span>
                <span className="text-slate-300">•</span>
                <span>Sri C. VISHNU CHARAN, I.A.S.</span>
                <span className="text-slate-300">•</span>
                <span>Sri K. KARTHIK, I.A.S.</span>
                <span className="text-slate-300">•</span>
                <span>Sri SURAJ DHANANJAY GANORE, I.A.S.</span>
              </div>
            </div>
            <div className="flex flex-col sm:flex-row md:flex-col items-start sm:items-center md:items-end gap-3 shrink-0">
              <div className="flex items-center gap-2.5 px-3 py-1.5 bg-white rounded-xl border border-slate-200/90 shadow-xs">
                <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Developed by</span>
                <img
                  src="/assets/aistudio/image_f372c485_199fa6c9.jpg"
                  alt="Developed by KTM"
                  className="h-7 w-auto object-contain max-w-[90px]"
                />
              </div>
              <div className="flex items-center space-x-1 font-mono text-[10px] text-slate-400 font-bold tracking-tight select-none">
                <span>REVENUE_AUDIT_VERIFIED_v3.2</span>
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-slate-400">
            <span>© 2026 Land Discrepancy App. Developed with strict adherence to central and state revenue guidelines.</span>
            <div className="flex space-x-4">
              <a href="#" className="hover:text-emerald-600 transition">User Manual</a>
              <span>•</span>
              <a href="#" className="hover:text-emerald-600 transition">Audit Rules</a>
              <span>•</span>
              <a
                href="#contact-developer"
                onClick={(e) => {
                  e.preventDefault();
                  setShowContactModal(true);
                }}
                style={{ color: '#f27620' }}
                className="font-semibold hover:underline cursor-pointer transition"
              >
                Contact Developer
              </a>
            </div>
          </div>
        </div>
      </footer>

      {/* Contact Developer Modal Popup */}
      {showContactModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="contact-developer-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-in fade-in duration-150"
          onClick={() => setShowContactModal(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-xs w-full p-5 relative overflow-hidden text-center"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Top decorative accent in #f27620 */}
            <div className="absolute top-0 left-0 right-0 h-1 bg-[#f27620]" />

            <div className="flex justify-end -mt-1 -mr-1 mb-1">
              <button
                type="button"
                onClick={() => setShowContactModal(false)}
                className="text-slate-400 hover:text-slate-600 hover:bg-slate-100 p-1 rounded-lg transition cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mx-auto w-12 h-12 rounded-full bg-orange-50 border border-orange-100 flex items-center justify-center text-[#f27620] mb-3 shadow-inner">
              <User className="w-6 h-6" />
            </div>

            <h3 id="contact-developer-title" className="text-base font-bold text-slate-800">
              Kowshik kumar
            </h3>
            <p className="text-xs font-medium text-slate-500 mt-0.5">
              Application Developer
            </p>

            <div className="mt-4 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowContactModal(false)}
                className="w-full py-2 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs transition cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Location Names Modal */}
      {showEditLocationModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-in fade-in duration-150"
          onClick={() => setShowEditLocationModal(false)}
        >
          <div
            className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-md w-full p-6 relative overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-emerald-50 text-emerald-600 rounded-xl">
                  <MapPin className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Edit Village Administration Details
                  </h3>
                  <p className="text-xs text-slate-500">
                    Used across report headers, CSVs, and Excel exports
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowEditLocationModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Name of District: <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={districtName}
                  onChange={(e) => setDistrictName(e.target.value)}
                  placeholder="Name of District"
                  className="w-full px-3.5 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500 font-medium text-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Name of Mandal: <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={mandalName}
                  onChange={(e) => setMandalName(e.target.value)}
                  placeholder="Name of Mandal"
                  className="w-full px-3.5 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500 font-medium text-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Name of the Village: <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={villageName}
                  onChange={(e) => setVillageName(e.target.value)}
                  placeholder="Name of the Village"
                  className="w-full px-3.5 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium text-slate-800"
                />
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowEditLocationModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowEditLocationModal(false);
                  if (records.length > 0) {
                    executeAutoSaveToDrive();
                  }
                }}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold shadow-md transition cursor-pointer"
              >
                Save Details
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


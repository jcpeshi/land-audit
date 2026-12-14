import { LandRecord, ReconciledRecord, DiscrepancySummary } from '../types';

// Helper to clean numeric values
export function parseNumber(val: any): number {
  if (val === undefined || val === null) return 0;
  if (typeof val === 'number') return val;
  const s = String(val).replace(/,/g, '').replace(/\s+/g, '').trim();
  const num = parseFloat(s);
  return isNaN(num) ? 0 : num;
}

// Normalize categories for INAM vs ASSIGNED (VBA 1)
export function getCategoryTypeVBA1(txt: string): 'INAM' | 'ASSIGNED' | 'OTHER' {
  const s = String(txt).toLowerCase().replace(/[\s,.-]+/g, '');
  if (s.includes('inam') && s.includes('free')) {
    return 'INAM';
  } else if (s.includes('assigned') && s.includes('free')) {
    return 'ASSIGNED';
  }
  return 'OTHER';
}

// Normalize categories for broader comparison (VBA 2)
export function getNormalizedCategoryVBA2(txt: string): string {
  const s = String(txt).toLowerCase().replace(/[\s,.-]+/g, '');
  if (s.includes('villageserviceinam') || s.includes('serviceinam')) {
    return 'VILLAGE_SERVICE_INAM';
  } else if (
    s.includes('dpatta') ||
    s.includes('d-patta') ||
    s.includes('dform') ||
    s.includes('assignedland') ||
    s.includes('govtlandalloted') ||
    s.includes('assigned') ||
    s.includes('dkt') ||
    s.includes('darkhast')
  ) {
    return 'ASSIGNED_LAND';
  } else if (s.includes('govt') || s.includes('government') || s.includes('poram')) {
    return 'GOVT_LAND';
  } else if (s.includes('forest')) {
    return 'FOREST_LAND';
  } else if (s.includes('endowment')) {
    return 'ENDOWMENT_LAND';
  } else if (s.includes('wakf') || s.includes('waqf')) {
    return 'WAKF_LAND';
  } else if (s.includes('patta')) {
    return 'PATTA_LAND';
  }
  return s.toUpperCase() || 'OTHER';
}

// Helper to normalize survey and khata strings for robust matching across DLR_Report and PahaniResult
export function normalizeKey(val: string | number | undefined | null): string {
  if (val === undefined || val === null) return '---';
  let s = String(val).trim();
  if (!s || s === '---' || s === '0' || s === '0.0') return '---';
  // Strip leading zeroes if purely numeric (e.g., "0101" -> "101", "00123" -> "123")
  if (/^\d+$/.test(s)) {
    const num = parseInt(s, 10);
    return isNaN(num) ? s : String(num);
  }
  return s.toLowerCase();
}

/**
 * Checks whether a record has been marked as deleted by an administrative authority
 * (e.g. "Deleted by JC", "Deleted by MRO", "Deleted by RDO", or variants in Telugu/English)
 * under the remarks column (or status column).
 * Such records are excluded from Executive Stats, Broad Pivots (LN/LC), Freehold, and SHP vs DLR Extent
 * because these deleted/rejected extents would otherwise artificially inflate and distort the true sum of extent covered.
 */
export function isDeletedByOfficerRemark(
  recordOrRemarks?: {
    remarks?: string;
    status?: string;
    rowCheck?: string;
    anubhavaNature?: string;
    titleConfirmation?: string;
    jointCultivator?: string;
    landUse?: string;
  } | string,
  optionalStatus?: string
): boolean {
  if (!recordOrRemarks) return false;

  let combinedRaw = '';
  let statusRaw = '';

  if (typeof recordOrRemarks === 'string') {
    combinedRaw = `${recordOrRemarks} ${optionalStatus || ''}`;
    statusRaw = optionalStatus || recordOrRemarks;
  } else {
    statusRaw = recordOrRemarks.status || '';
    combinedRaw = [
      recordOrRemarks.remarks,
      recordOrRemarks.status,
      recordOrRemarks.rowCheck,
      recordOrRemarks.anubhavaNature,
      recordOrRemarks.titleConfirmation,
      recordOrRemarks.jointCultivator,
      recordOrRemarks.landUse
    ]
      .filter(Boolean)
      .join(' ');
  }

  // 1. Check Status column specifically for "Mutation Rejected" and "Rectification Rejected"
  const normStatus = (statusRaw || '')
    .toLowerCase()
    .replace(/[._/\-,:;()[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const compactStatus = normStatus.replace(/\s+/g, '');

  if (
    normStatus.includes('mutation rejected') ||
    normStatus.includes('mutation reject') ||
    normStatus.includes('rectification rejected') ||
    normStatus.includes('rectification reject') ||
    compactStatus.includes('mutationrejected') ||
    compactStatus.includes('mutationreject') ||
    compactStatus.includes('rectificationrejected') ||
    compactStatus.includes('rectificationreject')
  ) {
    return true;
  }

  // Normalize punctuation, dots, underscores, hyphens into spaces for combined text
  const combined = combinedRaw
    .toLowerCase()
    .replace(/[._/\-,:;()[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!combined) return false;

  const compact = combined.replace(/\s+/g, '');

  // 2. Also check combined text (in case status or remarks has mutation/rectification rejected)
  if (
    combined.includes('mutation rejected') ||
    combined.includes('mutation reject') ||
    combined.includes('rectification rejected') ||
    combined.includes('rectification reject') ||
    compact.includes('mutationrejected') ||
    compact.includes('mutationreject') ||
    compact.includes('rectificationrejected') ||
    compact.includes('rectificationreject') ||
    combined.includes('మ్యుటేషన్ తిరస్కరించ') ||
    combined.includes('సవరణ తిరస్కరించ') ||
    combined.includes('తిరస్కరించబడింది')
  ) {
    return true;
  }

  // 3. Direct compact check for officer deletions (e.g. "deletedbymro", "deletedbyrdo", "deletedbyjc")
  if (
    compact.includes('deletedbymro') ||
    compact.includes('deletedbyrdo') ||
    compact.includes('deletedbyjc') ||
    compact.includes('deletebymro') ||
    compact.includes('deletebyrdo') ||
    compact.includes('deletebyjc') ||
    compact.includes('delbymro') ||
    compact.includes('delbyrdo') ||
    compact.includes('delbyjc')
  ) {
    return true;
  }

  // Check for deletion keywords in English or Telugu
  const hasDelete =
    combined.includes('delete') ||
    combined.includes('deleted') ||
    /\bdel\b/.test(combined) ||
    combined.includes('రద్దు') ||
    combined.includes('తీసివేత');

  if (!hasDelete) return false;

  // Authorities: JC (Joint Collector), MRO (Mandal Revenue Officer / Tahsildar), RDO (Revenue Divisional Officer)
  const hasJc =
    /\bjc\b/.test(combined) ||
    /\bj c\b/.test(combined) ||
    combined.includes('joint collector');

  const hasMro =
    /\bmro\b/.test(combined) ||
    /\bm r o\b/.test(combined) ||
    combined.includes('tahsildar');

  const hasRdo =
    /\brdo\b/.test(combined) ||
    /\br d o\b/.test(combined) ||
    combined.includes('revenue divisional officer');

  if (hasJc || hasMro || hasRdo) {
    return true;
  }

  // Also catch phrases like "deleted by officer", "deleted by ...", or exact authority patterns
  if (/(?:deleted|delete|del|removed)\s+by\s+(?:jc|mro|rdo|j\s*c|m\s*r\s*o|r\s*d\s*o|joint\s*collector|tahsildar|revenue\s*divisional\s*officer|collector|officer)/i.test(combined)) {
    return true;
  }

  // If remarks literally contains "deleted by", treat as authority deletion under remarks
  if (combined.includes('deleted by') || combined.includes('delete by')) {
    return true;
  }

  return false;
}

export const isExcludedRecord = isDeletedByOfficerRemark;

/**
 * Patta (private) khata numbers have MORE than 5 digits. Government land khatas are short, so a record whose
 * Khata No is purely numeric with 6+ digits is a private Patta holding and must never be listed as Govt land.
 */
export function isPattaKhata(r?: { khataNo?: string } | string): boolean {
  const raw = typeof r === 'string' ? r : r?.khataNo;
  const k = String(raw ?? '').trim();
  if (!k || k === '---') return false;
  const digits = k.replace(/[^0-9]/g, '');
  return digits.length > 5;
}

const GOVT_TERMS = [
  'govt', 'government', 'assigned', 'assignment', 'd-patta', 'd patta', 'd.patta', 'dpatta', 'd-form', 'd form',
  'dkt', 'darkhast', 'poram', 'allot', 'govt', 'gov.', 'banjar', 'sarkar', 'gayaran', 'grazing', 'kancha', 'kanchi',
  'ప్రభుత్వ', 'పోరంబోకు', 'బంజరు', 'సర్కారు', 'గైరాన్', 'కంచె', 'డి-పట్టా', 'డి పట్టా', 'డి.పట్టా', 'అసైన్డ్', 'కేటాయి'
];

/** Text of the land-nature related fields of a record (broad, sub, Pahani/Telugu nature). */
function natureText(r: LandRecord): string {
  return `${r.landNatureBroad || ''} ${r.landNatureSub || ''} ${r.landNature || ''}`.toLowerCase();
}

/**
 * True when the record is Govt land (Govt / Assigned / D-Patta / Allotted / Poramboke).
 * Khata number is NOT used to skip records any more.
 */
export function isGovtLandRecord(r: LandRecord): boolean {
  // NOTE: no Khata-number test here. Every Govt-nature row must be listed (nothing may be skipped);
  // only Deleted / Mutation Rejected / Rectification Rejected rows are removed, by the callers.
  const all = `${natureText(r)} ${r.landClassificationBroad || ''} ${r.landClassificationSub || ''} ${r.landClassification || ''} ${r.anubhavaNature || ''}`.toLowerCase();
  return GOVT_TERMS.some(t => all.includes(t));
}

/** Indicative Section 22-A (Registration Act) status for a Govt land record. */
export function get22AStatus(r: LandRecord): string {
  const all = `${natureText(r)} ${r.landClassification || ''} ${r.anubhavaNature || ''}`.toLowerCase();
  if (/free\s*hold|freehold|made free/.test(all)) return 'NOT PROHIBITED - Made Freehold (verify order)';
  if (/not\s*allot+ed/.test(all)) return 'PROHIBITED (22-A) - Govt Land (Not Allotted)';
  if (/allot|assign|d[\s.\-]*patta|dpatta|d[\s\-]*form|dkt|darkhast|అసైన్డ్|కేటాయి/.test(all)) return 'PROHIBITED (22-A) - Assigned / D-Patta Land';
  if (/poram|పోరంబోకు/.test(all)) return 'PROHIBITED (22-A) - Poramboke';
  return 'PROHIBITED (22-A) - Govt Land';
}

function isInvalidSurveyCheck(s: string | undefined | null): boolean {
  if (!s) return true;
  const str = String(s).trim().toLowerCase();
  if (!str || str === '---' || str === '0' || str === '0.0' || str === 'null' || str === 'undefined') return true;
  const digitsOnly = str.replace(/[^\d]/g, '');
  if (digitsOnly.length >= 6) return true;
  const numVal = parseFloat(str);
  if (!isNaN(numVal) && numVal >= 10000) return true;
  return false;
}

export function normalizeRecordSurveyAndSubdiv(r: LandRecord): LandRecord {
  let sy = String(r.surveyNo || '').replace(/['"]/g, '').trim();
  let sub = String(r.subdivNo || r.subdivisionNo || '').replace(/['"]/g, '').trim();
  if (sub === '---' || sub === '--' || sub === '-') sub = '';

  if (sub && (sub.includes('/') || sub.includes('-') || sub.includes('_'))) {
    const delimMatch = sub.match(/[\/\-_]/);
    if (delimMatch) {
      const delim = delimMatch[0];
      const parts = sub.split(delim);
      const prefix = parts[0].trim();
      const suffix = parts.slice(1).join(delim).trim();
      const prefixDigits = prefix.replace(/[^\d]/g, '');
      if (prefixDigits && !isInvalidSurveyCheck(prefixDigits)) {
        sy = prefixDigits;
        sub = suffix;
      }
    }
  } else if (sy && (sy.includes('/') || sy.includes('-') || sy.includes('_'))) {
    const delimMatch = sy.match(/[\/\-_]/);
    if (delimMatch) {
      const delim = delimMatch[0];
      const parts = sy.split(delim);
      const prefix = parts[0].trim();
      const suffix = parts.slice(1).join(delim).trim();
      const prefixDigits = prefix.replace(/[^\d]/g, '');
      if (prefixDigits && !isInvalidSurveyCheck(prefixDigits)) {
        sy = prefixDigits;
        if (!sub) sub = suffix;
      }
    }
  }

  if (sy && sub && sub.startsWith(sy)) {
    const remainder = sub.slice(sy.length).replace(/^[\/\-_\s]+/, '').trim();
    if (remainder) sub = remainder;
  }

  const syNum = sy.replace(/[^\d]/g, '');
  if (syNum && !isInvalidSurveyCheck(syNum)) {
    sy = syNum;
  }

  return { ...r, surveyNo: sy || r.surveyNo, subdivNo: sub || r.subdivNo };
}

/**
 * Reconciles DLR and Adangal records using the exact algorithms from Code 1 and Code 2
 */
export function reconcileRecords(records: LandRecord[]): {
  reconciled: ReconciledRecord[];
  summary: DiscrepancySummary;
  vba1Reconciled: ReconciledRecord[]; // Exact output for VBA1 (Inam/Assigned Freehold)
} {
  const normalizedRecords = records.map(normalizeRecordSurveyAndSubdiv);
  const adangalRecords = normalizedRecords.filter(r => !r.isDlr && !isDeletedByOfficerRemark(r));
  // Exclude records with (Deleted by JC & Deleted by MRO & Deleted by RDO) under remarks column
  // because these deleted extents would distort the sum of extent covered
  const dlrRecords = normalizedRecords.filter(r => r.isDlr && !isDeletedByOfficerRemark(r));

  // Group by Survey & Khata for Adangal and DLR
  const adangalGroup: Record<string, LandRecord[]> = {};
  const dlrGroup: Record<string, LandRecord[]> = {};
  const allKeys = new Set<string>();

  const adangalSurveys = new Set<string>();
  const dlrSurveys = new Set<string>();

  adangalRecords.forEach(r => {
    const sKey = normalizeKey(r.surveyNo);
    const kKey = normalizeKey(r.khataNo);
    const key = `${sKey}|${kKey}`;
    if (!adangalGroup[key]) adangalGroup[key] = [];
    adangalGroup[key].push(r);
    allKeys.add(key);
    adangalSurveys.add(sKey);
  });

  dlrRecords.forEach(r => {
    const sKey = normalizeKey(r.surveyNo);
    const kKey = normalizeKey(r.khataNo);
    const key = `${sKey}|${kKey}`;
    if (!dlrGroup[key]) dlrGroup[key] = [];
    dlrGroup[key].push(r);
    allKeys.add(key);
    dlrSurveys.add(sKey);
  });

  const reconciled: ReconciledRecord[] = [];
  let categoryMismatches = 0;
  let extentMismatches = 0;
  let khataMismatches = 0;
  let orphanAdangalCount = 0;
  let orphanDLRCount = 0;

  // Process all keys (SurveyNo|KhataNo)
  allKeys.forEach(key => {
    const hasAdangal = !!adangalGroup[key];
    const hasDlr = !!dlrGroup[key];

    // Pick representative survey and khata strings for display
    const sample = adangalGroup[key]?.[0] || dlrGroup[key]?.[0];
    const surveyNo = sample?.surveyNo || '---';
    const khataNo = sample?.khataNo || '---';

    if (hasAdangal && hasDlr) {
      // 1. Sum Adangal extents
      let adangalSum = 0;
      let adCats: string[] = [];
      let adClassifies: string[] = [];
      adangalGroup[key].forEach(r => {
        adangalSum += r.pattadarExtent !== undefined ? r.pattadarExtent : r.extent;
        if (r.landNature && !adCats.includes(r.landNature)) adCats.push(r.landNature);
        if (r.landClassification && !adClassifies.includes(r.landClassification)) adClassifies.push(r.landClassification);
      });

      // 2. Sum DLR extents (taking each unique LPM extent only once)
      let dlrCats: string[] = [];
      let dlrCatsBroad: string[] = [];
      let dlrCatsSub: string[] = [];
      let dlrClassifies: string[] = [];
      let lpms: string[] = [];
      let subdivs: string[] = [];
      const uniqueLpmExtents: Record<string, number> = {};
      let noLpmDlrSum = 0;

      dlrGroup[key].forEach(r => {
        const val = r.lpmNoExtent !== undefined ? r.lpmNoExtent : r.extent;
        const currLpm = (r.lpmNo || '').trim();

        if (currLpm !== '' && currLpm !== '---') {
          if (uniqueLpmExtents[currLpm] === undefined) {
            uniqueLpmExtents[currLpm] = val;
          }
        } else {
          noLpmDlrSum += val;
        }

        if (r.lpmNo && !lpms.includes(r.lpmNo)) lpms.push(r.lpmNo);
        const sSub = (r.subdivNo || r.subdivisionNo || '').trim();
        if (sSub && sSub !== '---' && !subdivs.includes(sSub)) subdivs.push(sSub);
        if (r.landNature && !dlrCats.includes(r.landNature)) dlrCats.push(r.landNature);

        const broadCat = r.landNatureBroad || r.landNature || '---';
        const subCat = r.landNatureSub || r.landNature || '---';
        if (broadCat && !dlrCatsBroad.includes(broadCat)) dlrCatsBroad.push(broadCat);
        if (subCat && !dlrCatsSub.includes(subCat)) dlrCatsSub.push(subCat);

        if (r.landClassification && !dlrClassifies.includes(r.landClassification)) dlrClassifies.push(r.landClassification);
      });

      let dlrSum = noLpmDlrSum;
      Object.values(uniqueLpmExtents).forEach(ext => {
        dlrSum += ext;
      });

      adangalSum = Math.round(adangalSum * 1000) / 1000;
      dlrSum = Math.round(dlrSum * 1000) / 1000;
      const difference = Math.round((adangalSum - dlrSum) * 1000) / 1000;

      const adCatsCombined = adCats.join(' / ');
      const dlrCatsBroadCombined = dlrCatsBroad.join(' / ') || dlrCats.join(' / ');
      const dlrCatsSubCombined = dlrCatsSub.join(' / ') || dlrCats.join(' / ');
      const lpmsCombined = lpms.join(', ');

      // Compare categories using normalization: Adangal Land Nature vs DLR Land Nature (Sub Category)
      const normAd = getNormalizedCategoryVBA2(adCatsCombined);
      const normDlrSub = getNormalizedCategoryVBA2(dlrCatsSubCombined);

      let status: 'OK' | 'Mismatch' = 'OK';
      let reason = '';
      let remarks = '';

      if (normAd !== normDlrSub) {
        status = 'Mismatch';
        reason = 'Category Mismatch';
        remarks = `Fuzzy nature mismatches: Adangal='${adCatsCombined}' vs DLR Sub='${dlrCatsSubCombined}'`;
        categoryMismatches++;
      } else if (Math.abs(difference) > 0.001) {
        status = 'Mismatch';
        reason = 'Extent Mismatch';
        remarks = `Acreage gap on Enjoyer Extent (${adangalSum} ac) vs sum of DLR LPMs (${dlrSum} ac)`;
        extentMismatches++;
      } else if (dlrGroup[key].length > 1) {
        remarks = `Verified Multi-LPM: ${dlrGroup[key].length} LPMs (${lpmsCombined}) match Enjoyer Extent perfectly.`;
      } else {
        remarks = `Reconciled perfectly: LPM ${lpmsCombined} matches Adangal Enjoyer.`;
      }

      if (subdivs.length === 0) {
        adangalGroup[key].forEach(r => {
          const sSub = (r.subdivNo || r.subdivisionNo || '').trim();
          if (sSub && sSub !== '---' && !subdivs.includes(sSub)) subdivs.push(sSub);
        });
      }

      reconciled.push({
        surveyNo,
        khataNo,
        category: adCatsCombined,
        adangalSum,
        dlrSum,
        difference,
        status,
        lpmNo: lpmsCombined,
        subdivNo: subdivs.join(', ') || '---',
        adangalCategory: adCatsCombined,
        dlrCategory: dlrCatsSubCombined,
        dlrLandNatureBroad: dlrCatsBroadCombined,
        dlrLandNatureSub: dlrCatsSubCombined,
        adangalClassify: adClassifies.join(' / '),
        dlrClassify: dlrClassifies.join(' / '),
        remarks
      });

    } else if (hasAdangal && !hasDlr) {
      // Present in Adangal but missing in DLR
      adangalGroup[key].forEach(r => {
        const sKey = normalizeKey(r.surveyNo);
        const surveyInDlr = dlrSurveys.has(sKey);
        const status = surveyInDlr ? 'Khata Mismatch' : 'Orphan Adangal';
        let remarks = '';
        if (surveyInDlr) {
          remarks = `Khata differs! Khata P=${r.khataNo} present in Adangal for ${r.surveyNo} but missing on DLR records`;
          khataMismatches++;
        } else {
          remarks = `Adangal Survey ${r.surveyNo} is completely missing on DLR registry`;
          orphanAdangalCount++;
        }

        const adSum = r.pattadarExtent !== undefined ? r.pattadarExtent : r.extent;
        reconciled.push({
          surveyNo: r.surveyNo || surveyNo,
          khataNo: r.khataNo || khataNo,
          category: r.landNature,
          adangalSum: adSum,
          dlrSum: 0,
          difference: adSum,
          status,
          lpmNo: r.lpmNo || '---',
          subdivNo: r.subdivNo || r.subdivisionNo || '---',
          adangalCategory: r.landNature,
          dlrCategory: '---',
          dlrLandNatureBroad: '---',
          dlrLandNatureSub: '---',
          adangalClassify: r.landClassification,
          dlrClassify: '---',
          remarks
        });
      });

    } else if (hasDlr && !hasAdangal) {
      // Present in DLR but missing in Adangal
      dlrGroup[key].forEach(r => {
        const sKey = normalizeKey(r.surveyNo);
        const surveyInAdangal = adangalSurveys.has(sKey);
        const status = surveyInAdangal ? 'Khata Mismatch' : 'Orphan DLR';
        let remarks = '';
        if (surveyInAdangal) {
          remarks = `Khata differs! Khata P=${r.khataNo} exists on LPM ${r.lpmNo} but missing on Adangal for ${r.surveyNo}`;
          khataMismatches++;
        } else {
          remarks = `LPM ${r.lpmNo} belongs to Survey ${r.surveyNo} but is completely missing on Adangal overview`;
          orphanDLRCount++;
        }

        const dlrSum = r.pattadarExtent !== undefined ? r.pattadarExtent : r.extent;
        const broad = r.landNatureBroad || r.landNature || '---';
        const sub = r.landNatureSub || r.landNature || '---';
        reconciled.push({
          surveyNo,
          khataNo,
          category: sub,
          adangalSum: 0,
          dlrSum: dlrSum,
          difference: -dlrSum,
          status,
          lpmNo: r.lpmNo,
          subdivNo: r.subdivNo || r.subdivisionNo || '---',
          adangalCategory: '---',
          dlrCategory: sub,
          dlrLandNatureBroad: broad,
          dlrLandNatureSub: sub,
          adangalClassify: '---',
          dlrClassify: r.landClassification,
          remarks
        });
      });
    }
  });

  // ==========================================
  // VBA 1: FIND DISCREPANCIES (INAM / ASSIGNED)
  // ==========================================
  // Groups by Survey & Khata, calculates sum of Inam/Assigned freeholds as per VBA1
  const vba1Dict: Record<string, { 
    inamAd: number; 
    inamDlrLpms: Map<string, number>; 
    inamDlrNoLpm: number;
    inamSubdivs: Set<string>;
    assAd: number; 
    assDlrLpms: Map<string, number>;
    assDlrNoLpm: number;
    assSubdivs: Set<string>;
  }> = {};
  
  normalizedRecords.forEach(r => {
    if (isDeletedByOfficerRemark(r)) return;
    if (!r.surveyNo || !r.khataNo) return;
    const key = `${r.surveyNo.trim()}|${r.khataNo.trim()}`;
    if (!vba1Dict[key]) {
      vba1Dict[key] = { 
        inamAd: 0, 
        inamDlrLpms: new Map(), 
        inamDlrNoLpm: 0, 
        inamSubdivs: new Set(),
        assAd: 0, 
        assDlrLpms: new Map(), 
        assDlrNoLpm: 0,
        assSubdivs: new Set()
      };
    }

    const catType = getCategoryTypeVBA1(r.landNature);
    const lpmStr = (r.lpmNo || '').trim();
    const hasLpm = lpmStr && lpmStr !== '---';
    const sSub = (r.subdivNo || r.subdivisionNo || '').trim();
    const hasSub = sSub && sSub !== '---';

    if (catType === 'INAM') {
      if (hasSub) vba1Dict[key].inamSubdivs.add(sSub);
      if (r.isDlr) {
        if (!isDeletedByOfficerRemark(r)) {
          if (hasLpm) vba1Dict[key].inamDlrLpms.set(lpmStr, r.extent);
          else vba1Dict[key].inamDlrNoLpm += r.extent;
        }
      } else {
        vba1Dict[key].inamAd += r.extent;
      }
    } else if (catType === 'ASSIGNED') {
      if (hasSub) vba1Dict[key].assSubdivs.add(sSub);
      if (r.isDlr) {
        if (!isDeletedByOfficerRemark(r)) {
          if (hasLpm) vba1Dict[key].assDlrLpms.set(lpmStr, r.extent);
          else vba1Dict[key].assDlrNoLpm += r.extent;
        }
      } else {
        vba1Dict[key].assAd += r.extent;
      }
    }
  });

  const vba1Reconciled: ReconciledRecord[] = [];
  Object.keys(vba1Dict).forEach(key => {
    const val = vba1Dict[key];
    const [surveyNo, khataNo] = key.split('|');

    // Inam
    const inamDlrTotal = Array.from(val.inamDlrLpms.values()).reduce((sum, ext) => sum + ext, 0) + val.inamDlrNoLpm;
    if (val.inamAd !== 0 || inamDlrTotal !== 0) {
      const adSum = Math.round(val.inamAd * 1000) / 1000;
      const dlrSum = Math.round(inamDlrTotal * 1000) / 1000;
      const diff = Math.round((adSum - dlrSum) * 1000) / 1000;
      let remarks = 'OK';
      if (adSum !== dlrSum) {
        const diffAbs = Math.abs(diff);
        const base = adSum > 0 ? adSum : (dlrSum > 0 ? dlrSum : 1);
        const variationPct = (diffAbs / base) * 100;
        if (variationPct > 5) {
          remarks = 'Beyond allowance (>5% variation)';
        } else {
          remarks = 'Within allowance (<=5% variation)';
        }
      }

      const lpmNoJoined = Array.from(val.inamDlrLpms.keys()).sort((a, b) => (parseInt(a) || 0) - (parseInt(b) || 0)).join(', ') || '---';
      const subdivJoined = Array.from(val.inamSubdivs).join(', ') || '---';
      
      vba1Reconciled.push({
        surveyNo,
        khataNo,
        category: 'INAM FREEHOLD',
        adangalSum: adSum,
        dlrSum: dlrSum,
        difference: diff,
        status: adSum === dlrSum ? 'OK' : 'Mismatch',
        lpmNo: lpmNoJoined,
        subdivNo: subdivJoined,
        adangalCategory: 'Inam (Adangal)',
        dlrCategory: 'Inam (DLR)',
        remarks: remarks
      });
    }

    // Assigned
    const assDlrTotal = Array.from(val.assDlrLpms.values()).reduce((sum, ext) => sum + ext, 0) + val.assDlrNoLpm;
    if (val.assAd !== 0 || assDlrTotal !== 0) {
      const adSum = Math.round(val.assAd * 1000) / 1000;
      const dlrSum = Math.round(assDlrTotal * 1000) / 1000;
      const diff = Math.round((adSum - dlrSum) * 1000) / 1000;
      let remarks = 'OK';
      if (adSum !== dlrSum) {
        const diffAbs = Math.abs(diff);
        const base = adSum > 0 ? adSum : (dlrSum > 0 ? dlrSum : 1);
        const variationPct = (diffAbs / base) * 100;
        if (variationPct > 5) {
          remarks = 'Beyond allowance (>5% variation)';
        } else {
          remarks = 'Within allowance (<=5% variation)';
        }
      }

      const lpmNoJoined = Array.from(val.assDlrLpms.keys()).sort((a, b) => (parseInt(a) || 0) - (parseInt(b) || 0)).join(', ') || '---';
      const subdivJoined = Array.from(val.assSubdivs).join(', ') || '---';
      vba1Reconciled.push({
        surveyNo,
        khataNo,
        category: 'ASSIGNED FREEHOLD',
        adangalSum: adSum,
        dlrSum: dlrSum,
        difference: diff,
        status: adSum === dlrSum ? 'OK' : 'Mismatch',
        lpmNo: lpmNoJoined,
        subdivNo: subdivJoined,
        adangalCategory: 'Assigned (Adangal)',
        dlrCategory: 'Assigned (DLR)',
        remarks: remarks
      });
    }
  });

  const jointCultivationsCount = records.filter(r => r.jointCultivator === 'Yes').length;

  // Calculate total DLR acreage taking unique LPM extents only once
  const uniqueDlrLpmExtents: Record<string, number> = {};
  let noLpmDlrSum = 0;
  dlrRecords.forEach(r => {
    const lpm = (r.lpmNo || '').trim();
    const val = r.lpmNoExtent !== undefined ? r.lpmNoExtent : r.extent;
    if (lpm && lpm !== '---') {
      if (uniqueDlrLpmExtents[lpm] === undefined) {
        uniqueDlrLpmExtents[lpm] = val;
      }
    } else {
      noLpmDlrSum += val;
    }
  });
  let calcTotalAcreageDLR = noLpmDlrSum;
  Object.values(uniqueDlrLpmExtents).forEach(ext => {
    calcTotalAcreageDLR += ext;
  });
  calcTotalAcreageDLR = Math.round(calcTotalAcreageDLR * 1000) / 1000;

  const summary: DiscrepancySummary = {
    totalLPMCount: new Set(dlrRecords.map(r => r.lpmNo).filter(Boolean)).size,
    totalAcreageDLR: calcTotalAcreageDLR,
    totalAcreageAdangal: adangalRecords.reduce((acc, curr) => acc + curr.extent, 0),
    totalMismatches: categoryMismatches + extentMismatches + khataMismatches + orphanAdangalCount + orphanDLRCount,
    categoryMismatches,
    extentMismatches,
    khataMismatches,
    orphanAdangalCount,
    orphanDLRCount,
    jointCultivationsCount
  };

  return { reconciled, summary, vba1Reconciled };
}

/**
 * Validates DLR Rules equivalent to VBA 2 Pivots
 */
export interface RuleViolation {
  ruleId: string;
  ruleName: string;
  lpmNo?: string;
  surveyNo?: string;
  khataNo?: string;
  pattadarName?: string;
  landNatureBroad?: string;
  landNatureSub?: string;
  valueFound: string;
  severity: 'high' | 'medium' | 'low';
  description: string;
}

export function validateDLRPivotRules(records: LandRecord[]): RuleViolation[] {
  const violations: RuleViolation[] = [];

  records.forEach(r => {
    if (!r.isDlr) return; // Only apply validation to DLR records
    if (isDeletedByOfficerRemark(r)) return; // Deleted by MRO/RDO/JC, Mutation / Rectification Rejected: excluded everywhere

    // Rule 14: Govt Land (including Assigned & D-Patta) cannot have Aadhaar
    const combinedNature = `${r.landNature || ''} ${r.landNatureBroad || ''} ${r.landNatureSub || ''} ${r.landClassification || ''} ${r.anubhavaNature || ''}`.toLowerCase();
    const isGovt = !isPattaKhata(r) && (combinedNature.includes('govt') || 
                   combinedNature.includes('government') || 
                   combinedNature.includes('assigned') ||
                   combinedNature.includes('assignment') ||
                   combinedNature.includes('d-patta') ||
                   combinedNature.includes('d patta') ||
                   combinedNature.includes('d.patta') ||
                   combinedNature.includes('dpatta') ||
                   combinedNature.includes('d-form') ||
                   combinedNature.includes('dform') ||
                   combinedNature.includes('dkt') ||
                   combinedNature.includes('darkhast'));

    if (isGovt) {
      if (r.aadhaar && r.aadhaar.trim().length > 0) {
        violations.push({
          ruleId: 'RULE_14',
          ruleName: 'Govt Land association with Aadhaar',
          lpmNo: r.lpmNo,
          surveyNo: r.surveyNo,
          khataNo: r.khataNo,
          pattadarName: r.pattadarName,
          landNatureBroad: r.landNatureBroad || '---',
          landNatureSub: r.landNatureSub || '---',
          valueFound: `Aadhaar: ${r.aadhaar}`,
          severity: 'high',
          description: 'A government-owned or assigned land parcel should not have a private Aadhaar number associated.'
        });
      }
    }

    // Rule 16: Private Patta Lands must have Aadhaar No (excluding Govt / D-Patta lands)
    const isExcludedFromPatta = (
      combinedNature.includes('d-patta') ||
      combinedNature.includes('d patta') ||
      combinedNature.includes('d.patta') ||
      combinedNature.includes('dpatta') ||
      combinedNature.includes('d-form') ||
      combinedNature.includes('dform') ||
      combinedNature.includes('dkt') ||
      combinedNature.includes('darkhast') ||
      combinedNature.includes('assigned') ||
      combinedNature.includes('assignment') ||
      combinedNature.includes('govt') ||
      combinedNature.includes('government') ||
      combinedNature.includes('poram') ||
      combinedNature.includes('inam') ||
      combinedNature.includes('endow') ||
      combinedNature.includes('wakf') ||
      combinedNature.includes('waqf') ||
      combinedNature.includes('forest')
    );
    const isPatta = !isExcludedFromPatta && (
      r.landNatureBroad?.toLowerCase().includes('patta') || 
      r.landNatureSub?.toLowerCase().includes('patta') ||
      r.landNature?.toLowerCase().includes('patta')
    );
    if (isPatta) {
      if (!r.aadhaar || r.aadhaar.trim() === '') {
        violations.push({
          ruleId: 'RULE_16',
          ruleName: 'Patta Land missing Aadhaar',
          lpmNo: r.lpmNo,
          surveyNo: r.surveyNo,
          khataNo: r.khataNo,
          pattadarName: r.pattadarName,
          landNatureBroad: r.landNatureBroad || '---',
          landNatureSub: r.landNatureSub || '---',
          valueFound: 'BLANK',
          severity: 'high',
          description: 'Private Patta land requires a valid Aadhaar number for title confirmation.'
        });
      }
    }

    // Rule 18: Mobile number should not be empty
    if (!r.mobile || r.mobile.trim() === '') {
      violations.push({
        ruleId: 'RULE_18',
        ruleName: 'Empty Contact Information',
        lpmNo: r.lpmNo,
        surveyNo: r.surveyNo,
        khataNo: r.khataNo,
        pattadarName: r.pattadarName,
        landNatureBroad: r.landNatureBroad || '---',
        landNatureSub: r.landNatureSub || '---',
        valueFound: 'BLANK',
        severity: 'low',
        description: 'Land record has an empty mobile number or postal address.'
      });
    }

    // Rule 20: Junk values in DLR (special characters in names)
    const junkRegex = /[@*?()$#]/;
    if (junkRegex.test(r.pattadarName) || junkRegex.test(r.relationName)) {
      violations.push({
        ruleId: 'RULE_20',
        ruleName: 'Junk Characters in Name',
        lpmNo: r.lpmNo,
        surveyNo: r.surveyNo,
        khataNo: r.khataNo,
        pattadarName: r.pattadarName,
        landNatureBroad: r.landNatureBroad || '---',
        landNatureSub: r.landNatureSub || '---',
        valueFound: r.pattadarName,
        severity: 'medium',
        description: 'Pattadar or relation name contains illegal characters like @, *, ?, (, $, or #.'
      });
    }

    // Rule 19b: LPM with 0 or empty Khata
    if (!r.khataNo || r.khataNo.trim() === '' || r.khataNo === '0') {
      violations.push({
        ruleId: 'RULE_19B',
        ruleName: 'LPM with 0 or Missing Khata',
        lpmNo: r.lpmNo,
        surveyNo: r.surveyNo,
        khataNo: r.khataNo,
        pattadarName: r.pattadarName,
        landNatureBroad: r.landNatureBroad || '---',
        landNatureSub: r.landNatureSub || '---',
        valueFound: r.khataNo || 'Missing',
        severity: 'high',
        description: 'Land parcel map record does not specify a valid Khata (Land ledger book) number.'
      });
    }
  });

  // Rule 17a: 1 Pattadar = Multiple Aadhaar Numbers
  // Rule 17b: 1 Aadhaar = Multiple Pattadar Names
  // Rule 19a: 1 Pattadar cannot have >1 Khata in the same village
  const nameToAadhaar: Record<string, Set<string>> = {};
  const aadhaarToNames: Record<string, Set<string>> = {};
  const nameToKhatas: Record<string, Set<string>> = {};

  records.forEach(r => {
    if (!r.isDlr || !r.pattadarName || isDeletedByOfficerRemark(r)) return;
    const name = r.pattadarName.trim();
    const aadhaar = r.aadhaar ? r.aadhaar.trim() : '';
    const khata = r.khataNo ? r.khataNo.trim() : '';

    if (aadhaar) {
      if (!nameToAadhaar[name]) nameToAadhaar[name] = new Set();
      nameToAadhaar[name].add(aadhaar);

      if (!aadhaarToNames[aadhaar]) aadhaarToNames[aadhaar] = new Set();
      aadhaarToNames[aadhaar].add(name);
    }

    if (khata && khata !== '---' && khata !== '0') {
      if (!nameToKhatas[name]) nameToKhatas[name] = new Set();
      nameToKhatas[name].add(khata);
    }
  });

  Object.entries(nameToAadhaar).forEach(([name, adSet]) => {
    if (adSet.size > 1) {
      violations.push({
        ruleId: 'RULE_17A',
        ruleName: 'Pattadar with Multiple Aadhaar Numbers',
        pattadarName: name,
        valueFound: Array.from(adSet).join(', '),
        severity: 'high',
        description: `One pattadar name (${name}) is associated with multiple distinct Aadhaar numbers, indicating possible duplicate registrations.`
      });
    }
  });

  Object.entries(aadhaarToNames).forEach(([aadhaar, nameSet]) => {
    if (nameSet.size > 1) {
      violations.push({
        ruleId: 'RULE_17B',
        ruleName: 'Aadhaar associated with Multiple Pattadars',
        valueFound: `Aadhaar: ${aadhaar} -> Names: ${Array.from(nameSet).join(', ')}`,
        severity: 'high',
        description: `One Aadhaar number is registered under multiple different Pattadar names.`
      });
    }
  });

  Object.entries(nameToKhatas).forEach(([name, khataSet]) => {
    if (khataSet.size > 1) {
      violations.push({
        ruleId: 'RULE_19A',
        ruleName: 'Pattadar with Multiple Khatas',
        pattadarName: name,
        valueFound: `Khatas: ${Array.from(khataSet).join(', ')}`,
        severity: 'medium',
        description: `A single pattadar (${name}) holds multiple land ledger Khata numbers in the same village audit.`
      });
    }
  });

  return violations;
}

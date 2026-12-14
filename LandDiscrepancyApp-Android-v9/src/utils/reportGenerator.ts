import { LandRecord, ReconciledRecord, DiscrepancySummary, ShpRecord } from '../types';
import { compareShpWithDlr } from './shapefileParser';
import { RuleViolation, getNormalizedCategoryVBA2, isDeletedByOfficerRemark, isGovtLandRecord, isPattaKhata, get22AStatus } from './reconciler';
import { isInvalidOrSystemSurveyNo } from './excelParser';

export interface ReportSheet {
  name: string;
  id: string;
  description: string;
  headers: string[];
  data: any[];
  title?: string;
  subtitle?: string;
  columnNumbers?: (number | string)[];
  excelSheetName?: string;
  displayBadge?: string;
}

/**
 * Builds hierarchical flat rows resembling a pivot table layout grouped by LPM -> Field1 -> Field2
 */
function buildHierarchicalRows(
  dlr: LandRecord[],
  getField1: (r: LandRecord) => string,
  getField2: (r: LandRecord) => string,
  singleLevel: boolean = false,
  onlyDiscrepancies: boolean = false
): { A: string | number; isNumeric: boolean }[] {
  // Ensure we consider strictly DLR Report records only
  const dlrOnly = dlr.filter(r => r.isDlr);

  // Group DLR records by LPM string once
  const dlrByLpmMap = new Map<string, LandRecord[]>();
  dlrOnly.forEach(r => {
    if (r.lpmNo) {
      let list = dlrByLpmMap.get(r.lpmNo);
      if (!list) {
        list = [];
        dlrByLpmMap.set(r.lpmNo, list);
      }
      list.push(r);
    }
  });

  // Sort unique LPM numbers numerically
  const lpms = Array.from(new Set(dlrOnly.map(r => parseInt(r.lpmNo)).filter(num => !isNaN(num)))).sort((a, b) => a - b);
  const rows: { A: string | number; isNumeric: boolean }[] = [];

  lpms.forEach(lpm => {
    const lpmStr = lpm.toString();
    const lpmRecs = dlrByLpmMap.get(lpmStr);
    if (!lpmRecs || lpmRecs.length === 0) return;

    // Group by Field 1 (Broad Category)
    const groups1: Record<string, LandRecord[]> = {};
    lpmRecs.forEach(r => {
      const val1 = getField1(r) || 'Other';
      if (!groups1[val1]) groups1[val1] = [];
      groups1[val1].push(r);
    });

    if (onlyDiscrepancies) {
      let distinctGroupsCount = 0;
      if (singleLevel) {
        distinctGroupsCount = Object.keys(groups1).length;
      } else {
        const subValsSet = new Set<string>();
        Object.entries(groups1).forEach(([val1, recs1]) => {
          recs1.forEach(r => {
            const val2 = getField2(r) || 'Other';
            subValsSet.add(`${val1}||${val2}`);
          });
        });
        distinctGroupsCount = subValsSet.size;
      }

      // If only 1 distinct group (no discrepancy in DLR data), skip this LPM!
      if (distinctGroupsCount <= 1) {
        return;
      }
    }

    // Add parent LPM row (numeric)
    rows.push({ A: lpm, isNumeric: true });

    Object.entries(groups1).forEach(([val1, recs1]) => {
      rows.push({ A: val1, isNumeric: false });

      if (!singleLevel) {
        // Group by Field 2 (Sub-Category)
        const subVals = Array.from(new Set(recs1.map(r => getField2(r) || 'Other')));
        subVals.forEach(val2 => {
          rows.push({ A: val2, isNumeric: false });
        });
      }
    });
  });

  return rows;
}

/**
 * Generates a pivot sheet with Excel formulas matching the screenshots
 */
function generatePivotSheetWithHelpers(
  sheetId: string,
  sheetName: string,
  sheetDesc: string,
  rows: { A: string | number; isNumeric: boolean }[],
  listHeader: string,
  flagThreshold: number = 2,
  dlr?: LandRecord[],
  getComboString?: (r: LandRecord) => string,
  excelFormulaRange: string = 'DLR_Report!I:I',
  keepOnlyColumnA: boolean = false
): ReportSheet {
  if (keepOnlyColumnA) {
    let colName = 'Different LN';
    if (sheetId === 'S7_DIFFERENT_LC') {
      colName = 'Different LC';
    } else if (sheetId === 'S8_DIFFERENT_LU') {
      colName = 'Different Land Use';
    }
    const data = rows.map(row => ({
      [colName]: row.A
    }));
    return {
      id: sheetId,
      name: sheetName,
      description: sheetDesc,
      headers: [colName],
      data
    };
  }

  const data: any[] = [];
  const computedD: number[] = [];
  const computedLPM: (string | number)[] = [];
  const computedF: (string | number)[] = [];
  const flaggedRows: number[] = [];

  // Pass 1: compute row-level metadata
  let prevD = 0;
  let prevLPM: string | number = '';
  
  rows.forEach((row, idx) => {
    const isNumeric = row.isNumeric;
    
    // D: Cat Counter
    const dVal = isNumeric ? 0 : (prevD + 1);
    computedD.push(dVal);
    prevD = dVal;

    // E: Fill Down LPM
    const lpmVal = isNumeric ? row.A : prevLPM;
    computedLPM.push(lpmVal);
    prevLPM = lpmVal;

    // F: Flagged LPM
    const fVal = (dVal > flagThreshold) ? lpmVal : '';
    computedF.push(fVal);
  });

  // Pass 2: compute Unique Row Index (G) and collect flagged rows
  const seenF = new Set<string | number>();
  computedF.forEach((fVal, idx) => {
    const r = idx + 3; // rows start at row 3
    if (fVal !== '') {
      if (!seenF.has(fVal)) {
        seenF.add(fVal);
        flaggedRows.push(r);
      }
    }
  });

  const flaggedLpms = Array.from(new Set(computedF.filter(v => v !== '')));
  const lpmCombosMap: Record<string, string[]> = {};
  if (dlr && getComboString) {
    const dlrOnly = dlr.filter(r => r.isDlr);
    const dlrByLpmMap = new Map<string, LandRecord[]>();
    dlrOnly.forEach(r => {
      if (r.lpmNo) {
        let list = dlrByLpmMap.get(r.lpmNo);
        if (!list) {
          list = [];
          dlrByLpmMap.set(r.lpmNo, list);
        }
        list.push(r);
      }
    });

    flaggedLpms.forEach(lpm => {
      const lpmRecs = dlrByLpmMap.get(String(lpm)) || [];
      const combos = Array.from(new Set(lpmRecs.map(getComboString)));
      lpmCombosMap[String(lpm)] = combos;
    });
  }

  const maxCombos = flaggedLpms.reduce<number>((max, lpm) => {
    const count = lpmCombosMap[String(lpm)]?.length || 0;
    return count > max ? count : max;
  }, 0);

  const headers = [
    'Row Labels',
    'Is Number',
    'Is Cat',
    'Cat Counter',
    'Fill Down LPM',
    'Flagged LPM',
    'Unique Row Index',
    listHeader
  ];

  const comboLabel = listHeader.replace('Multiple ', '');
  if (getComboString) {
    for (let i = 1; i <= Math.max(2, maxCombos); i++) {
      headers.push(`${comboLabel} ${i}`);
    }
  } else {
    headers.push('Helper H', 'Helper I');
  }

  // Pass 3: build row objects with formulas and pre-computed values
  rows.forEach((row, idx) => {
    const r = idx + 3;
    const isNumeric = row.isNumeric;
    const dVal = computedD[idx];
    const lpmVal = computedLPM[idx];
    const fVal = computedF[idx];
    
    const isNumericStr = isNumeric ? 'TRUE' : 'FALSE';
    const cValStr = isNumeric ? '0' : '1';
    const gVal = fVal !== '' && flaggedRows.includes(r) ? r : '';

    const rowObj: any = {
      'Row Labels': row.A,
      'Is Number': `=ISNUMBER(A${r})||${isNumericStr}`,
      'Is Cat': `=IF(B${r},0,1)||${cValStr}`,
      'Cat Counter': `=IF(C${r}=0,0,D${r-1}+1)||${dVal}`,
    };

    if (r === 3) {
      rowObj['Fill Down LPM'] = `=IF(ISNUMBER(A3),A3,"")||${lpmVal}`;
    } else {
      rowObj['Fill Down LPM'] = `=IF(ISNUMBER(A${r}),A${r},E${r-1})||${lpmVal}`;
    }

    rowObj['Flagged LPM'] = `=IFERROR(IF(D${r}>${flagThreshold},E${r},""),"")||${fVal}`;
    rowObj['Unique Row Index'] = `=IF(F${r}<>"",IF(COUNTIF(F$3:F${r},F${r})=1,ROW(F${r}),""),"")||${gVal}`;

    if (getComboString) {
      const flaggedLpm = idx < flaggedLpms.length ? flaggedLpms[idx] : '';
      
      if (idx === 0) {
        rowObj[listHeader] = `=FILTER(F3:F${rows.length + 2},F3:F${rows.length + 2}<>"")||${flaggedLpm}`;
      } else {
        rowObj[listHeader] = flaggedLpm ? `||${flaggedLpm}` : '||';
      }

      const combos = flaggedLpm ? (lpmCombosMap[String(flaggedLpm)] || []) : [];
      for (let i = 1; i <= Math.max(2, maxCombos); i++) {
        const colName = `${comboLabel} ${i}`;
        const comboVal = combos[i - 1] || '';
        if (flaggedLpm) {
          if (i === 1) {
            rowObj[colName] = `=TRANSPOSE(UNIQUE(FILTER(${excelFormulaRange},DLR_Report!B:B=H${idx + 3})))||${comboVal}`;
          } else {
            rowObj[colName] = `||${comboVal}`;
          }
        } else {
          rowObj[colName] = '||';
        }
      }
    } else {
      let hVal = '';
      if (idx < flaggedRows.length) {
        const fRow = flaggedRows[idx];
        hVal = String(rows[fRow - 3].A);
      }
      rowObj['Helper H'] = '';
      rowObj['Helper I'] = '';
      rowObj[listHeader] = `=IFERROR(INDEX($A:$A,SMALL($G:$G,ROW(A${r-2}))),"")||${hVal}`;
    }

    data.push(rowObj);
  });

  return {
    id: sheetId,
    name: sheetName,
    description: sheetDesc,
    headers,
    data
  };
}

/**
 * Generates the specific 1.Multiple extents sheet matching Screenshot 1 but cleaned up and listed separately
 */
function generateMultipleExtentsSheet(dlr: LandRecord[]): ReportSheet {
  const headers = [
    'Category / Issue Type',
    'LPM Number',
    'Extent Values Found',
    'Minimum Extent',
    'Maximum Extent',
    'Difference',
    'Audit Status',
    'Remarks / Verification Guideline'
  ];

  // Strictly consider DLR Report records only
  const dlrOnly = dlr.filter(r => r.isDlr);

  // Group by LPM No, find Max and Min extents in DLR records
  const lpmExtents: Record<string, number[]> = {};
  dlrOnly.forEach(r => {
    if (!r.lpmNo || r.lpmNo.trim() === '' || r.lpmNo === '---') return;
    if (!lpmExtents[r.lpmNo]) lpmExtents[r.lpmNo] = [];
    const val = r.lpmNoExtent !== undefined ? r.lpmNoExtent : r.extent;
    lpmExtents[r.lpmNo].push(val);
  });

  const lpmsSorted = Object.keys(lpmExtents)
    .map(Number)
    .filter(n => !isNaN(n))
    .sort((a, b) => a - b);

  // Filter out and collect different LPM extents
  const diffExtentsList: { lpm: number; extents: number[]; min: number; max: number; diff: number }[] = [];
  lpmsSorted.forEach(lpm => {
    const extents = lpmExtents[lpm.toString()] || [];
    if (extents.length === 0) return;
    let min = extents[0];
    let max = extents[0];
    for (let i = 1; i < extents.length; i++) {
      if (extents[i] < min) min = extents[i];
      if (extents[i] > max) max = extents[i];
    }
    const diff = Math.round((max - min) * 1000) / 1000;
    if (diff > 0.001) {
      diffExtentsList.push({ lpm, extents, min, max, diff });
    }
  });

  const data: any[] = [];
  let currentIdx = 0;

  // Add DIFFERENT LPM EXTENTS
  diffExtentsList.forEach(item => {
    const r = currentIdx + 3;
    const uniqueExtentsStr = Array.from(new Set(item.extents))
      .map(e => e.toFixed(3))
      .join(', ');

    data.push({
      'Category / Issue Type': 'Different LPM Extents',
      'LPM Number': item.lpm,
      'Extent Values Found': uniqueExtentsStr,
      'Minimum Extent': item.min,
      'Maximum Extent': item.max,
      'Difference': `=IF(ISNUMBER(E${r}),E${r}-D${r},"")||${item.diff.toFixed(3)}`,
      'Audit Status': 'Extent Mismatch',
      'Remarks / Verification Guideline': `LPM has ${item.extents.length} registrations with differing extents in DLR Report. Each LPM must have a unique extent.`
    });
    currentIdx++;
  });

  return {
    id: 'S07_MULTIPLE_EXTENTS',
    name: '07. Multiple Extents (Pivot 1)',
    description: 'Lists all identified LPM spatial discrepancies with differing extents strictly within DLR Report data.',
    headers,
    data
  };
}

/**
 * Computes all 30 distinct sheets/pivots/reports based on the village land records dataset.
 */
export function generateAll30Reports(
  records: LandRecord[],
  reconciled: ReconciledRecord[],
  violations: RuleViolation[],
  summary: DiscrepancySummary,
  vba1Reconciled: ReconciledRecord[],
  shpRecords: ShpRecord[] = []
): ReportSheet[] {
  // Records with status Mutation Rejected / Rectification Rejected or remarks Deleted by MRO / RDO / JC / Officer
  // are excluded from every analysis sheet. (Sheets 38 & 39 stay raw mirrors of the uploaded files.)
  const dlrAll = records.filter(r => r.isDlr);
  const adangalAll = records.filter(r => !r.isDlr);
  const dlr = dlrAll.filter(r => !isDeletedByOfficerRemark(r));
  const adangal = adangalAll.filter(r => !isDeletedByOfficerRemark(r));

  // Pre-build index maps for fast O(1) lookups
  const dlrByLpmMap = new Map<string, LandRecord[]>();
  dlr.forEach(r => {
    if (r.lpmNo) {
      let list = dlrByLpmMap.get(r.lpmNo);
      if (!list) {
        list = [];
        dlrByLpmMap.set(r.lpmNo, list);
      }
      list.push(r);
    }
  });

  const adangalByNumericLpmMap = new Map<number, LandRecord>();
  adangal.forEach(r => {
    if (r.lpmNo) {
      const num = parseInt(r.lpmNo);
      if (!isNaN(num) && !adangalByNumericLpmMap.has(num)) {
        adangalByNumericLpmMap.set(num, r);
      }
    }
  });

  const dlrValidSurveysByLpmMap = new Map<string, string[]>();
  dlr.forEach(r => {
    if (r.lpmNo && r.surveyNo && r.surveyNo.trim() !== '' && r.surveyNo !== '---') {
      let list = dlrValidSurveysByLpmMap.get(r.lpmNo);
      if (!list) {
        list = [];
        dlrValidSurveysByLpmMap.set(r.lpmNo, list);
      }
      list.push(r.surveyNo);
    }
  });

  const adangalValidSurveysByLpmMap = new Map<string, string[]>();
  adangal.forEach(r => {
    if (r.lpmNo && r.surveyNo && r.surveyNo.trim() !== '' && r.surveyNo !== '---') {
      let list = adangalValidSurveysByLpmMap.get(r.lpmNo);
      if (!list) {
        list = [];
        adangalValidSurveysByLpmMap.set(r.lpmNo, list);
      }
      list.push(r.surveyNo);
    }
  });

  const violationsByRuleMap = new Map<string, RuleViolation[]>();
  violations.forEach(v => {
    let list = violationsByRuleMap.get(v.ruleId);
    if (!list) {
      list = [];
      violationsByRuleMap.set(v.ruleId, list);
    }
    list.push(v);
  });

  const sheets: ReportSheet[] = [];

  // Helper to add a sheet
  const addSheet = (
    id: string,
    name: string,
    desc: string,
    headers: string[],
    data: any[],
    meta?: {
      title?: string;
      subtitle?: string;
      columnNumbers?: (number | string)[];
      excelSheetName?: string;
      displayBadge?: string;
    }
  ) => {
    sheets.push({ id, name, description: desc, headers, data, ...meta });
  };

  // Helper to safely extract numeric values for number-wise sorting
  const parseNumSafe = (val: any): number => {
    if (typeof val === 'number') return val;
    if (!val) return 999999999;
    const match = String(val).match(/\d+/);
    return match ? parseInt(match[0], 10) : 999999999;
  };

  // 01. Dashboard Overview
  addSheet(
    'S01_DASHBOARD',
    '01. Dashboard Overview',
    'Executive summary statistics and discrepancy matrices of the current village land audit.',
    ['Metric', 'Value', 'Context / Status'],
    [
      { 'Metric': 'Total Surveyed LPMs', 'Value': summary.totalLPMCount, 'Context / Status': 'Unique parcels indexed in DLR' },
      { 'Metric': 'Total DLR Acreage', 'Value': `${summary.totalAcreageDLR.toFixed(3)} Ac`, 'Context / Status': 'Total DLR registry area' },
      { 'Metric': 'Total Adangal Acreage', 'Value': `${summary.totalAcreageAdangal.toFixed(3)} Ac`, 'Context / Status': 'Total Adangal registry area' },
      { 'Metric': 'Total Discrepancies Found', 'Value': summary.totalMismatches, 'Context / Status': 'Requires field verification / adjustment' },
      { 'Metric': 'Category Mismatches', 'Value': summary.categoryMismatches, 'Context / Status': 'Fuzzy classification variance' },
      { 'Metric': 'Extent Mismatches', 'Value': summary.extentMismatches, 'Context / Status': 'Enjoyed vs Surveyed acreage variance' },
      { 'Metric': 'Khata Mismatches', 'Value': summary.khataMismatches, 'Context / Status': 'Record associated with non-matching Khatas' },
      { 'Metric': 'Orphan Adangal Records', 'Value': summary.orphanAdangalCount, 'Context / Status': 'Adangal surveys missing entirely from maps' },
      { 'Metric': 'Orphan DLR Records', 'Value': summary.orphanDLRCount, 'Context / Status': 'LPM maps completely missing from Adangal' },
      { 'Metric': 'Joint Cultivation Records', 'Value': summary.jointCultivationsCount, 'Context / Status': 'Joint holdings flagged' }
    ]
  );

  // 02. Discrepancy Report (Sorted by Survey No, then LPM No)
  const sortedReconciled = [...reconciled].sort((a, b) => {
    const sDiff = parseNumSafe(a.surveyNo) - parseNumSafe(b.surveyNo);
    if (sDiff !== 0) return sDiff;
    return parseNumSafe(a.lpmNo) - parseNumSafe(b.lpmNo);
  });

  addSheet(
    'S02_RECON_REPORT',
    '02. Adangal vs DLR Discrepancies',
    'The primary reconciliation list checking all enjoyed Adangal surveys against surveyed DLR LPM parcels.',
    ['Survey No', 'Khata No', 'LPM Number', 'Adangal Category', 'Land Nature (Broad Category)', 'Land Nature (Sub Category)', 'Adangal Sum (Ac)', 'DLR Sum (Ac)', 'Variance (Ac)', 'Audit Status', 'Remarks / Explanation'],
    sortedReconciled.map(r => ({
      'Survey No': r.surveyNo,
      'Khata No': r.khataNo,
      'LPM Number': r.lpmNo || '---',
      'Adangal Category': r.adangalCategory || '---',
      'Land Nature (Broad Category)': r.dlrLandNatureBroad || r.dlrCategory || '---',
      'Land Nature (Sub Category)': r.dlrLandNatureSub || r.dlrCategory || '---',
      'Adangal Sum (Ac)': r.adangalSum,
      'DLR Sum (Ac)': r.dlrSum,
      'Variance (Ac)': r.difference,
      'Audit Status': r.status,
      'Remarks / Explanation': r.remarks
    }))
  );

  // 03. Freehold Discrepancies 2023 (Sorted by Survey No, then LPM No)
  const freehold2023Records = sortedReconciled.filter(r => {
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

  addSheet(
    'S03_FREEHOLD_DISCREPANCIES',
    '03. Freehold Discrepancies 2023',
    'Auditing Pahani Result Freehold records: Govt Land Alloted (Assigned land made free hold in 2023) and Service Inam (Village service Inam made freehold in 2023) against DLR registry.',
    ['Survey No', 'Khata No', 'LPM Number', 'Notional Sub Div.No.', 'Adangal Category', 'Land Nature (Broad Category)', 'Land Nature (Sub Category)', 'Adangal Sum (Ac)', 'DLR Sum (Ac)', 'Variance (Ac)', 'Audit Status', 'Remarks / Explanation'],
    freehold2023Records.map(r => ({
      'Survey No': r.surveyNo,
      'Khata No': r.khataNo,
      'LPM Number': r.lpmNo || '---',
      'Notional Sub Div.No.': r.subdivNo || '---',
      'Adangal Category': r.adangalCategory || '---',
      'Land Nature (Broad Category)': r.dlrLandNatureBroad || r.dlrCategory || '---',
      'Land Nature (Sub Category)': r.dlrLandNatureSub || r.dlrCategory || '---',
      'Adangal Sum (Ac)': r.adangalSum,
      'DLR Sum (Ac)': r.dlrSum,
      'Variance (Ac)': r.difference,
      'Audit Status': r.status,
      'Remarks / Explanation': r.remarks
    }))
  );

  // 04. Freehold Detailed Report
  const freeholdDetailedData = generateFreeholdDetailedReportData(records);
  addSheet(
    'S04_FREEHOLD_FORMAT_REPORT',
    '04. Freehold Report',
    'Detailed freehold audit matching Adangal enjoyer extents with DLR LPM extents grouped by Survey Number and Khata.',
    [
      'SI. NO',
      'Survey No',
      'Total Extent',
      'Land Nature',
      'KHATA NO.',
      'Pattadar Name/Relation name',
      'Enjoyment extent',
      'Category',
      'LPM',
      'Notional Sub Div.No.',
      'LPM EXTENT',
      'Nature of the land / Sub Nature',
      'Variation',
      'REMARKS'
    ],
    freeholdDetailedData
  );

  // 05. Freehold Data Check (Sorted by LPM No, then Survey No)
  const sortedVba1 = [...vba1Reconciled].sort((a, b) => {
    const lDiff = parseNumSafe(a.lpmNo) - parseNumSafe(b.lpmNo);
    if (lDiff !== 0) return lDiff;
    return parseNumSafe(a.surveyNo) - parseNumSafe(b.surveyNo);
  });
  addSheet(
    'S05_VBA_STAGE_1',
    '05. Freehold Data Check',
    'Detailed freehold audit comparing Inam and Assigned land categories between DLR and Adangal registries.',
    ['LPM No', 'Notional Sub Div.No.', 'Survey No', 'Khata No', 'Freehold Category', 'Adangal Sum (Ac)', 'DLR Sum (Ac)', 'Difference (Ac)', 'Status', 'Remarks'],
    sortedVba1.map(r => ({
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
    }))
  );

  // 06. VRO Duties Checklist (Sorted by Rule ID, then LPM No)
  const sortedViolations = [...violations].sort((a, b) => {
    const rComp = a.ruleId.localeCompare(b.ruleId);
    if (rComp !== 0) return rComp;
    return parseNumSafe(a.lpmNo) - parseNumSafe(b.lpmNo);
  });
  addSheet(
    'S06_VRO_DUTIES',
    '06. VRO Duties Checklist',
    'Village Revenue Officer (VRO) land registry data integrity checks (Aadhaar, Contact, Khata rules).',
    ['Rule ID', 'Rule Name', 'LPM No', 'Survey No', 'Khata No', 'Pattadar Name', 'Land Nature (Broad Category)', 'Land Nature (Sub Category)', 'Offending Value', 'Risk Severity', 'Detailed Description'],
    sortedViolations.map(v => ({
      'Rule ID': v.ruleId,
      'Rule Name': v.ruleName,
      'LPM No': v.lpmNo || '---',
      'Survey No': v.surveyNo || '---',
      'Khata No': v.khataNo || '---',
      'Pattadar Name': v.pattadarName || '---',
      'Land Nature (Broad Category)': v.landNatureBroad || '---',
      'Land Nature (Sub Category)': v.landNatureSub || '---',
      'Offending Value': v.valueFound,
      'Risk Severity': v.severity.toUpperCase(),
      'Detailed Description': v.description
    }))
  );

  // 07. Multiple extents (VBA Pivot 1)
  sheets.push(generateMultipleExtentsSheet(dlr));

  // 08. Different Land Natures (VBA Pivot 2)
  const landNatureRows = buildHierarchicalRows(dlr, r => r.landNatureBroad || 'Other', r => r.landNatureSub || 'Other', false, true);
  sheets.push(generatePivotSheetWithHelpers(
    'S08_DIFFERENT_NATURES',
    '08. Different Land Natures (Pivot 2)',
    'Pivot breakdown of distinct Land Natures assigned to identical LPM numbers (VBA Pivot 2).',
    landNatureRows,
    'Multiple Land Nature',
    2,
    dlr,
    r => {
      const b = r.landNatureBroad || 'Other';
      const s = r.landNatureSub || 'Other';
      return `${b} (${s})`;
    },
    'DLR_Report!I:I&" ("&DLR_Report!J:J&")"',
    true
  ));

  // 09. Different LC (VBA Pivot 3)
  const landClassRows = buildHierarchicalRows(dlr, r => r.landClassificationBroad || 'Other', r => r.landClassificationSub || 'Other', false, true);
  sheets.push(generatePivotSheetWithHelpers(
    'S09_DIFFERENT_LC',
    '09. Different Land Classifications (Pivot 3)',
    'Pivot breakdown of distinct Land Classifications assigned to identical LPM numbers (VBA Pivot 3).',
    landClassRows,
    'Multiple Land Classification',
    2,
    dlr,
    r => {
      const b = r.landClassificationBroad || 'Other';
      const s = r.landClassificationSub || 'Other';
      return `${b} (${s})`;
    },
    'DLR_Report!K:K&" ("&DLR_Report!L:L&")"',
    true
  ));

  // 10. Different Nature of Land Use (VBA Pivot 4)
  const landUseRows = buildHierarchicalRows(dlr, r => r.landUse || 'Agriculture', r => r.landUse || 'Agriculture', true, true);
  sheets.push(generatePivotSheetWithHelpers(
    'S10_DIFFERENT_LU',
    '10. Different Land Uses (Pivot 4)',
    'Pivot breakdown of distinct land use values assigned to identical LPM numbers (VBA Pivot 4).',
    landUseRows,
    'Multiple Land Use',
    1,
    undefined,
    undefined,
    undefined,
    true
  ));

  // Helper to create filtered subsets from DLR (sorted number-wise by LPM No)
  const makeFilteredSheet = (id: string, name: string, desc: string, filterFn: (r: LandRecord) => boolean) => {
    const list = dlr
      .filter(filterFn)
      .sort((a, b) => parseNumSafe(a.lpmNo) - parseNumSafe(b.lpmNo))
      .map(r => ({
        'LPM No': r.lpmNo,
        'Survey No': r.surveyNo,
        'Subdivision No': r.subdivNo || '---',
        'Khata No': r.khataNo,
        'Pattadar Name': r.pattadarName,
        'Relation': r.relationName,
        'Aadhaar': r.aadhaar || '---',
        'Nature of Land Use': r.landUse || 'Agriculture',
        'Land Nature (Broad Category)': r.landNatureBroad || '---',
        'Land Nature (Sub-Category)': r.landNatureSub || '---',
        'Land Classification (Broad Category)': r.landClassificationBroad || '---',
        'Land Classification (Sub-Category)': r.landClassificationSub || '---',
        'Extent (Ac)': r.extent
      }));
    addSheet(
      id,
      name,
      desc,
      [
        'LPM No',
        'Survey No',
        'Subdivision No',
        'Khata No',
        'Pattadar Name',
        'Relation',
        'Aadhaar',
        'Nature of Land Use',
        'Land Nature (Broad Category)',
        'Land Nature (Sub-Category)',
        'Land Classification (Broad Category)',
        'Land Classification (Sub-Category)',
        'Extent (Ac)'
      ],
      list.length > 0 ? list : [{
        'LPM No': 'NONE',
        'Survey No': '---',
        'Subdivision No': '---',
        'Khata No': '---',
        'Pattadar Name': '---',
        'Relation': '---',
        'Aadhaar': '---',
        'Nature of Land Use': '---',
        'Land Nature (Broad Category)': '---',
        'Land Nature (Sub-Category)': '---',
        'Land Classification (Broad Category)': '---',
        'Land Classification (Sub-Category)': '---',
        'Extent (Ac)': 0
      }]
    );
  };

  // 11. Sheet 8 Endowment Land
  makeFilteredSheet(
    'S11_ENDOWMENT_LAND',
    '11. Endowment Land (Sheet 8)',
    'All DLR records classified as Endowment / Temple / Waqf assets.',
    r => (r.landNatureBroad || '').toLowerCase().includes('endow') || (r.landNatureSub || '').toLowerCase().includes('endow')
  );

  // 12. Sheet 9a Govt Land (including D-Patta, Assigned)
  makeFilteredSheet(
    'S12_GOVT_LAND',
    '12. Govt Land (Sheet 9a)',
    'All government possessed parcels (Poramboke, Assigned, D-Patta, Allotted lands) under DLR.',
    // Every Govt-nature DLR row is listed; only Deleted / Mutation Rejected / Rectification Rejected rows are skipped (already excluded from `dlr`)
    r => isGovtLandRecord(r)
  );

  // 13. Sheet 9b Forest Land
  makeFilteredSheet(
    'S13_FOREST_LAND',
    '13. Forest Land (Sheet 9b)',
    'All protected reserve and village forests marked under DLR.',
    r => (r.landNatureBroad || '').toLowerCase().includes('forest') || (r.landNatureSub || '').toLowerCase().includes('forest')
  );

  // 14. Sheet 10 Inam Land
  makeFilteredSheet(
    'S14_INAM_LAND',
    '14. Inam Land (Sheet 10)',
    'All historic Inam/Gifted holdings currently audited for freehold eligibility.',
    r => (r.landNatureBroad || '').toLowerCase().includes('inam') || (r.landNatureSub || '').toLowerCase().includes('inam')
  );

  // 15. Sheet 11 Patta Land (Strictly excluding Govt, D-Patta, Assigned lands)
  makeFilteredSheet(
    'S15_PATTA_LAND',
    '15. Patta Land (Sheet 11)',
    'All registered private citizen Patta title holdings in the village (strictly excluding D-Patta / Govt / Assigned lands).',
    r => {
      const broad = (r.landNatureBroad || '').toLowerCase();
      const sub = (r.landNatureSub || '').toLowerCase();
      const nature = (r.landNature || '').toLowerCase();
      const classBroad = (r.landClassificationBroad || '').toLowerCase();
      const classSub = (r.landClassificationSub || '').toLowerCase();
      const classification = (r.landClassification || '').toLowerCase();
      const anubhava = (r.anubhavaNature || '').toLowerCase();
      const combined = `${broad} ${sub} ${nature} ${classBroad} ${classSub} ${classification} ${anubhava}`;

      // Exclude all government, D-patta, assigned, inam, endowment, wakf, forest, or poramboke lands
      const isGovtOrSpecial = combined.includes('d-patta') ||
                              combined.includes('d patta') ||
                              combined.includes('d.patta') ||
                              combined.includes('dpatta') ||
                              combined.includes('d-form') ||
                              combined.includes('d form') ||
                              combined.includes('dkt') ||
                              combined.includes('darkhast') ||
                              combined.includes('assigned') ||
                              combined.includes('assignment') ||
                              combined.includes('govt') ||
                              combined.includes('government') ||
                              combined.includes('poram') ||
                              combined.includes('poramboke') ||
                              combined.includes('inam') ||
                              combined.includes('endow') ||
                              combined.includes('wakf') ||
                              combined.includes('waqf') ||
                              combined.includes('forest') ||
                              combined.includes('డి-పట్టా') ||
                              combined.includes('డి పట్టా') ||
                              combined.includes('డి.పట్టా') ||
                              combined.includes('అసైన్డ్');

      // Private patta khata (more than 5 digits) is Patta unless the land NATURE itself says Govt / Inam / Endowment / etc.
      if (isPattaKhata(r)) {
        const natureOnly = `${broad} ${sub} ${nature}`;
        const natureSpecial = ['govt', 'government', 'assigned', 'd-patta', 'd patta', 'dpatta', 'poram', 'inam', 'endow', 'wakf', 'waqf', 'forest', 'ప్రభుత్వ', 'పోరంబోకు', 'అసైన్డ్']
          .some(t => natureOnly.includes(t));
        if (!natureSpecial) return true;
      }

      if (isGovtOrSpecial) return false;

      return broad.includes('patta') || sub.includes('patta') || nature.includes('patta') || broad.includes('private') || sub.includes('private');
    }
  );

  // 16. Sheet 12 Wakf Land
  makeFilteredSheet(
    'S16_WAKF_LAND',
    '16. Wakf Land (Sheet 12)',
    'All Islamic community trust Waqf assets tracked under DLR.',
    r => (r.landNatureBroad || '').toLowerCase().includes('wakf') || 
         (r.landNatureBroad || '').toLowerCase().includes('waqf') || 
         (r.landNatureSub || '').toLowerCase().includes('wakf') || 
         (r.landNatureSub || '').toLowerCase().includes('waqf')
  );

  // 17. Broad Pivot LN (Pivot 9)
  const compileLNPivot = () => {
    const counts: Record<string, { broad: string; sub: string; count: number; extent: number }> = {};
    let tot = 0;
    const seenLpms = new Set<string>();
    const uniqueDlr: LandRecord[] = [];
    dlr.filter(r => !isDeletedByOfficerRemark(r)).forEach(r => {
      if (r.lpmNo && r.lpmNo.trim()) {
        if (!seenLpms.has(r.lpmNo.trim())) {
          seenLpms.add(r.lpmNo.trim());
          uniqueDlr.push(r);
        }
      } else {
        uniqueDlr.push(r);
      }
    });

    uniqueDlr.forEach(r => {
      const broad = r.landNatureBroad || 'Other';
      const sub = r.landNatureSub || 'Other';
      const key = `${broad}||${sub}`;
      if (!counts[key]) counts[key] = { broad, sub, count: 0, extent: 0 };
      counts[key].count++;
      const val = r.lpmNoExtent !== undefined ? r.lpmNoExtent : r.extent;
      counts[key].extent += val;
      tot += val;
    });
    return Object.values(counts)
      .sort((a, b) => b.extent - a.extent)
      .map(d => ({
        'Land Nature Broad Category (Col I)': d.broad,
        'Land Nature Sub-Category (Col J)': d.sub,
        'Parcels Count': d.count,
        'Total Area (Ac)': Math.round(d.extent * 1000) / 1000,
        'Share (%)': tot > 0 ? `${((d.extent / tot) * 100).toFixed(2)}%` : '0%'
      }));
  };

  addSheet(
    'S17_PIVOT_LN',
    '17. Broad Pivot LN (Pivot 9)',
    'Aggregated acreage distribution by Broad Land Nature (Col I) and Sub-Category (Col J) in DLR (excluding records with Deleted by JC/MRO/RDO remarks or Mutation/Rectification Rejected status).',
    ['Land Nature Broad Category (Col I)', 'Land Nature Sub-Category (Col J)', 'Parcels Count', 'Total Area (Ac)', 'Share (%)'],
    compileLNPivot()
  );

  // 18. Broad Pivot LC (Pivot 10)
  const compileLCPivot = () => {
    const counts: Record<string, { broad: string; sub: string; count: number; extent: number }> = {};
    let tot = 0;
    const seenLpms = new Set<string>();
    const uniqueDlr: LandRecord[] = [];
    dlr.filter(r => !isDeletedByOfficerRemark(r)).forEach(r => {
      if (r.lpmNo && r.lpmNo.trim()) {
        if (!seenLpms.has(r.lpmNo.trim())) {
          seenLpms.add(r.lpmNo.trim());
          uniqueDlr.push(r);
        }
      } else {
        uniqueDlr.push(r);
      }
    });

    uniqueDlr.forEach(r => {
      const broad = r.landClassificationBroad || 'Other';
      const sub = r.landClassificationSub || 'Other';
      const key = `${broad}||${sub}`;
      if (!counts[key]) counts[key] = { broad, sub, count: 0, extent: 0 };
      counts[key].count++;
      const val = r.lpmNoExtent !== undefined ? r.lpmNoExtent : r.extent;
      counts[key].extent += val;
      tot += val;
    });
    return Object.values(counts)
      .sort((a, b) => b.extent - a.extent)
      .map(d => ({
        'Land Classification Broad Category (Col K)': d.broad,
        'Land Classification Sub-Category (Col L)': d.sub,
        'Parcels Count': d.count,
        'Total Area (Ac)': Math.round(d.extent * 1000) / 1000,
        'Share (%)': tot > 0 ? `${((d.extent / tot) * 100).toFixed(2)}%` : '0%'
      }));
  };

  addSheet(
    'S18_PIVOT_LC',
    '18. Broad Pivot LC (Pivot 10)',
    'Aggregated classification acreage showing Broad (Col K) and Sub-Category (Col L) distribution.',
    ['Land Classification Broad Category (Col K)', 'Land Classification Sub-Category (Col L)', 'Parcels Count', 'Total Area (Ac)', 'Share (%)'],
    compileLCPivot()
  );

  // 19. LPM Sequence Gaps (Pivot 11) (Sorted numerically)
  const lpms = dlr
    .map(r => parseInt(r.lpmNo, 10))
    .filter(num => !isNaN(num) && num > 0 && num <= 100000 && Number.isSafeInteger(num))
    .sort((a, b) => a - b);
  const gaps: any[] = [];
  
  const dlrSurveyNos = new Set(dlr.map(r => (r.surveyNo || '').trim().toLowerCase()).filter(Boolean));
  const adangalSurveyNos = Array.from(new Set(
    adangal
      .map(r => (r.surveyNo || '').trim())
      .filter(s => s && !dlrSurveyNos.has(s.toLowerCase()))
  ));

  if (lpms.length > 1) {
    const min = lpms[0];
    const max = Math.min(lpms[lpms.length - 1], min + 5000);
    const present = new Set(lpms);
    for (let i = min; i <= max; i++) {
      if (!present.has(i)) {
        const adMatch = adangalByNumericLpmMap.get(i);
        const missingSurvey = adMatch ? adMatch.surveyNo : '---';

        gaps.push({
          'Omitted LPM': `LPM ${i}`,
          'Expected Sequence Position': i,
          'Missing Survey No in DLR': missingSurvey,
          'Status': 'Unregistered / Missing Map'
        });

        if (gaps.length >= 1000) break;
      }
    }
  }

  const associatedSurveysInGaps = new Set(gaps.map(g => g['Missing Survey No in DLR']).filter(s => s !== '---'));
  const otherMissingSurveys = adangalSurveyNos.filter(s => !associatedSurveysInGaps.has(s));

  otherMissingSurveys.forEach(s => {
    gaps.push({
      'Omitted LPM': '---',
      'Expected Sequence Position': '---',
      'Missing Survey No in DLR': s,
      'Status': 'Survey No completely missing from DLR'
    });
  });

  const sortedGaps = [...gaps].sort((a, b) => parseNumSafe(a['Expected Sequence Position']) - parseNumSafe(b['Expected Sequence Position']));

  addSheet(
    'S19_LPM_SEQUENCE_GAPS',
    '19. LPM Sequence Gaps (Pivot 11)',
    'List of gaps in the sequential LPM mapping system and survey numbers missing from DLR.',
    ['Omitted LPM', 'Expected Sequence Position', 'Missing Survey No in DLR', 'Status'],
    sortedGaps.length > 0 ? sortedGaps : [{ 'Omitted LPM': 'NONE', 'Expected Sequence Position': '---', 'Missing Survey No in DLR': '---', 'Status': 'Continuous sequence' }]
  );

  // 20. Duplicate LPM Registers (Pivot 1) (Sorted numerically by LPM No)
  const lpmCounts: Record<string, LandRecord[]> = {};
  dlr.forEach(r => {
    if (r.lpmNo) {
      if (!lpmCounts[r.lpmNo]) lpmCounts[r.lpmNo] = [];
      lpmCounts[r.lpmNo].push(r);
    }
  });
  const dupsList = Object.entries(lpmCounts)
    .filter(([_, list]) => list.length > 1)
    .map(([lpmNo, list]) => {
      const missingCount = list.filter(r => !r.surveyNo || r.surveyNo.trim() === '' || r.surveyNo === '---').length;
      const validSurveys = list.map(r => r.surveyNo).filter(s => s && s.trim() !== '' && s !== '---');
      const adMatches = adangalValidSurveysByLpmMap.get(lpmNo) || [];
      const allPossibleSurveys = Array.from(new Set([...validSurveys, ...adMatches]));
      
      let missingSurveyStatus = 'None';
      if (missingCount > 0) {
        if (allPossibleSurveys.length > 0) {
          missingSurveyStatus = `Missing in ${missingCount} row(s) (Identified as: ${allPossibleSurveys.join(', ')})`;
        } else {
          missingSurveyStatus = `Missing in ${missingCount} row(s) (Unidentified)`;
        }
      }

      const uniqueLandUses = Array.from(new Set(list.map(r => r.landUse || 'Agriculture')));
      const landUseStr = uniqueLandUses.join('; ');

      const groupKhatas = Array.from(new Set(list.map(r => r.khataNo).filter(k => k && k.trim() !== '' && k !== '---')));
      const hasMultipleGroupKhatas = groupKhatas.length > 1;
      const hasAgri = uniqueLandUses.some(lu => {
        const l = lu.trim().toLowerCase();
        return l === 'agriculture' || l.includes('agri') || l === '';
      });
      const toBeAdded = (hasAgri && hasMultipleGroupKhatas)
        ? `Yes (Agriculture with multiple Khatas: ${groupKhatas.join(', ')})`
        : 'No';

      return {
        'Duplicate LPM No': lpmNo,
        'Registrations Count': list.length,
        'Associated Surveys': Array.from(new Set(list.map(r => r.surveyNo || 'MISSING'))).join(', '),
        'Missing Survey in DLR': missingSurveyStatus,
        'Nature of Land Use': landUseStr,
        'To be Added to Joint Cultivation List': toBeAdded,
        'Pattadars / Owners': list.map(r => r.pattadarName).join('; ')
      };
    })
    .sort((a, b) => parseNumSafe(a['Duplicate LPM No']) - parseNumSafe(b['Duplicate LPM No']));

  addSheet(
    'S20_DUPLICATE_LPMS',
    '20. Duplicate LPM Registers (Pivot 1)',
    'Flags overlapping boundaries where a single LPM number is registered to multiple independent owners, identifying any missing survey numbers in DLR Column D.',
    ['Duplicate LPM No', 'Registrations Count', 'Associated Surveys', 'Missing Survey in DLR', 'Nature of Land Use', 'To be Added to Joint Cultivation List', 'Pattadars / Owners'],
    dupsList.length > 0 ? dupsList : [{ 'Duplicate LPM No': 'NONE', 'Registrations Count': 0, 'Associated Surveys': '---', 'Missing Survey in DLR': '---', 'Nature of Land Use': '---', 'To be Added to Joint Cultivation List': '---', 'Pattadars / Owners': 'Clean' }]
  );

  // 21. Missing Survey Numbers in DLR (Pivot 12a) (Sorted by DLR Sl.No)
  const missingDlrSurveysList: any[] = [];
  dlr.forEach((r, idx) => {
    const isMissing = !r.surveyNo || r.surveyNo.trim() === '' || r.surveyNo === '---';
    if (isMissing) {
      const lpmNo = r.lpmNo || '---';
      const otherDlrSurveys = dlrValidSurveysByLpmMap.get(lpmNo) || [];
      const adSurveys = adangalValidSurveysByLpmMap.get(lpmNo) || [];
      const allFound = Array.from(new Set([...otherDlrSurveys, ...adSurveys]));
      
      let identifiedSurvey = 'Unidentified';
      let source = '---';
      if (allFound.length > 0) {
        identifiedSurvey = allFound.join(', ');
        const matchedDlr = otherDlrSurveys.length > 0;
        const matchedAd = adSurveys.length > 0;
        if (matchedDlr && matchedAd) {
          source = 'Matched in DLR and Adangal records';
        } else if (matchedDlr) {
          source = 'Matched in other DLR records with same LPM';
        } else {
          source = 'Matched in Adangal records with same LPM';
        }
      } else {
        let pIndex = -1;
        for (let i = idx - 1; i >= 0; i--) {
          const s = dlr[i].surveyNo;
          if (s && s.trim() !== '' && s !== '---') {
            pIndex = i;
            break;
          }
        }
        let sIndex = -1;
        for (let i = idx + 1; i < dlr.length; i++) {
          const s = dlr[i].surveyNo;
          if (s && s.trim() !== '' && s !== '---') {
            sIndex = i;
            break;
          }
        }

        if (pIndex !== -1 && sIndex !== -1) {
          const pRecord = dlr[pIndex];
          const sRecord = dlr[sIndex];
          
          if (pRecord.surveyNo && sRecord.surveyNo && pRecord.surveyNo.trim() === sRecord.surveyNo.trim()) {
            const base = pRecord.surveyNo.trim();
            const pSub = parseInt(pRecord.subdivNo || '');
            const sSub = parseInt(sRecord.subdivNo || '');
            if (!isNaN(pSub) && !isNaN(sSub) && sSub > pSub) {
              const interpolatedSub = pSub + (idx - pIndex);
              if (interpolatedSub < sSub) {
                identifiedSurvey = `${base}/${interpolatedSub}`;
                source = `Interpolated from sequence of same Base Survey ${base} (between rows ${pIndex + 1} and ${sIndex + 1})`;
              }
            }
          } else if (pRecord.surveyNo && sRecord.surveyNo) {
            const pBase = parseInt(pRecord.surveyNo);
            const sBase = parseInt(sRecord.surveyNo);
            if (!isNaN(pBase) && !isNaN(sBase) && sBase > pBase) {
              const interpolatedBase = pBase + (idx - pIndex);
              if (interpolatedBase < sBase) {
                identifiedSurvey = `${interpolatedBase}`;
                source = `Interpolated from sequence of Base Surveys (between rows ${pIndex + 1} and ${sIndex + 1})`;
              }
            }
          }
        }
      }

      let splitBase = '---';
      let splitSub = '---';
      if (identifiedSurvey !== 'Unidentified' && identifiedSurvey !== '---') {
        const first = identifiedSurvey.split(',')[0].trim();
        if (first.includes('/')) {
          const parts = first.split('/');
          splitBase = parts[0].trim();
          splitSub = parts[1]?.trim() || '---';
        } else if (first.includes('-')) {
          const parts = first.split('-');
          splitBase = parts[0].trim();
          splitSub = parts[1]?.trim() || '---';
        } else {
          splitBase = first;
          splitSub = '---';
        }
      }

      missingDlrSurveysList.push({
        'DLR Sl.No': idx + 1,
        'LPM No': lpmNo,
        'Khata No': r.khataNo || '---',
        'Pattadar Name': r.pattadarName || '---',
        'Extent (Ac)': r.extent,
        'Current Survey in DLR': 'MISSING / BLANK',
        'Identified Survey No': identifiedSurvey,
        'Split Base Survey No': splitBase,
        'Split Subdivision No': splitSub,
        'Identification Source': source
      });
    }
  });

  const sortedMissingSurveys = [...missingDlrSurveysList].sort((a, b) => parseNumSafe(a['DLR Sl.No']) - parseNumSafe(b['DLR Sl.No']));

  addSheet(
    'S21_MISSING_SURVEY_DLR',
    '21. Missing Survey Numbers in DLR (Pivot 12a)',
    'Lists all records in the DLR report where the Survey Number (Column D) is missing, along with their identified survey numbers from Adangal, other rows, or sequence interpolation, split into helper columns for text-to-columns.',
    ['DLR Sl.No', 'LPM No', 'Khata No', 'Pattadar Name', 'Extent (Ac)', 'Current Survey in DLR', 'Identified Survey No', 'Split Base Survey No', 'Split Subdivision No', 'Identification Source'],
    sortedMissingSurveys.length > 0 ? sortedMissingSurveys : [{ 'DLR Sl.No': 'NONE', 'LPM No': '---', 'Khata No': '---', 'Pattadar Name': '---', 'Extent (Ac)': 0, 'Current Survey in DLR': 'Clean', 'Identified Survey No': '---', 'Split Base Survey No': '---', 'Split Subdivision No': '---', 'Identification Source': '---' }]
  );

  // 22. Joint Cultivators (Pivot 24) (Sorted numerically by LPM No)
  const jointCultivatorsList = dlr.filter(r => r.jointCultivator?.toLowerCase() === 'yes' || r.jointCultivator === 'Yes');
  const jointGroupsDict: Record<string, LandRecord[]> = {};
  jointCultivatorsList.forEach(r => {
    const key = `${r.surveyNo}|${r.khataNo}`;
    if (!jointGroupsDict[key]) jointGroupsDict[key] = [];
    jointGroupsDict[key].push(r);
  });
  const jointList = Object.entries(jointGroupsDict).map(([key, list]) => {
    const [surveyNo, khataNo] = key.split('|');
    const lpmNo = list[0]?.lpmNo || '---';

    const uniqueLandUses = Array.from(new Set(list.map(r => r.landUse || 'Agriculture')));
    const landUseStr = uniqueLandUses.join('; ');

    const lpmRecords = lpmNo && lpmNo !== '---' ? (dlrByLpmMap.get(lpmNo) || list) : list;
    const lpmKhatas = Array.from(new Set(lpmRecords.map(r => r.khataNo).filter(k => k && k.trim() !== '' && k !== '---')));
    const hasMultipleLpmKhatas = lpmKhatas.length > 1;
    const lpmLandUses = Array.from(new Set(lpmRecords.map(r => r.landUse || 'Agriculture')));
    const isNonAgri = lpmLandUses.some(lu => {
      const l = lu.trim().toLowerCase();
      return l !== 'agriculture' && !l.includes('agri') && l !== '';
    });
    
    const removedStatus = (isNonAgri && hasMultipleLpmKhatas)
      ? `Yes (Non-Agri with multiple Khatas: ${lpmKhatas.join(', ')})`
      : 'No';

    const groupLpms = new Map<string, number>();
    let noLpmExt = 0;
    list.forEach(curr => {
      const lpm = (curr.lpmNo || '').trim();
      const val = curr.lpmNoExtent !== undefined ? curr.lpmNoExtent : curr.extent;
      if (lpm && lpm !== '---') {
        if (!groupLpms.has(lpm)) {
          groupLpms.set(lpm, val);
        }
      } else {
        noLpmExt += val;
      }
    });
    let combinedExtent = noLpmExt;
    groupLpms.forEach(ext => { combinedExtent += ext; });
    combinedExtent = Math.round(combinedExtent * 1000) / 1000;

    return {
      'LPM No': lpmNo,
      'Survey No': surveyNo,
      'Khata No': khataNo,
      'Nature of Land Use': landUseStr,
      'Removed as Joint Cultivators List': removedStatus,
      'Joint Cultivators': list.map(r => r.pattadarName).join(', '),
      'Relation Names': list.map(r => r.relationName).join(', '),
      'Owners Count': list.length,
      'Combined Extent (Ac)': combinedExtent
    };
  }).sort((a, b) => parseNumSafe(a['LPM No']) - parseNumSafe(b['LPM No']));

  addSheet(
    'S22_JOINT_CULTIVATORS',
    '22. Joint Cultivators (Pivot 24)',
    'Identifies land parcels held under joint tenancy or mutual cultivation crops, checking for non-agriculture exclusions with multiple khatas.',
    ['LPM No', 'Survey No', 'Khata No', 'Nature of Land Use', 'Removed as Joint Cultivators List', 'Joint Cultivators', 'Relation Names', 'Owners Count', 'Combined Extent (Ac)'],
    jointList.length > 0 ? jointList : [{ 'LPM No': 'NONE', 'Survey No': '---', 'Khata No': '---', 'Nature of Land Use': '---', 'Removed as Joint Cultivators List': '---', 'Joint Cultivators': '---', 'Relation Names': '---', 'Owners Count': 0, 'Combined Extent (Ac)': 0 }]
  );

  // 23(a). Form – 23 (a) Area comparison Statement
  const form23AData = generateForm23AData(records);
  addSheet(
    'S23A_FORM_23A',
    '23(a)',
    'Form – 23 (a) Area comparison Statement comparing Extent as per PoLR (Survey/SD No) against Extent as per Resurvey and percentage of variation.',
    ['Sl.No.', 'LP No.', 'PoLR Survey/SD No.', 'Extent as per PoLR', 'Extent as per Resurvey', '% of variation', 'Remarks'],
    form23AData.length > 0 ? form23AData : [{ 'Sl.No.': 1, 'LP No.': '---', 'PoLR Survey/SD No.': '---', 'Extent as per PoLR': 0, 'Extent as per Resurvey': 0, '% of variation': '0%', 'Remarks': 'No records' }],
    {
      title: 'Form – 23 (a)',
      subtitle: 'Area comparison Statement',
      columnNumbers: [1, 2, 3, 4, 5, 6, 7],
      excelSheetName: '23(a)',
      displayBadge: '23a'
    }
  );

  // 23(b). Form – 23 (b) Correlation Statement-I
  const form23BData = generateForm23BData(records);
  addSheet(
    'S23B_FORM_23B',
    '23(b)',
    'Form – 23 (b) Correlation Statement-I correlating LP.No. with Extent (Ac.cts), Survey/Sub division No., and Chalta No.',
    ['Sl.No.', 'Chalta No.', 'LP.No.', 'Extent (Ac.cts)', 'Survey/Sub division No.', 'Remarks'],
    form23BData.length > 0 ? form23BData : [{ 'Sl.No.': 1, 'Chalta No.': '', 'LP.No.': '---', 'Extent (Ac.cts)': 0, 'Survey/Sub division No.': '---', 'Remarks': 'No records' }],
    {
      title: 'Form – 23 (b)',
      subtitle: 'Correlation Statement-I',
      columnNumbers: [1, 2, 3, 4, 5, 6],
      excelSheetName: '23(b)',
      displayBadge: '23b'
    }
  );

  // Helper to filter violations by ID and sort number-wise by LPM No
  const getViolationsByRule = (ruleId: string) => {
    return (violationsByRuleMap.get(ruleId) || [])
      .sort((a, b) => parseNumSafe(a.lpmNo) - parseNumSafe(b.lpmNo))
      .map(v => ({
        'LPM No': v.lpmNo || '---',
        'Survey No': v.surveyNo || '---',
        'Khata No': v.khataNo || '---',
        'Pattadar Name': v.pattadarName || '---',
        'Land Nature (Broad Category)': v.landNatureBroad || '---',
        'Land Nature (Sub Category)': v.landNatureSub || '---',
        'Offending Value': v.valueFound,
        'Severity': v.severity.toUpperCase(),
        'Correction Remedy': v.description
      }));
  };

  // 23. Rule 14 Govt Land Aadhaar
  addSheet(
    'S23_RULE_14',
    '23. Rule 14 Govt Land with Aadhaar',
    'Sub-report listing government owned parcels inappropriately tied to a private citizen Aadhaar card.',
    ['LPM No', 'Survey No', 'Khata No', 'Pattadar Name', 'Land Nature (Broad Category)', 'Land Nature (Sub Category)', 'Offending Value', 'Severity', 'Correction Remedy'],
    getViolationsByRule('RULE_14')
  );

  // 24. Rule 15 Govt Land Mobile
  addSheet(
    'S24_RULE_15',
    '24. Rule 15 Govt Land missing Contact',
    'Sub-report identifying government land records that are missing phone or contact address fields.',
    ['LPM No', 'Survey No', 'Khata No', 'Pattadar Name', 'Land Nature (Broad Category)', 'Land Nature (Sub Category)', 'Offending Value', 'Severity', 'Correction Remedy'],
    getViolationsByRule('RULE_15')
  );

  // 25. Rule 16 Patta Land Aadhaar
  addSheet(
    'S25_RULE_16',
    '25. Rule 16 Patta Land missing Aadhaar',
    'Sub-report listing private Patta titles currently violating mandatory Aadhaar linkage requirements.',
    ['LPM No', 'Survey No', 'Khata No', 'Pattadar Name', 'Land Nature (Broad Category)', 'Land Nature (Sub Category)', 'Offending Value', 'Severity', 'Correction Remedy'],
    getViolationsByRule('RULE_16')
  );

  // 26. Rule 17a Multiple Aadhaar
  addSheet(
    'S26_RULE_17A',
    '26. Rule 17a Multiple Aadhaar',
    'Sub-report tracking single Pattadar names registered with multiple non-unique Aadhaar cards.',
    ['LPM No', 'Survey No', 'Khata No', 'Pattadar Name', 'Land Nature (Broad Category)', 'Land Nature (Sub Category)', 'Offending Value', 'Severity', 'Correction Remedy'],
    getViolationsByRule('RULE_17A')
  );

  // 27. Rule 17b Duplicate Aadhaar
  addSheet(
    'S27_RULE_17B',
    '27. Rule 17b Duplicate Aadhaar',
    'Sub-report tracking unique Aadhaar numbers registered under more than one distinct owner name.',
    ['LPM No', 'Survey No', 'Khata No', 'Pattadar Name', 'Land Nature (Broad Category)', 'Land Nature (Sub Category)', 'Offending Value', 'Severity', 'Correction Remedy'],
    getViolationsByRule('RULE_17B')
  );

  // 28. Rule 18 Empty Mobile No
  addSheet(
    'S28_RULE_18',
    '28. Rule 18 Empty Mobile No',
    'Sub-report identifying any land owners missing contact numbers, which blocks SMS dispatch.',
    ['LPM No', 'Survey No', 'Khata No', 'Pattadar Name', 'Land Nature (Broad Category)', 'Land Nature (Sub Category)', 'Offending Value', 'Severity', 'Correction Remedy'],
    getViolationsByRule('RULE_18')
  );

  // 29. Rule 19a Multiple Khatas
  addSheet(
    'S29_RULE_19A',
    '29. Rule 19a Multiple Khatas',
    'Sub-report tracking land owners holding more than one distinct Khata inside the village.',
    ['LPM No', 'Survey No', 'Khata No', 'Pattadar Name', 'Land Nature (Broad Category)', 'Land Nature (Sub Category)', 'Offending Value', 'Severity', 'Correction Remedy'],
    getViolationsByRule('RULE_19A')
  );

  // 30. Rule 19b Missing Khata No
  addSheet(
    'S30_RULE_19B',
    '30. Rule 19b Missing Khata No',
    'Sub-report flagging parcels registered under missing, zero, or unassigned Khata numbers.',
    ['LPM No', 'Survey No', 'Khata No', 'Pattadar Name', 'Land Nature (Broad Category)', 'Land Nature (Sub Category)', 'Offending Value', 'Severity', 'Correction Remedy'],
    getViolationsByRule('RULE_19B')
  );

  // 31. Rule 20 Name Junk Characters
  addSheet(
    'S31_RULE_20',
    '31. Rule 20 Name Junk Characters',
    'Sub-report flagging typographical corruption or illegal punctuation in names (@, #, *, etc.).',
    ['LPM No', 'Survey No', 'Khata No', 'Pattadar Name', 'Land Nature (Broad Category)', 'Land Nature (Sub Category)', 'Offending Value', 'Severity', 'Correction Remedy'],
    getViolationsByRule('RULE_20')
  );

  // 32. Sheet 26 AdangalClassify vs LPMClassify (Sorted by LPM No)
  const adLpmClassList = sortedReconciled.map(r => ({
    'Survey No': r.surveyNo,
    'Khata No': r.khataNo,
    'LPM No': r.lpmNo,
    'Adangal Classification': r.adangalClassify || '---',
    'DLR Classification': r.dlrClassify || '---',
    'Status': r.adangalClassify === r.dlrClassify ? 'MATCH' : 'MISMATCH',
    'Remarks': `Adangal='${r.adangalClassify}' vs DLR='${r.dlrClassify}'`
  }));
  addSheet(
    'S32_CLASSIFY_COMPARISON',
    '32. Adangal vs LPM Classify (Sheet 26)',
    'Direct wet/dry land classification cross-match mapping audit (Pivot 26 in VBA).',
    ['Survey No', 'Khata No', 'LPM No', 'Adangal Classification', 'DLR Classification', 'Status', 'Remarks'],
    adLpmClassList
  );

  // 33. Sheet 27 Dry Land
  makeFilteredSheet(
    'S33_DRY_LAND',
    '33. Dry Land (Sheet 27)',
    'All rain-dependent, dry cultivation parcels across DLR.',
    r => (r.landClassificationBroad || '').toLowerCase().includes('dry') || (r.landClassificationSub || '').toLowerCase().includes('dry')
  );

  // 34. Sheet 28 Irrigated Dry
  makeFilteredSheet(
    'S34_IRRIGATED_DRY',
    '34. Irrigated Dry Land (Sheet 28)',
    'All modern irrigated dry land records under DLR.',
    r => (r.landClassificationBroad || '').toLowerCase().includes('irrigated') || (r.landClassificationSub || '').toLowerCase().includes('irrigated')
  );

  // 35. Sheet 29 Poramboke
  makeFilteredSheet(
    'S35_PORAMBOKE',
    '35. Poramboke Land (Sheet 29)',
    'All public common and waste Poramboke parcels tracked under DLR.',
    r => (r.landClassificationBroad || '').toLowerCase().includes('poram') || 
         (r.landClassificationBroad || '').toLowerCase().includes('poramboke') || 
         (r.landClassificationSub || '').toLowerCase().includes('poram') || 
         (r.landClassificationSub || '').toLowerCase().includes('poramboke')
  );

  // 36. Sheet 30 Wet Land
  makeFilteredSheet(
    'S36_WET_LAND',
    '36. Wet Land (Sheet 30)',
    'All naturally wet/canal-irrigated farmland titles under DLR.',
    r => (r.landClassificationBroad || '').toLowerCase().includes('wet') || (r.landClassificationSub || '').toLowerCase().includes('wet')
  );

  // 37. Sheet 31 AdangalNature vs LPMNature (Sorted by LPM No)
  const adLpmNatureList = sortedReconciled.map(r => {
    const subCat = r.dlrLandNatureSub || r.dlrCategory || '---';
    return {
      'Survey No': r.surveyNo,
      'Khata No': r.khataNo,
      'LPM No': r.lpmNo,
      'Adangal Category': r.adangalCategory || '---',
      'Land Nature (Broad Category)': r.dlrLandNatureBroad || r.dlrCategory || '---',
      'Land Nature (Sub Category)': subCat,
      'Fuzzy Comparison': getNormalizedCategoryVBA2(r.adangalCategory) === getNormalizedCategoryVBA2(subCat) ? 'MATCH' : 'MISMATCH',
      'Remarks': `Adangal='${r.adangalCategory}' vs DLR Sub='${subCat}'`
    };
  });
  addSheet(
    'S37_NATURE_COMPARISON',
    '37. Adangal vs LPM Nature (Sheet 31)',
    'Direct land nature categories cross-match mapping audit (Pivot 31 in VBA).',
    ['Survey No', 'Khata No', 'LPM No', 'Adangal Category', 'Land Nature (Broad Category)', 'Land Nature (Sub Category)', 'Fuzzy Comparison', 'Remarks'],
    adLpmNatureList
  );

  // Helper to map record objects to exact column headers matching the simplified category structure
  const mapToDlrColumns = (list: LandRecord[]) => {
    const isDeletedOrRejected = (r: LandRecord) => {
      const statusStr = (r.status || '').toLowerCase();
      const remarksStr = (r.remarks || '').toLowerCase();
      const combined = `${statusStr} ${remarksStr} ${r.anubhavaNature || ''}`.toLowerCase();
      return (
        combined.includes('deleted') ||
        combined.includes('rejected') ||
        combined.includes('delete') ||
        combined.includes('reject') ||
        combined.includes('రద్దు') ||
        combined.includes('తీసివేత')
      );
    };

    const activeRecords = list.filter(r => !isDeletedOrRejected(r));
    const deletedRejectedRecords = list.filter(r => isDeletedOrRejected(r));

    let lastValidSurvey = '';
    const mappedActive = activeRecords.map((r, index) => {
      const khataText = r.khataNo;
      let displaySurvey = r.surveyNo;
      if (isInvalidOrSystemSurveyNo(displaySurvey)) {
        displaySurvey = lastValidSurvey || '---';
      } else {
        lastValidSurvey = displaySurvey;
      }
      return {
        'Sl.No': index + 1,
        'LPM No': r.lpmNo || '---',
        'LPM Extent': r.lpmNoExtent !== undefined ? r.lpmNoExtent : r.extent,
        'Sy.No/ S.D No as per Adangal': displaySurvey || '---',
        'Notional Sub Div.No.': r.subdivNo || '---',
        'Total Extent(Act. Cts)': r.extent,
        'Land Nature': r.landNature || '---',
        'Land Classification': r.landClassification || '---',
        'Land Nature (Broad Category)': r.landNatureBroad || '---',
        'Land Nature (Sub-Category)': r.landNatureSub || '---',
        'Land Classification (Broad Category)': r.landClassificationBroad || '---',
        'Land Classification (Sub-Category)': r.landClassificationSub || '---',
        'Nature of Land Use': r.landUse || 'Agriculture',
        'Source Of Irrigation': 'Well / Canal / Rainfed',
        'Anubhava Nature (అనుభవ స్వభావం)': r.anubhavaNature || '---',
        'Khata No': khataText,
        'Name Of Pattadar': r.pattadarName || '---',
        'Pattadar Relation Name': r.relationName || '---',
        'Pattadar Extent': r.pattadarExtent !== undefined ? r.pattadarExtent : r.extent,
        'Name Of The Enjoyer': r.pattadarName || '---',
        'Enjoyer Relation Name': r.relationName || '---',
        'Enjoyer Extent': r.pattadarExtent !== undefined ? r.pattadarExtent : r.extent,
        'Aadhaar No./Unique Id Number': r.aadhaar || '---',
        'Postal Address/ Mobile No./Email Id Information': r.mobile || '---',
        'Rights Acquired As Per ROR': r.titleConfirmation || 'YES',
        'Joint Cultivator': r.jointCultivator || 'No',
        'Status': r.status || 'Updated by MRO',
        'Remarks': r.remarks || 'No Remarks',
        '_isDeletedOrRejected': false
      };
    });

    const mappedDeletedRejected = deletedRejectedRecords.map((r) => {
      const khataText = r.khataNo;
      let displaySurvey = r.surveyNo;
      if (isInvalidOrSystemSurveyNo(displaySurvey)) {
        displaySurvey = '---';
      }

      let remarksColAB = r.remarks || '';
      let statusColAA = r.status || '';

      if (!remarksColAB || remarksColAB === 'No Remarks') {
        const fullStr = `${statusColAA} ${remarksColAB}`.toLowerCase();
        if (fullStr.includes('reject')) {
          remarksColAB = 'Rejected';
        } else {
          remarksColAB = 'Deleted';
        }
      }

      if (!statusColAA) {
        statusColAA = remarksColAB.toLowerCase().includes('reject') ? 'Rejected' : 'Deleted';
      }

      return {
        'Sl.No': '---', // Skip sequential row data for deleted/rejected
        'LPM No': r.lpmNo || '---',
        'LPM Extent': r.lpmNoExtent !== undefined ? r.lpmNoExtent : r.extent,
        'Sy.No/ S.D No as per Adangal': displaySurvey || '---',
        'Notional Sub Div.No.': r.subdivNo || '---',
        'Total Extent(Act. Cts)': r.extent,
        'Land Nature': r.landNature || '---',
        'Land Classification': r.landClassification || '---',
        'Land Nature (Broad Category)': r.landNatureBroad || '---',
        'Land Nature (Sub-Category)': r.landNatureSub || '---',
        'Land Classification (Broad Category)': r.landClassificationBroad || '---',
        'Land Classification (Sub-Category)': r.landClassificationSub || '---',
        'Nature of Land Use': r.landUse || 'Agriculture',
        'Source Of Irrigation': 'Well / Canal / Rainfed',
        'Anubhava Nature (అనుభవ స్వభావం)': r.anubhavaNature || '---',
        'Khata No': khataText,
        'Name Of Pattadar': r.pattadarName || '---',
        'Pattadar Relation Name': r.relationName || '---',
        'Pattadar Extent': r.pattadarExtent !== undefined ? r.pattadarExtent : r.extent,
        'Name Of The Enjoyer': r.pattadarName || '---',
        'Enjoyer Relation Name': r.relationName || '---',
        'Enjoyer Extent': r.pattadarExtent !== undefined ? r.pattadarExtent : r.extent,
        'Aadhaar No./Unique Id Number': r.aadhaar || '---',
        'Postal Address/ Mobile No./Email Id Information': r.mobile || '---',
        'Rights Acquired As Per ROR': r.titleConfirmation || 'YES',
        'Joint Cultivator': r.jointCultivator || 'No',
        'Status': statusColAA,
        'Remarks': remarksColAB, // Column AB
        '_isDeletedOrRejected': true
      };
    });

    return [...mappedActive, ...mappedDeletedRejected];
  };

  const mapToPahaniResultColumns = (list: LandRecord[]) => {
    let lastValidSurvey = '';
    return list.map((r, index) => {
      const khataText = r.khataNo;
      let displaySurvey = r.surveyNo;
      if (isInvalidOrSystemSurveyNo(displaySurvey)) {
        displaySurvey = lastValidSurvey || '---';
      } else {
        lastValidSurvey = displaySurvey;
      }

      return {
        'Sl.No': index + 1,
        'LPM No': '',
        'LPM Extent': '',
        'Sy.No/ S.D No as per Adangal': displaySurvey || '---',
        'Notional Sub Div.No.': r.subdivNo || '---',
        'Total Extent(Act. Cts)': r.extent,
        'Land Nature': r.landNature || '---',
        'Land Classification': r.landClassification || '---',
        'Nature of Land Use': r.landUse || 'Agriculture',
        'Source Of Irrigation': 'Well / Canal / Rainfed',
        'Anubhava Nature (అనుభవ స్వభావం)': r.anubhavaNature || (r.landNature.includes('Inam') ? 'Village Service Inam made FreeHold in 2023' : '---'),
        'Khata No': khataText,
        'Name Of Pattadar': r.pattadarName || '---',
        'Pattadar Relation Name': r.relationName || '---',
        'Pattadar Extent': r.pattadarExtent !== undefined ? r.pattadarExtent : r.extent,
        'Name Of The Enjoyer': r.pattadarName || '---',
        'Enjoyer Relation Name': r.relationName || '---',
        'Enjoyer Extent': r.pattadarExtent !== undefined ? r.pattadarExtent : r.extent,
        'Aadhaar No./Unique Id Number': r.aadhaar || '---',
        'Postal Address/ Mobile No./Email Id Information': r.mobile || '---',
        'Rights Acquired As Per ROR': r.titleConfirmation || 'YES',
        'Joint Cultivator': '',
        'Status': '',
        'Remarks': ''
      };
    });
  };

  addSheet(
    'S38_DLR_REPORT',
    '38. DLR_Report',
    'District Land Records raw database with standardized column schema, including transformed Khata values.',
    [
      'Sl.No', 'LPM No', 'LPM Extent', 'Sy.No/ S.D No as per Adangal', 'Notional Sub Div.No.',
      'Total Extent(Act. Cts)', 'Land Nature', 'Land Classification',
      'Land Nature (Broad Category)', 'Land Nature (Sub-Category)',
      'Land Classification (Broad Category)', 'Land Classification (Sub-Category)',
      'Nature of Land Use', 'Source Of Irrigation', 'Anubhava Nature (అనుభవ స్వభావం)', 'Khata No', 'Name Of Pattadar', 'Pattadar Relation Name',
      'Pattadar Extent', 'Name Of The Enjoyer', 'Enjoyer Relation Name', 'Enjoyer Extent',
      'Aadhaar No./Unique Id Number', 'Postal Address/ Mobile No./Email Id Information',
      'Rights Acquired As Per ROR', 'Joint Cultivator', 'Status', 'Remarks'
    ],
    mapToDlrColumns(dlr)
  );

  addSheet(
    'S39_PAHANI_RESULT',
    '39. Pahani_Result',
    'Pahani/Adangal Land Records raw database with standardized column schema, including transformed Khata values.',
    [
      'Sl.No', 'LPM No', 'LPM Extent', 'Sy.No/ S.D No as per Adangal', 'Notional Sub Div.No.',
      'Total Extent(Act. Cts)', 'Land Nature', 'Land Classification',
      'Nature of Land Use', 'Source Of Irrigation', 'Anubhava Nature (అనుభవ స్వభావం)', 'Khata No', 'Name Of Pattadar', 'Pattadar Relation Name',
      'Pattadar Extent', 'Name Of The Enjoyer', 'Enjoyer Relation Name', 'Enjoyer Extent',
      'Aadhaar No./Unique Id Number', 'Postal Address/ Mobile No./Email Id Information',
      'Rights Acquired As Per ROR', 'Joint Cultivator', 'Status', 'Remarks'
    ],
    mapToPahaniResultColumns(adangal)
  );

  // 40. Extent Mismatches with DLR (SHP extent vs DLR extent)
  const extentMismatchHeaders = ['LPM No', 'Survey No', 'SHP Extent (Ac)', 'DLR Extent (Ac)', 'Difference (Ac)', 'Difference %', 'Status'];
  const buildExtentMismatchRows = (): any[] => {
    if (!shpRecords || shpRecords.length === 0) {
      return [{
        'LPM No': '---', 'Survey No': '---', 'SHP Extent (Ac)': '---', 'DLR Extent (Ac)': '---',
        'Difference (Ac)': '---', 'Difference %': '---', 'Status': 'NO SHP LAYER LOADED - upload the SHP/DBF files in the "SHP vs DLR" tab, then re-export'
      }];
    }
    try {
      const { items } = compareShpWithDlr(shpRecords, dlr, { skipTopology: true });
      const statusLabel: Record<string, string> = {
        AREA_MISMATCH: 'EXTENT MISMATCH',
        MISSING_IN_DLR: 'MISSING IN DLR',
        MISSING_IN_SHP: 'MISSING IN SHP',
        DUPLICATE_IN_SHP: 'DUPLICATE LPM IN SHP',
        MULTI_ENTRY_DLR: 'MULTIPLE DLR ENTRIES'
      };
      return items
        .filter(it => it.status !== 'MATCH')
        .sort((a, b) => parseNumSafe(a.lpmNo) - parseNumSafe(b.lpmNo))
        .map(it => ({
          'LPM No': it.lpmNo,
          'Survey No': (it.dlrSurveyNo && it.dlrSurveyNo !== '---') ? it.dlrSurveyNo : (it.shpSurveyNo || '---'),
          'SHP Extent (Ac)': Math.round(it.shpArea * 1000) / 1000,
          'DLR Extent (Ac)': Math.round(it.dlrExtent * 1000) / 1000,
          'Difference (Ac)': Math.round(it.variance * 1000) / 1000,
          'Difference %': `${it.variancePercent.toFixed(2)}%`,
          'Status': statusLabel[it.status] || it.status
        }));
    } catch (err) {
      console.error('Extent Mismatches with DLR sheet failed:', err);
      return [{ 'LPM No': '---', 'Survey No': '---', 'SHP Extent (Ac)': '---', 'DLR Extent (Ac)': '---', 'Difference (Ac)': '---', 'Difference %': '---', 'Status': 'ERROR: could not compare SHP with DLR' }];
    }
  };
  addSheet(
    'S40_EXTENT_MISMATCH_SHP_DLR',
    '40. Extent Mismatches with DLR',
    'Compares the SHP (GIS) extent of each LPM with its DLR extent and lists every LPM where they differ, are missing on one side or are duplicated.',
    extentMismatchHeaders,
    buildExtentMismatchRows(),
    { excelSheetName: 'Extent Mismatches with DLR' }
  );

  // 41. 22A Check - all Govt land (DLR + Pahani/Adangal) with Section 22-A prohibited status
  const check22AHeaders = [
    'Source (DLR / Adangal)', 'LPM No', 'LPM Extent (Ac)', 'Survey No & Subdivision No', 'Khata No', 'Pattadar Name',
    'Land Nature - Pahani (భూమి స్వభావం)', 'Land Nature (Broad Category)', 'Land Nature (Sub Category)',
    'Land Classification (Broad Category)', 'Land Classification (Sub Category)', 'Extent (Ac)',
    '22-A Prohibited Status', 'Land Classification (భూమి వివరణ)'
  ];
  const lpmExtentLookup = (r: LandRecord): number | string => {
    if (r.lpmNoExtent !== undefined && r.lpmNoExtent !== null && Number(r.lpmNoExtent) > 0) return r.lpmNoExtent;
    const list = r.lpmNo ? dlrByLpmMap.get(r.lpmNo) : undefined;
    if (list && list.length > 0) return Math.round(list.reduce((s, x) => s + (x.extent || 0), 0) * 1000) / 1000;
    return '---';
  };
  const to22ARow = (r: LandRecord) => {
    const sub = (r.subdivNo || r.subdivisionNo || '').trim();
    const sy = (r.surveyNo || '').trim();
    return {
      'Source (DLR / Adangal)': r.isDlr ? 'DLR' : 'Adangal',
      'LPM No': r.lpmNo || '---',
      'LPM Extent (Ac)': lpmExtentLookup(r),
      'Survey No & Subdivision No': sy ? (sub && sub !== '---' ? `${sy}/${sub}` : sy) : '---',
      'Khata No': r.khataNo || '---',
      'Pattadar Name': r.pattadarName || '---',
      'Land Nature - Pahani (భూమి స్వభావం)': r.landNature || '---',
      'Land Nature (Broad Category)': r.landNatureBroad || '---',
      'Land Nature (Sub Category)': r.landNatureSub || '---',
      'Land Classification (Broad Category)': r.landClassificationBroad || '---',
      'Land Classification (Sub Category)': r.landClassificationSub || '---',
      'Extent (Ac)': r.extent,
      '22-A Prohibited Status': get22AStatus(r),
      'Land Classification (భూమి వివరణ)': r.landClassification || '---'
    };
  };
  const byLpm = (a: LandRecord, b: LandRecord) => parseNumSafe(a.lpmNo) - parseNumSafe(b.lpmNo);
  const rows22A = [
    ...dlr.filter(isGovtLandRecord).sort(byLpm).map(to22ARow),
    ...adangal.filter(isGovtLandRecord).sort(byLpm).map(to22ARow)
  ];
  addSheet(
    'S41_22A_CHECK',
    '41. 22A Check',
    'All Govt land (Govt / Assigned / D-Patta / Allotted / Poramboke) from the DLR report and the Pahani (Adangal) sheet, with the Section 22-A prohibited status. Only Deleted / Mutation Rejected / Rectification Rejected records are excluded; no other row is skipped.',
    check22AHeaders,
    rows22A,
    { excelSheetName: '22A Check' }
  );

  return sheets;
}

export interface KhataComparisonRow {
  weblandSurveyNo: string;
  weblandSubdiv: string;
  weblandExtent: number | string;
  weblandClassification: string;
  correlatedLN: string;
  dlrLpm: string;
  dlrSurveyNo: string;
  dlrExtent: number | string;
  dlrLandNatureBroad: string;
  dlrLandNatureSub: string;
  dlrClassification: string;
  dlrJointCult: string;
  dlrLandUse?: string;
  isDuplicateLpm?: boolean;
}

export interface KhataComparisonBlock {
  sNo: number;
  khataNo: string;
  pattadarWebland: string;
  pattadarDlr: string;
  weblandRecords: LandRecord[];
  dlrRecords: LandRecord[];
  weblandTotal: number;
  dlrTotal: number;
  variance: number;
  percentageVariation: number;
  remarks: string;
  rows: KhataComparisonRow[];
  isNameMatched: boolean;
  isNewlyAddedInDlr: boolean;
  isWeblandNotUsedInDlr: boolean;
  nameStatus: 'MATCHED' | 'MISMATCHED' | 'NEW_IN_DLR' | 'WEBLAND_ONLY';
}

/**
 * Normalizes Telugu & English Pattadar names to ignore honorifics, bracketed parent/spouse aliases, and punctuation
 */
export function normalizePattadarName(name: string): string {
  if (!name) return '';
  return String(name)
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\b(శ్రీమతి|శ్రీ|లేట్|లేటు|కుమారి|smt|sri|mr|mrs|late|ms|dr|d\/o|s\/o|w\/o)\b/gi, ' ')
    .replace(/శ్రీమతి/g, '')
    .replace(/శ్రీ/g, '')
    .replace(/లేట్/g, '')
    .replace(/లేటు/g, '')
    .replace(/[.,/#!$%^&*;:{}=\-_`~()'"?]/g, ' ')
    .replace(/\s+/g, '')
    .trim();
}

/**
 * Returns Webland record extent strictly considering అనుభవ విస్తీర్ణం (Enjoyer Extent / Pattadar Extent),
 * NOT పూర్తి విస్తీర్ణం (Total Survey Extent)
 */
export function getWeblandRecordExtent(r: LandRecord): number {
  if (r.pattadarExtent !== undefined && !isNaN(r.pattadarExtent) && r.pattadarExtent > 0) {
    return r.pattadarExtent;
  }
  const ext = typeof r.extent === 'number' ? r.extent : parseFloat(String(r.extent || 0));
  return !isNaN(ext) ? ext : 0;
}

/**
 * Returns DLR record extent considering registered LPM extent (lpmNoExtent) or extent
 */
export function getDlrRecordExtent(r: LandRecord): number {
  if (r.lpmNoExtent !== undefined && !isNaN(r.lpmNoExtent) && r.lpmNoExtent > 0) {
    return r.lpmNoExtent;
  }
  const ext = typeof r.extent === 'number' ? r.extent : parseFloat(String(r.extent || 0));
  return !isNaN(ext) ? ext : 0;
}

/**
 * Extracts and groups all Khata-wise comparison records between Old Adangal / Webland and DLR
 * Note: If same LPM is repeated more than once in a Khata, its extent is calculated only once.
 */
export function getKhataComparisonBlocks(records: LandRecord[]): KhataComparisonBlock[] {
  const adangalRecords = records.filter(r => !r.isDlr && !isDeletedByOfficerRemark(r));
  const dlrRecords = records.filter(r => r.isDlr && !isDeletedByOfficerRemark(r));

  const adangalMap = new Map<string, LandRecord[]>();
  adangalRecords.forEach(r => {
    const k = String(r.khataNo || '').trim();
    if (!k || k === '---') return;
    let list = adangalMap.get(k);
    if (!list) {
      list = [];
      adangalMap.set(k, list);
    }
    list.push(r);
  });

  const dlrMap = new Map<string, LandRecord[]>();
  dlrRecords.forEach(r => {
    const k = String(r.khataNo || '').trim();
    if (!k || k === '---') return;
    let list = dlrMap.get(k);
    if (!list) {
      list = [];
      dlrMap.set(k, list);
    }
    list.push(r);
  });

  const allKhatas = Array.from(new Set([
    ...Array.from(adangalMap.keys()),
    ...Array.from(dlrMap.keys())
  ])).sort((a, b) => {
    const numA = parseFloat(a);
    const numB = parseFloat(b);
    if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
    return a.localeCompare(b, undefined, { numeric: true });
  });

  let sNoCounter = 1;
  const blocks: KhataComparisonBlock[] = [];

  const cleanText = (val?: any): string => {
    if (val === undefined || val === null) return '';
    const s = String(val).trim();
    if (s === '---' || s === '--' || s === '-') return '';
    return s;
  };

  for (const k of allKhatas) {
    const origWList = adangalMap.get(k) || [];
    const origDList = dlrMap.get(k) || [];

    // Helper to identify zero-extent Patta Land or placeholder records (per user request: exclude zero extent Patta Land from Khata blocks)
    const isZeroPattaRecord = (r: LandRecord, isWebland: boolean): boolean => {
      const ext = isWebland ? getWeblandRecordExtent(r) : getDlrRecordExtent(r);
      // If extent is zero or near zero (<= 0.00001), exclude it from Khata comparison table
      if (ext <= 0.00001) return true;
      return false;
    };

    const wList = origWList.filter(r => !isZeroPattaRecord(r, true));
    const dList = origDList.filter(r => !isZeroPattaRecord(r, false));

    if (wList.length === 0 && dList.length === 0) continue;

    // Helper to extract base survey and subdivision components for natural numerical sorting
    const parseSyComponents = (syStr: string, subStr: string = '') => {
      let main = String(syStr || '').replace(/['"]/g, '').trim();
      let sub = String(subStr || '').replace(/['"]/g, '').trim();
      if (main.includes('/')) {
        const parts = main.split('/');
        main = parts[0].trim();
        if (!sub) sub = parts.slice(1).join('/').trim();
      }
      const mainNum = parseFloat(main);
      const subNum = parseFloat(sub);
      return {
        mainNum: !isNaN(mainNum) ? mainNum : 999999,
        mainStr: main.toLowerCase(),
        subNum: !isNaN(subNum) ? subNum : 999999,
        subStr: sub.toLowerCase(),
        rawClean: main.toLowerCase()
      };
    };

    // 1. Sort Webland records naturally by Survey No and Subdivision
    wList.sort((a, b) => {
      const compA = parseSyComponents(cleanText(a.surveyNo), cleanText(a.subdivNo));
      const compB = parseSyComponents(cleanText(b.surveyNo), cleanText(b.subdivNo));
      if (compA.mainNum !== compB.mainNum) return compA.mainNum - compB.mainNum;
      const strComp = compA.mainStr.localeCompare(compB.mainStr, undefined, { numeric: true });
      if (strComp !== 0) return strComp;
      if (compA.subNum !== compB.subNum) return compA.subNum - compB.subNum;
      return compA.subStr.localeCompare(compB.subStr, undefined, { numeric: true });
    });

    // 2. Build Survey Number order map based on the sorted Webland records
    const weblandSurveyOrder = new Map<string, number>();
    wList.forEach((w, idx) => {
      const parsed = parseSyComponents(cleanText(w.surveyNo));
      if (parsed.rawClean && !weblandSurveyOrder.has(parsed.rawClean)) {
        weblandSurveyOrder.set(parsed.rawClean, idx);
      }
    });

    // 3. Sort DLR records so that their Survey Numbers strictly follow the order of Survey Numbers in Webland
    dList.sort((a, b) => {
      const parsedA = parseSyComponents(cleanText(a.surveyNo), cleanText(a.subdivNo));
      const parsedB = parseSyComponents(cleanText(b.surveyNo), cleanText(b.subdivNo));

      const rankA = weblandSurveyOrder.has(parsedA.rawClean) ? weblandSurveyOrder.get(parsedA.rawClean)! : 100000;
      const rankB = weblandSurveyOrder.has(parsedB.rawClean) ? weblandSurveyOrder.get(parsedB.rawClean)! : 100000;

      if (rankA !== rankB) {
        return rankA - rankB;
      }

      // If both Survey Numbers are not in Webland, sort naturally by survey number
      if (rankA >= 100000 && rankB >= 100000) {
        if (parsedA.mainNum !== parsedB.mainNum) return parsedA.mainNum - parsedB.mainNum;
        const strComp = parsedA.mainStr.localeCompare(parsedB.mainStr, undefined, { numeric: true });
        if (strComp !== 0) return strComp;
      }

      // Secondary sort: Subdivision or LPM No
      if (parsedA.subNum !== parsedB.subNum) return parsedA.subNum - parsedB.subNum;
      const lpmA = cleanText(a.lpmNo);
      const lpmB = cleanText(b.lpmNo);
      const numLpmA = parseFloat(lpmA);
      const numLpmB = parseFloat(lpmB);
      if (!isNaN(numLpmA) && !isNaN(numLpmB) && numLpmA !== numLpmB) {
        return numLpmA - numLpmB;
      }
      return lpmA.localeCompare(lpmB, undefined, { numeric: true });
    });

    // Retrieve Pattadar Name safely (checking filtered list first, falling back to orig list so name is never lost)
    const rawPattadarW = wList.find(r => r.pattadarName && cleanText(r.pattadarName))?.pattadarName 
      || origWList.find(r => r.pattadarName && cleanText(r.pattadarName))?.pattadarName 
      || (wList[0]?.pattadarName || origWList[0]?.pattadarName || '');
    const rawPattadarD = dList.find(r => r.pattadarName && cleanText(r.pattadarName))?.pattadarName 
      || origDList.find(r => r.pattadarName && cleanText(r.pattadarName))?.pattadarName 
      || (dList[0]?.pattadarName || origDList[0]?.pattadarName || '');
    const pattadarW = cleanText(rawPattadarW);
    const pattadarD = cleanText(rawPattadarD);

    const wTotal = wList.reduce((acc, r) => acc + getWeblandRecordExtent(r), 0);

    // In Khata block: duplicate LPMs within this Khata are excluded — each LPM extent calculated only once
    const dlrLpmMap = new Map<string, LandRecord[]>();
    let noLpmDTotal = 0;
    dList.forEach(r => {
      const rawLpm = cleanText(r.lpmNo);
      const normLpm = rawLpm !== '' && rawLpm !== '---' && rawLpm !== '--' && rawLpm !== '-' 
        ? rawLpm.toLowerCase().replace(/^0+/, '') || rawLpm.toLowerCase() 
        : null;
      if (normLpm) {
        let list = dlrLpmMap.get(normLpm);
        if (!list) {
          list = [];
          dlrLpmMap.set(normLpm, list);
        }
        list.push(r);
      } else {
        const val = (r.lpmNoExtent !== undefined && !isNaN(r.lpmNoExtent) && r.lpmNoExtent > 0)
          ? r.lpmNoExtent
          : (typeof r.extent === 'number' && !isNaN(r.extent) ? r.extent : parseFloat(String(r.extent || 0)) || 0);
        noLpmDTotal += val;
      }
    });

    let dTotal = noLpmDTotal;
    for (const [, lpmRecords] of dlrLpmMap.entries()) {
      const primaryWithExt = lpmRecords.find(r => r.lpmNoExtent !== undefined && !isNaN(r.lpmNoExtent) && r.lpmNoExtent > 0);
      if (primaryWithExt && primaryWithExt.lpmNoExtent) {
        dTotal += primaryWithExt.lpmNoExtent;
        continue;
      }
      const firstExt = (typeof lpmRecords[0].extent === 'number' && !isNaN(lpmRecords[0].extent))
        ? lpmRecords[0].extent
        : parseFloat(String(lpmRecords[0].extent || 0)) || 0;
      const isIdentical = lpmRecords.every(r => {
        const ext = (typeof r.extent === 'number' && !isNaN(r.extent)) ? r.extent : parseFloat(String(r.extent || 0)) || 0;
        return Math.abs(ext - firstExt) < 0.0001;
      });
      if (isIdentical && firstExt > 0) {
        dTotal += firstExt;
        continue;
      }
      const fractionalSum = Number(lpmRecords.reduce((sum, r) => {
        const ext = (typeof r.extent === 'number' && !isNaN(r.extent)) ? r.extent : parseFloat(String(r.extent || 0)) || 0;
        return sum + ext;
      }, 0).toFixed(4));
      dTotal += fractionalSum;
    }
    dTotal = Number(dTotal.toFixed(4));

    const diff = dTotal - wTotal;
    const pct = wTotal > 0 ? (diff / wTotal) * 100 : (dTotal === 0 ? 0 : 100);

    const maxRows = Math.max(wList.length, dList.length, 1);
    const rows: KhataComparisonRow[] = [];
    const rowSeenLpms = new Set<string>();

    for (let i = 0; i < maxRows; i++) {
      const w = wList[i];
      const d = dList[i];

      const wSurvey = w ? cleanText(w.surveyNo) : '';
      const wSubdiv = w ? cleanText(w.subdivNo) : '';
      const wExtVal = w ? getWeblandRecordExtent(w) : 0;
      const wExtent = w ? (wExtVal > 0 ? Number(wExtVal.toFixed(4)) : (typeof w.extent === 'number' ? Number(w.extent.toFixed(4)) : cleanText(w.extent))) : '';
      const wClass = w ? cleanText(w.landClassification || w.landClassificationBroad) : '';
      const correlatedLN = w 
        ? cleanText(w.landNature || w.landNatureBroad)
        : (d ? cleanText(d.landNature || d.landNatureBroad) : '');

      const dLpm = d ? cleanText(d.lpmNo) : '';
      const dSurvey = d ? cleanText(d.surveyNo) : '';
      const dExtent = d ? (typeof d.extent === 'number' ? Number(d.extent.toFixed(4)) : cleanText(d.extent)) : '';
      const dNature = d ? cleanText(d.landNatureBroad || d.landNature) : '';
      const dNatureSub = d ? cleanText(d.landNatureSub || d.landNature) : '';
      const dClass = d ? cleanText(d.landClassificationBroad || d.landClassification) : '';
      const dJoint = d ? cleanText(d.jointCultivator) : '';

      let isDuplicateLpm = false;
      if (dLpm) {
        const normLpm = dLpm.toLowerCase().replace(/^0+/, '') || dLpm.toLowerCase();
        if (rowSeenLpms.has(normLpm)) {
          isDuplicateLpm = true;
        } else {
          rowSeenLpms.add(normLpm);
        }
      }

      rows.push({
        weblandSurveyNo: wSurvey,
        weblandSubdiv: wSubdiv,
        weblandExtent: wExtent,
        weblandClassification: wClass,
        correlatedLN,
        dlrLpm: dLpm,
        dlrSurveyNo: dSurvey,
        dlrExtent: dExtent,
        dlrLandNatureBroad: dNature,
        dlrLandNatureSub: dNatureSub,
        dlrClassification: dClass,
        dlrJointCult: dJoint,
        dlrLandUse: d ? cleanText(d.landUse) : '',
        isDuplicateLpm
      });
    }

    const hasWebland = wList.length > 0;
    const hasDlr = dList.length > 0;

    let isNewlyAddedInDlr = false;
    let isWeblandNotUsedInDlr = false;
    let isNameMatched = false;
    let nameStatus: 'MATCHED' | 'MISMATCHED' | 'NEW_IN_DLR' | 'WEBLAND_ONLY' = 'MISMATCHED';

    if (hasDlr && !hasWebland) {
      isNewlyAddedInDlr = true;
      nameStatus = 'NEW_IN_DLR';
    } else if (hasWebland && !hasDlr) {
      isWeblandNotUsedInDlr = true;
      nameStatus = 'WEBLAND_ONLY';
    } else {
      const normW = normalizePattadarName(pattadarW);
      const normD = normalizePattadarName(pattadarD);

      if (normW && normD && (normW === normD || normW.includes(normD) || normD.includes(normW))) {
        isNameMatched = true;
        nameStatus = 'MATCHED';
      } else if (!normW && !normD) {
        isNameMatched = true;
        nameStatus = 'MATCHED';
      } else {
        isNameMatched = false;
        nameStatus = 'MISMATCHED';
      }
    }

    const remarks = Math.abs(pct) > 5.0 
      ? 'Beyond Allowance (>5% variation)' 
      : 'Within Allowance (<5% variation)';

    blocks.push({
      sNo: sNoCounter++,
      khataNo: k,
      pattadarWebland: pattadarW,
      pattadarDlr: pattadarD,
      weblandRecords: wList,
      dlrRecords: dList,
      weblandTotal: wTotal,
      dlrTotal: dTotal,
      variance: diff,
      percentageVariation: pct,
      remarks,
      rows,
      isNameMatched,
      isNewlyAddedInDlr,
      isWeblandNotUsedInDlr,
      nameStatus
    });
  }

  return blocks;
}

/**
 * Computes deduplicated DLR extent across blocks where duplicate LPMs are excluded and each LPM extent is counted only once.
 */
export function computeDeduplicatedDlrExtentFromBlocks(blocks: KhataComparisonBlock[]): number {
  const dlrByLpm = new Map<string, LandRecord[]>();
  let noLpmSum = 0;

  for (const block of blocks) {
    for (const r of block.dlrRecords) {
      const rawLpm = (r.lpmNo || '').trim();
      const normLpm = rawLpm !== '' && rawLpm !== '---' && rawLpm !== '--' && rawLpm !== '-' 
        ? rawLpm.toLowerCase().replace(/^0+/, '') || rawLpm.toLowerCase()
        : null;

      if (normLpm) {
        let list = dlrByLpm.get(normLpm);
        if (!list) {
          list = [];
          dlrByLpm.set(normLpm, list);
        }
        list.push(r);
      } else {
        const val = (r.lpmNoExtent !== undefined && !isNaN(r.lpmNoExtent) && r.lpmNoExtent > 0)
          ? r.lpmNoExtent
          : (typeof r.extent === 'number' && !isNaN(r.extent) ? r.extent : parseFloat(String(r.extent || 0)) || 0);
        noLpmSum += val;
      }
    }
  }

  let uniqueLpmSum = 0;
  for (const [, dlrList] of dlrByLpm.entries()) {
    if (!dlrList || dlrList.length === 0) continue;

    // 1. Primary registered LPM extent (Column C of DLR)
    const primaryWithExt = dlrList.find(r => r.lpmNoExtent !== undefined && !isNaN(r.lpmNoExtent) && r.lpmNoExtent > 0);
    if (primaryWithExt && primaryWithExt.lpmNoExtent) {
      uniqueLpmSum += primaryWithExt.lpmNoExtent;
      continue;
    }

    // 2. All duplicate rows have identical extent
    const firstExt = (typeof dlrList[0].extent === 'number' && !isNaN(dlrList[0].extent))
      ? dlrList[0].extent
      : parseFloat(String(dlrList[0].extent || 0)) || 0;
    const isIdentical = dlrList.every(r => {
      const ext = (typeof r.extent === 'number' && !isNaN(r.extent)) ? r.extent : parseFloat(String(r.extent || 0)) || 0;
      return Math.abs(ext - firstExt) < 0.0001;
    });

    if (isIdentical && firstExt > 0) {
      uniqueLpmSum += firstExt;
      continue;
    }

    // 3. Fractional shares composing the LPM: sum them once for this LPM
    const fractionalSum = Number(dlrList.reduce((sum, r) => {
      const ext = (typeof r.extent === 'number' && !isNaN(r.extent)) ? r.extent : parseFloat(String(r.extent || 0)) || 0;
      return sum + ext;
    }, 0).toFixed(4));
    uniqueLpmSum += fractionalSum;
  }

  return Number((uniqueLpmSum + noLpmSum).toFixed(4));
}

/**
 * Computes deduplicated DLR extent across raw records where duplicate LPMs are excluded and each LPM extent is counted only once.
 */
export function computeDeduplicatedDlrExtentFromRecords(records: LandRecord[]): number {
  const dlrRecords = records.filter(r => r.isDlr && !isDeletedByOfficerRemark(r));
  const dlrByLpm = new Map<string, LandRecord[]>();
  let noLpmSum = 0;

  for (const r of dlrRecords) {
    const rawLpm = (r.lpmNo || '').trim();
    const normLpm = rawLpm !== '' && rawLpm !== '---' && rawLpm !== '--' && rawLpm !== '-' 
      ? rawLpm.toLowerCase().replace(/^0+/, '') || rawLpm.toLowerCase()
      : null;

    if (normLpm) {
      let list = dlrByLpm.get(normLpm);
      if (!list) {
        list = [];
        dlrByLpm.set(normLpm, list);
      }
      list.push(r);
    } else {
      const val = (r.lpmNoExtent !== undefined && !isNaN(r.lpmNoExtent) && r.lpmNoExtent > 0)
        ? r.lpmNoExtent
        : (typeof r.extent === 'number' && !isNaN(r.extent) ? r.extent : parseFloat(String(r.extent || 0)) || 0);
      noLpmSum += val;
    }
  }

  let uniqueLpmSum = 0;
  for (const [, dlrList] of dlrByLpm.entries()) {
    if (!dlrList || dlrList.length === 0) continue;

    // 1. Primary registered LPM extent (Column C of DLR)
    const primaryWithExt = dlrList.find(r => r.lpmNoExtent !== undefined && !isNaN(r.lpmNoExtent) && r.lpmNoExtent > 0);
    if (primaryWithExt && primaryWithExt.lpmNoExtent) {
      uniqueLpmSum += primaryWithExt.lpmNoExtent;
      continue;
    }

    // 2. All duplicate rows have identical extent
    const firstExt = (typeof dlrList[0].extent === 'number' && !isNaN(dlrList[0].extent))
      ? dlrList[0].extent
      : parseFloat(String(dlrList[0].extent || 0)) || 0;
    const isIdentical = dlrList.every(r => {
      const ext = (typeof r.extent === 'number' && !isNaN(r.extent)) ? r.extent : parseFloat(String(r.extent || 0)) || 0;
      return Math.abs(ext - firstExt) < 0.0001;
    });

    if (isIdentical && firstExt > 0) {
      uniqueLpmSum += firstExt;
      continue;
    }

    // 3. Fractional shares composing the LPM: sum them once for this LPM
    const fractionalSum = Number(dlrList.reduce((sum, r) => {
      const ext = (typeof r.extent === 'number' && !isNaN(r.extent)) ? r.extent : parseFloat(String(r.extent || 0)) || 0;
      return sum + ext;
    }, 0).toFixed(4));
    uniqueLpmSum += fractionalSum;
  }

  return Number((uniqueLpmSum + noLpmSum).toFixed(4));
}

/**
 * Builds the flat row schema for Excel sheet generation and workbook export
 */


const parseNumSafe = (val: any): number => {
  if (val === undefined || val === null) return 0;
  const num = parseFloat(String(val).replace(/[^0-9.-]+/g, ''));
  return isNaN(num) ? 0 : num;
};
export function resolveSurveyAndNotionalSubdiv(r: LandRecord): { surveyNo: string; notionalSubdiv: string } {
  let sy = String(r.surveyNo || '').replace(/['"]/g, '').trim();
  let sub = String(r.subdivNo || r.subdivisionNo || '').replace(/['"]/g, '').trim();
  if (sub === '---' || sub === '--' || sub === '-') sub = '';

  // 1. Check if subdiv contains an embedded survey number prefix, e.g. "449/1A10", "449-1A10", "449_1A10"
  if (sub && (sub.includes('/') || sub.includes('-') || sub.includes('_'))) {
    const delimMatch = sub.match(/[\/\-_]/);
    if (delimMatch) {
      const delim = delimMatch[0];
      const parts = sub.split(delim);
      const prefix = parts[0].trim();
      const suffix = parts.slice(1).join(delim).trim();
      const prefixDigits = prefix.replace(/[^\d]/g, '');
      if (prefixDigits && !isInvalidOrSystemSurveyNo(prefixDigits)) {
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
      if (prefixDigits && !isInvalidOrSystemSurveyNo(prefixDigits)) {
        sy = prefixDigits;
        if (!sub) sub = suffix;
      }
    }
  }

  // 2. If sub still begins with sy (e.g. sy is "449" and sub is "449 1A10" or "449/1A10")
  if (sy && sub && sub.startsWith(sy)) {
    const remainder = sub.slice(sy.length).replace(/^[\/\-_\s]+/, '').trim();
    if (remainder) sub = remainder;
  }

  // 3. Clean up sy to purely numeric if valid
  const syNum = sy.replace(/[^\d]/g, '');
  if (syNum && !isInvalidOrSystemSurveyNo(syNum)) {
    sy = syNum;
  }

  return { surveyNo: sy || 'Unknown', notionalSubdiv: sub || '---' };
}

export function generateFreeholdDetailedReportData(records: LandRecord[]): any[] {
  const freeholdRaw = records.filter(r => {
    if (isDeletedByOfficerRemark(r)) return false;
    if (!r.landNature && !r.anubhavaNature) return false;
    const combined = `${r.landNature || ''} ${r.anubhavaNature || ''} ${r.landNatureSub || ''} ${r.landNatureBroad || ''}`.toLowerCase().replace(/[\s,.-]+/g, '');
    if (combined.includes('inam') && combined.includes('free')) return true;
    if (combined.includes('assigned') && combined.includes('free')) return true;
    return false;
  });

  const bySurvey: Record<string, { adangal: LandRecord[], dlr: LandRecord[] }> = {};
  
  freeholdRaw.filter(r => !isDeletedByOfficerRemark(r)).forEach(r => {
    const resolved = resolveSurveyAndNotionalSubdiv(r);
    const sy = resolved.surveyNo || 'Unknown';
    if (!bySurvey[sy]) bySurvey[sy] = { adangal: [], dlr: [] };
    const cleanRec = { ...r, surveyNo: sy, subdivNo: resolved.notionalSubdiv };
    if (r.isDlr) bySurvey[sy].dlr.push(cleanRec);
    else bySurvey[sy].adangal.push(cleanRec);
  });
  
  const sortedSurveys = Object.keys(bySurvey).sort((a, b) => parseNumSafe(a) - parseNumSafe(b));
  
  const result: any[] = [];
  let siNo = 1;
  
  for (const sy of sortedSurveys) {
    const { adangal, dlr } = bySurvey[sy];
    if (adangal.length === 0 && dlr.length === 0) continue;

    const totalAdangalExtent = adangal.reduce((sum, r) => sum + (r.extent || 0), 0);
    const totalDlrExtent = dlr.reduce((sum, r) => sum + (r.extent || 0), 0);
    // If both Adangal and DLR have 0 extent, skip this empty ghost row
    if (totalAdangalExtent <= 0 && totalDlrExtent <= 0) continue;

    const commonLandNature = adangal.length > 0 ? adangal[0].landNature : (dlr.length > 0 ? dlr[0].landNature : '');
    
    const khatasSet = new Set([...adangal.map(r => r.khataNo), ...dlr.map(r => r.khataNo)]);
    const khatas = Array.from(khatasSet).filter(Boolean).sort((a, b) => parseNumSafe(a || '') - parseNumSafe(b || ''));
    
    if (khatas.length === 0) continue;
    
    let isFirstSurveyRow = true;
    let surveyTotalEnjoyment = 0;
    let surveyTotalLpm = 0;
    
    for (const khata of khatas) {
      const kAdangal = adangal.filter(r => r.khataNo === khata);
      const kDlr = dlr.filter(r => r.khataNo === khata);
      
      const pattadarNames = Array.from(new Set(kAdangal.map(r => r.pattadarName || r.occupantName || r.pattadar_name || r.occupantPattadarName).filter(Boolean))).join(', ');
      const enjoymentExtent = kAdangal.reduce((sum, r) => sum + (r.extent || 0), 0);
      
      const dlrCategories = Array.from(new Set(kDlr.map(r => {
        const s = String(r.landNature || '').toLowerCase().replace(/[\s,.-]+/g, '');
        if (s.includes('inam') && s.includes('free')) return 'Village Service Inam made FreeHold in 2023';
        if (s.includes('assigned') && s.includes('free')) return 'Assigned Land Made Freehold in 2023';
        return r.landNature || 'Freehold';
      }))).join(', ');
      
      const lpmsSet = new Set(kDlr.map(r => r.lpmNo).filter(Boolean));
      const lpms = Array.from(lpmsSet).join(', ');

      const notionalSubdivSet = new Set<string>();
      kDlr.forEach(r => {
        let s = (r.subdivNo || r.subdivisionNo || '').trim();
        if (s && s !== '---') {
          // If subdivision begins with survey number prefix e.g. "449/1A10" under survey "449", strip survey number
          if (sy && s.startsWith(sy)) {
            const rem = s.slice(sy.length).replace(/^[\/\-_\s]+/, '').trim();
            if (rem) s = rem;
          }
          notionalSubdivSet.add(s);
        }
      });
      if (notionalSubdivSet.size === 0) {
        kAdangal.forEach(r => {
          let s = (r.subdivNo || r.subdivisionNo || '').trim();
          if (s && s !== '---') {
            if (sy && s.startsWith(sy)) {
              const rem = s.slice(sy.length).replace(/^[\/\-_\s]+/, '').trim();
              if (rem) s = rem;
            }
            notionalSubdivSet.add(s);
          }
        });
      }
      const notionalSubdiv = Array.from(notionalSubdivSet).join(', ') || '---';
      
      const lpmExtent = computeDeduplicatedDlrExtentFromRecords(kDlr);
      const dlrLandNatures = Array.from(new Set(kDlr.map(r => r.landNatureSub || r.landNature).filter(Boolean))).join(', ');
      
      const variation = lpmExtent - enjoymentExtent;
      let remarks = '';
      const diffAbs = Math.abs(variation);
      const base = enjoymentExtent > 0 ? enjoymentExtent : (lpmExtent > 0 ? lpmExtent : 1);
      const variationPct = (diffAbs / base) * 100;
      
      if (Math.abs(variation) < 0.001) {
        remarks = 'Tailed';
      } else if (variationPct <= 5) {
        remarks = 'within allowable variation';
      } else {
        remarks = 'Beyond allowance';
      }
      
      result.push({
        'SI. NO': isFirstSurveyRow ? siNo : '',
        'Survey No': isFirstSurveyRow ? `'${sy}'` : '',
        'Total Extent': isFirstSurveyRow ? (Math.round(totalAdangalExtent * 1000) / 1000) : '',
        'Land Nature': isFirstSurveyRow ? commonLandNature : '',
        'KHATA NO.': khata || '---',
        'Pattadar Name/Relation name': pattadarNames || '---',
        'Enjoyment extent': Math.round(enjoymentExtent * 1000) / 1000,
        'Category': dlrCategories || '---',
        'LPM': lpms || '---',
        'Notional Sub Div.No.': notionalSubdiv,
        'LPM EXTENT': Math.round(lpmExtent * 1000) / 1000,
        'Nature of the land / Sub Nature': dlrLandNatures || '---',
        'Variation': variation === 0 ? '0' : (variation > 0 ? `(+)${(Math.round(variation * 1000) / 1000)}` : `(-)${(Math.round(Math.abs(variation) * 1000) / 1000)}`),
        'REMARKS': remarks
      });
      
      surveyTotalEnjoyment += enjoymentExtent;
      surveyTotalLpm += lpmExtent;
      isFirstSurveyRow = false;
    }
    
    if (khatas.length > 1) {
      const surveyTotalVariation = surveyTotalLpm - surveyTotalEnjoyment;
      result.push({
        'SI. NO': '',
        'Survey No': '',
        'Total Extent': '',
        'Land Nature': '',
        'KHATA NO.': '',
        'Pattadar Name/Relation name': 'Total',
        'Enjoyment extent': Math.round(surveyTotalEnjoyment * 1000) / 1000,
        'Category': '',
        'LPM': '',
        'Notional Sub Div.No.': '',
        'LPM EXTENT': Math.round(surveyTotalLpm * 1000) / 1000,
        'Nature of the land / Sub Nature': '',
        'Variation': surveyTotalVariation === 0 ? '0' : (surveyTotalVariation > 0 ? `(+)${(Math.round(surveyTotalVariation * 1000) / 1000)}` : `(-)${(Math.round(Math.abs(surveyTotalVariation) * 1000) / 1000)}`),
        'REMARKS': ''
      });
    }
    siNo++;
  }
  return result;
}

export function generateKhataWiseComparisonData(records: LandRecord[]): any[] {
  const blocks = getKhataComparisonBlocks(records);
  const flatRows: any[] = [];

  let grandWTotal = 0;

  for (const block of blocks) {
    grandWTotal += block.weblandTotal;

    block.rows.forEach((r, idx) => {
      flatRows.push({
        'S No': idx === 0 ? block.sNo : '',
        'Khata No': idx === 0 ? block.khataNo : '',
        'Pattadar Name (as per Webland)': idx === 0 ? block.pattadarWebland : '',
        'Pattadar Name (as per DLR)': idx === 0 ? block.pattadarDlr : '',
        'Webland Sy.No': r.weblandSurveyNo,
        'Webland Sub-Div': r.weblandSubdiv,
        'Webland Extent': r.weblandExtent,
        'Webland Classifi.': r.weblandClassification,
        'Correlated LN': r.correlatedLN,
        'DLR LPM': r.dlrLpm,
        'DLR Sy.no': r.dlrSurveyNo,
        'DLR Extent': r.dlrExtent,
        'Land Nature (Broad Category)': r.dlrLandNatureBroad,
        'Land Nature (Sub Category)': r.dlrLandNatureSub,
        'DLR Classifi.': r.dlrClassification,
        'Joint Cult.': r.dlrJointCult,
        'Nature of Land Use': r.dlrLandUse || '',
        'Variance (Ac)': '',
        'Percentage of Variation (%)': '',
        'Remarks': '',
        '_isTotalRow': false,
        '_isDuplicateLpm': r.isDuplicateLpm,
        '_khataNo': block.khataNo
      });
    });

    // Subtotal Row for this specific Khata
    const formattedDiff = block.variance === 0 ? '0.0000' : (block.variance > 0 ? `+${block.variance.toFixed(4)}` : block.variance.toFixed(4));
    const formattedPct = `(${block.percentageVariation >= 0 ? '+' : ''}${block.percentageVariation.toFixed(2)}%)`;

    flatRows.push({
      'S No': '',
      'Khata No': 'Total :',
      'Pattadar Name (as per Webland)': '',
      'Pattadar Name (as per DLR)': '',
      'Webland Sy.No': '',
      'Webland Sub-Div': '',
      'Webland Extent': Number(block.weblandTotal.toFixed(4)),
      'Webland Classifi.': '',
      'Correlated LN': '',
      'DLR LPM': '',
      'DLR Sy.no': '',
      'DLR Extent': Number(block.dlrTotal.toFixed(4)),
      'Land Nature (Broad Category)': formattedDiff,
      'Land Nature (Sub Category)': '',
      'DLR Classifi.': '',
      'Joint Cult.': formattedPct,
      'Nature of Land Use': '',
      'Variance (Ac)': Number(block.variance.toFixed(4)),
      'Percentage of Variation (%)': formattedPct,
      'Remarks': block.remarks,
      '_isTotalRow': true,
      '_khataNo': block.khataNo,
      '_variance': block.variance,
      '_percentageVariation': block.percentageVariation
    });
  }

  // Grand Total Row across all village Khatas (Duplicate LPMs excluded — each counted only once)
  if (blocks.length > 0) {
    const grandDTotal = computeDeduplicatedDlrExtentFromBlocks(blocks);
    const grandDiff = grandDTotal - grandWTotal;
    const grandPct = grandWTotal > 0 ? (grandDiff / grandWTotal) * 100 : 0;
    const grandFormattedDiff = grandDiff === 0 ? '0.0000' : (grandDiff > 0 ? `+${grandDiff.toFixed(4)}` : grandDiff.toFixed(4));
    const grandFormattedPct = `(${grandPct >= 0 ? '+' : ''}${grandPct.toFixed(2)}%)`;
    const grandRemarks = Math.abs(grandPct) > 5.0 
      ? 'Beyond Allowance (>5% variation)' 
      : 'Within Allowance (<5% variation)';

    flatRows.push({
      'S No': '',
      'Khata No': 'GRAND TOTAL :',
      'Pattadar Name (as per Webland)': '',
      'Pattadar Name (as per DLR)': '',
      'Webland Sy.No': '',
      'Webland Sub-Div': '',
      'Webland Extent': Number(grandWTotal.toFixed(4)),
      'Webland Classifi.': '',
      'Correlated LN': '',
      'DLR LPM': '',
      'DLR Sy.no': '',
      'DLR Extent': Number(grandDTotal.toFixed(4)),
      'Land Nature (Broad Category)': grandFormattedDiff,
      'Land Nature (Sub Category)': 'Duplicate LPMs excluded (each counted once)',
      'DLR Classifi.': '',
      'Joint Cult.': grandFormattedPct,
      'Nature of Land Use': '',
      'Variance (Ac)': Number(grandDiff.toFixed(4)),
      'Percentage of Variation (%)': grandFormattedPct,
      'Remarks': grandRemarks,
      '_isTotalRow': true,
      '_isGrandTotalRow': true,
      '_variance': grandDiff,
      '_percentageVariation': grandPct
    });
  }

  return flatRows;
}

/**
 * Form – 23 (a): Area comparison Statement
 * Compares Extent as per PoLR against Extent as per Resurvey per Land Parcel (LPM)
 * with percentage of variation: round(((PoLR - Resurvey) / PoLR) * 100)%
 */
export function generateForm23AData(records: LandRecord[]): any[] {
  const dlrRecords = records.filter(r => r.isDlr && !isDeletedByOfficerRemark(r));
  const adangalRecords = records.filter(r => !r.isDlr && !isDeletedByOfficerRemark(r));

  // Index Adangal records for reliable PoLR Extent lookup
  const adangalBySySubKhata = new Map<string, LandRecord>();
  const adangalBySySub = new Map<string, LandRecord>();
  const adangalBySyKhata = new Map<string, LandRecord>();
  const adangalBySy = new Map<string, LandRecord[]>();

  adangalRecords.forEach(ad => {
    const sy = (ad.surveyNo || '').trim();
    const sub = (ad.subdivNo || '').trim();
    const k = (ad.khataNo || '').trim();
    if (sy && sub && k) adangalBySySubKhata.set(`${sy}|${sub}|${k}`, ad);
    if (sy && sub) adangalBySySub.set(`${sy}|${sub}`, ad);
    if (sy && k) adangalBySyKhata.set(`${sy}|${k}`, ad);
    if (sy) {
      let list = adangalBySy.get(sy);
      if (!list) {
        list = [];
        adangalBySy.set(sy, list);
      }
      list.push(ad);
    }
  });

  const parseNumSafe = (val: any): number => {
    if (typeof val === 'number') return val;
    if (!val) return 999999999;
    const match = String(val).match(/\d+/);
    return match ? parseInt(match[0], 10) : 999999999;
  };

  const rows = dlrRecords.map(r => {
    const lpmNo = r.lpmNo || '---';
    const sy = (r.surveyNo || '').trim();
    const sub = (r.subdivNo || '').trim();
    const k = (r.khataNo || '').trim();

    // PoLR Survey/SD No.
    let polrSySd = sy || '---';
    if (sub && sub !== '---' && !sy.includes(sub)) {
      polrSySd = `${sy}/${sub}`;
    }

    // Extent as per Resurvey
    const resurveyExt = (r.lpmNoExtent !== undefined && r.lpmNoExtent > 0) ? r.lpmNoExtent : r.extent;
    const roundedResurvey = Math.round(resurveyExt * 1000) / 1000;

    // Extent as per PoLR
    const matchedAd =
      adangalBySySubKhata.get(`${sy}|${sub}|${k}`) ||
      adangalBySySub.get(`${sy}|${sub}`) ||
      adangalBySyKhata.get(`${sy}|${k}`);

    let polrExt = 0;
    if (matchedAd) {
      polrExt = (matchedAd.pattadarExtent !== undefined && matchedAd.pattadarExtent > 0)
        ? matchedAd.pattadarExtent
        : matchedAd.extent;
    } else if (r.pattadarExtent !== undefined && r.pattadarExtent > 0) {
      polrExt = r.pattadarExtent;
    } else if (r.rsrExtent !== undefined && r.rsrExtent > 0) {
      polrExt = r.rsrExtent;
    } else {
      polrExt = resurveyExt;
    }
    const roundedPolr = Math.round(polrExt * 1000) / 1000;

    // % of variation: round(((PoLR - Resurvey) / PoLR) * 100)%
    let pctVariation = '0%';
    if (roundedPolr > 0) {
      const pct = Math.round(((roundedPolr - roundedResurvey) / roundedPolr) * 100);
      pctVariation = `${pct}%`;
    } else if (roundedResurvey > 0) {
      pctVariation = '-100%';
    }

    return {
      'Sl.No.': 0,
      'LP No.': lpmNo,
      'PoLR Survey/SD No.': polrSySd,
      'Extent as per PoLR': roundedPolr,
      'Extent as per Resurvey': roundedResurvey,
      '% of variation': pctVariation,
      'Remarks': r.remarks || ''
    };
  });

  // Sort primarily by PoLR Survey/SD No., secondarily by LP No.
  rows.sort((a, b) => {
    const syA = parseNumSafe(a['PoLR Survey/SD No.']);
    const syB = parseNumSafe(b['PoLR Survey/SD No.']);
    if (syA !== syB) return syA - syB;
    return parseNumSafe(a['LP No.']) - parseNumSafe(b['LP No.']);
  });

  rows.forEach((row, idx) => {
    row['Sl.No.'] = idx + 1;
  });

  return rows;
}

/**
 * Form – 23 (b): Correlation Statement-I
 * Correlates LP.No. with Extent (Ac.cts), Survey/Sub division No., and Chalta No.
 */
export function generateForm23BData(records: LandRecord[]): any[] {
  const dlrRecords = records.filter(r => r.isDlr && !isDeletedByOfficerRemark(r));

  const parseNumSafe = (val: any): number => {
    if (typeof val === 'number') return val;
    if (!val) return 999999999;
    const match = String(val).match(/\d+/);
    return match ? parseInt(match[0], 10) : 999999999;
  };

  const rows = dlrRecords.map((r, idx) => {
    const lpmNo = r.lpmNo || '---';
    const sy = (r.surveyNo || '').trim();
    const sub = (r.subdivNo || '').trim();

    let sySd = sy || '---';
    if (sub && sub !== '---' && !sy.includes(sub)) {
      sySd = `${sy}/${sub}`;
    }

    const ext = (r.lpmNoExtent !== undefined && r.lpmNoExtent > 0) ? r.lpmNoExtent : r.extent;
    const roundedExtent = Math.round(ext * 1000) / 1000;

    const originalSlNo = (r.sNo !== undefined && r.sNo !== null && String(r.sNo).trim() !== '')
      ? r.sNo
      : (idx + 1);

    return {
      'Sl.No.': originalSlNo,
      'Chalta No.': r.chaltaNo || '',
      'LP.No.': lpmNo,
      'Extent (Ac.cts)': roundedExtent,
      'Survey/Sub division No.': sySd,
      'Remarks': r.remarks || ''
    };
  });

  // Sort primarily by LP.No. numerically ascending, secondarily by Survey/Sub division No.
  rows.sort((a, b) => {
    const lpA = parseNumSafe(a['LP.No.']);
    const lpB = parseNumSafe(b['LP.No.']);
    if (lpA !== lpB) return lpA - lpB;
    return parseNumSafe(a['Survey/Sub division No.']) - parseNumSafe(b['Survey/Sub division No.']);
  });

  return rows;
}


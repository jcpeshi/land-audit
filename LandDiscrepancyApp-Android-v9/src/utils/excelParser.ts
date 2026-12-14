import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { LandRecord } from '../types';
import { parseNumber, isDeletedByOfficerRemark } from './reconciler';

// Fuzzy header matcher
function findHeaderIndex(headers: string[], possibleNames: string[]): number {
  const cleanedPossible = possibleNames.map(p => p.toLowerCase().replace(/[\s_./()-]+/g, ''));
  
  // Pass 1: Look for exact normalized matches
  const exactIdx = headers.findIndex(h => {
    const cleaned = String(h).toLowerCase().replace(/[\s_./()-]+/g, '');
    return cleanedPossible.includes(cleaned);
  });
  if (exactIdx !== -1) return exactIdx;

  // Pass 2: Fallback to substring matching where the header contains the search term
  return headers.findIndex(h => {
    const cleaned = String(h).toLowerCase().replace(/[\s_./()-]+/g, '');
    return cleanedPossible.some(pCleaned => cleaned.includes(pCleaned));
  });
}


/**
 * Finds the English "Broad Category" / "Sub Category" column for Land Nature or Land Classification.
 * Matches on tokens (e.g. "Land Nature (Broad Category)", "Land Nature - Sub Category", "Broad Land Nature")
 * so it works regardless of hyphens, brackets or word order. Telugu-only headers are never matched.
 */
function findLevelHeaderIndex(headers: string[], kind: 'nature' | 'class', level: 'broad' | 'sub'): number {
  const kindRe = kind === 'nature' ? /nature/ : /classif/;
  const levelRe = level === 'broad' ? /broad/ : /\bsub\b|sub[\s_-]*categ|subcateg/;
  return headers.findIndex(h => {
    const t = String(h || '').toLowerCase();
    return kindRe.test(t) && levelRe.test(t) && !/anubhava|use\b/.test(t);
  });
}

/**
 * Cleans cell string values to eliminate HTML non-breaking spaces (&nbsp; or \u00a0) and whitespace artifacts.
 */
export function cleanCellText(val: any, preserveNewlines = false): string {
  if (val === undefined || val === null) return '';
  let str = String(val);
  str = str
    .replace(/&nbsp;?/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\u00a0/g, ' ');

  if (preserveNewlines) {
    str = str
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .split('\n')
      .map(line => line.replace(/[ \t]+/g, ' ').trim())
      .filter(line => line.length > 0)
      .join('\n');
  } else {
    str = str.replace(/\s+/g, ' ').trim();
  }

  if (str.toLowerCase() === 'nbsp' || str.toLowerCase() === '&nbsp') return '';
  return str;
}

/**
 * Checks if a survey number is empty, blank, or an internal system ID code (like 4824500011574074 or 4900400011574074).
 */
export function isInvalidOrSystemSurveyNo(s: string | undefined | null): boolean {
  if (!s) return true;
  let str = String(s).trim().toLowerCase();
  if (!str || str === '---' || str === '0' || str === '0.0' || str === 'null' || str === 'undefined' || str === 'nbsp' || str === '&nbsp' || str.includes('&nbsp')) return true;

  // Scientific notation e.g. 4.9004e+15 or 4.9e15
  if (str.includes('e+') || str.includes('e-')) return true;

  // System keys / LGD codes like 4900400011574074 (6 or more digits or numeric >= 10000)
  const digitsOnly = str.replace(/[^\d]/g, '');
  if (digitsOnly.length >= 6) return true;

  const numVal = parseFloat(str);
  if (!isNaN(numVal) && numVal >= 10000) return true;

  return false;
}

/**
 * Normalizes and corrects sheet names with slight spelling mistakes to standard 'Pahani_Result' or 'DLR_Report'.
 */
export function getCorrectedSheetName(name: string): string {
  const lower = name.toLowerCase().replace(/[\s_-]+/g, '');
  if (
    lower.includes('dlr') ||
    lower.includes('lpm') ||
    lower.includes('resurvey')
  ) {
    return 'DLR_Report';
  }
  if (
    lower.includes('pahan') ||
    lower.includes('panah') ||
    lower.includes('adang') ||
    lower.includes('pahni') ||
    lower.includes('pahania') ||
    lower.includes('webland') ||
    lower.includes('ror')
  ) {
    return 'Pahani_Result';
  }
  if (lower.includes('map') || lower.includes('surv')) {
    return 'DLR_Report';
  }
  return name;
}

/**
 * Converted Khata number from Column O to a clean integer string representation (similar to Excel's TEXT(O2, 0) in column AD).
 */
export function transformKhataToText(val: any): string {
  if (val === undefined || val === null) return '---';
  if (typeof val === 'number') {
    return Math.floor(val).toString();
  }
  let str = String(val).trim();
  if (!str) return '---';
  // Strip decimals if present (e.g. "123.0" -> "123")
  if (str.includes('.')) {
    return str.split('.')[0];
  }
  return str;
}

export function parseExcelFile(
  fileData: ArrayBuffer,
  source: 'DLR' | 'Adangal'
): Promise<LandRecord[]> {
  return new Promise((resolve, reject) => {
    try {
      const workbook = XLSX.read(fileData, { type: 'array' });
      const records: LandRecord[] = [];

      // Loop through all sheets
      workbook.SheetNames.forEach(rawSheetName => {
        const sheetName = getCorrectedSheetName(rawSheetName);
        if (sheetName !== rawSheetName) {
          console.log(`[Stage 1 Transform] Sheet spelling corrected: "${rawSheetName}" -> "${sheetName}"`);
        }

        const sheet = workbook.Sheets[rawSheetName];
        // Convert to array of arrays with defval: '' to prevent sparse arrays when header cells are merged
        const rows: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });

        if (rows.length < 2) return;

        // Find the header row by looking for actual keyword indicators, skipping title rows
        let headerRowIndex = -1;
        for (let i = 0; i < Math.min(15, rows.length); i++) {
          if (rows[i] && rows[i].length > 2) {
            const rowStrings = rows[i].map(cell => String(cell || '').toLowerCase().trim());
            const matches = rowStrings.filter(s => 
              s === 'sl.no' || s === 'slno' || s === 'lpm no' || s === 'lpm' || s === 'lpm number' ||
              s.includes('survey') || s.includes('sy.no') || s.includes('khata') || 
              s.includes('pattadar') || s.includes('enjoyer') || s.includes('aadhaar') ||
              s.includes('classification') || s.includes('land nature') ||
              s.includes('సర్వే') || s.includes('ఖాతా') || s.includes('పట్టా') ||
              s.includes('విస్తీర్ణం') || s.includes('ఎల్.పి.ఎమ్') || s.includes('అనుభవ')
            ).length;
            if (matches >= 2) {
              headerRowIndex = i;
              break;
            }
          }
        }

        // Fallback to original simple text search if no match found
        if (headerRowIndex === -1) {
          headerRowIndex = 0;
          for (let i = 0; i < Math.min(15, rows.length); i++) {
            if (rows[i] && rows[i].length > 2 && rows[i].some(cell => typeof cell === 'string' && cell.trim() !== '')) {
              headerRowIndex = i;
              break;
            }
          }
        }

        const rawHeaders = rows[headerRowIndex] || [];
        const prevRowHeaders = headerRowIndex > 0 ? (rows[headerRowIndex - 1] || []) : [];
        const maxCols = Math.max(rawHeaders.length, prevRowHeaders.length);
        const headers: string[] = [];
        for (let c = 0; c < maxCols; c++) {
          const currH = String(rawHeaders[c] || '').trim();
          const prevH = String(prevRowHeaders[c] || '').trim();
          // If current header cell is blank (due to vertical cell merge from row above), fallback to prevH
          headers.push(currH || prevH);
        }

        // Locate column indices using fuzzy matching with both English & Telugu terms
        const colSlNoIdx = findHeaderIndex(headers, [
          'sl.no', 'sl no', 'slno', 's.no', 's no', 'sno', 'serial no', 'serial number',
          'క్ర.సంఖ్య', 'క్రమ సంఖ్య', 'వరస సంఖ్య'
        ]);
        const colChaltaIdx = findHeaderIndex(headers, [
          'chalta no', 'chalta no.', 'chalta number', 'chalta', 'chaltano', 'చాల్తా'
        ]);
        const colLpmIdx = findHeaderIndex(headers, [
          'lpmno', 'lpm', 'lpm number', 'parcel', 'lpm_no', 'parcelno', 'lpm_number',
          'ఎల్.పి.ఎమ్', 'ఎల్పిఎమ్', 'ఎల్పిఎమ్ నంబర్', 'ఎల్.పి.ఎమ్ నం', 'ఎల్ పి ఎమ్'
        ]);
        const colSurveyIdx = findHeaderIndex(headers, [
          'survey', 'syno', 'sy.no', 'survey no', 'survey_no', 'sy_no', 'surveyno', 'survey/subdivision', 'survey/sub-division', 'sy no',
          'old survey no', 'old sy no', 'old sy. no',
          'సర్వే నం', 'సర్వే నంబర్', 'సర్వే నెంబరు', 'సర్వే నం.', 'సర్వే', 'సర్వేనం', 'సర్వేనెం'
        ]);
        const colSubdivIdx = findHeaderIndex(headers, [
          'subdivision', 'sub division', 'sub-division', 'subdiv', 'sd no', 'sd.no', 'sub_division', 'sub div', 'sd',
          'notional sub div.no.', 'notional sub div. no.', 'notional sub div no', 'notional sub div', 'notional subdiv', 'notional',
          'సబ్ డివిజన్', 'సబ్డివిజన్', 'ఉప విభాగం', 'ఉప విభాగము', 'నెంబర్ / ఉప విభాగం', 'ఉపవిభాగం'
        ]);
        const colKhataIdx = findHeaderIndex(headers, [
          'khata', 'khatano', 'ledger', 'khata no.', 'khata_no', 'kkhatano', 'pattadarkhatano', 'khatanumber', 'khata no',
          'ఖాతా నం', 'ఖాతా నంబర్', 'ఖాతా నెంబరు', 'ఖాతా నం.', 'ఖాతా', 'ఖాతానం', 'ఖాతానెం',
          'ఖాతా నెంబరు/ఆధార్ నెంబరు', 'ఖాతా నంబరు/ఆధార్ నంబరు', 'ఖాతా నంబర్/ఆధార్ నంబర్',
          'khata/aadhaar', 'khata / aadhaar', 'khatano/aadharno'
        ]);
        const colPattadarIdx = findHeaderIndex(headers, [
          'pattadar', 'name of pattadar', 'enjoyer', 'owner', 'pattadar name', 'pattadar_name', 'pattadarname', 'enjoyer name', 'name of the enjoyer', 'enjoyer_name',
          'పట్టాదారు', 'పట్టాదారు పేరు', 'అనుభవదారు', 'అనుభవదారుని పేరు', 'హక్కుదారు', 'పట్టాదారు/అనుభవదారు'
        ]);
        const colRelationIdx = findHeaderIndex(headers, [
          'relation', 'pattadar relation', 'father', 'husband', 'pattadar_relation', 'relation_name', 'pattadar relation name', 'enjoyer relation name',
          'తండ్రి పేరు', 'భర్త పేరు', 'సంబంధం', 'తండ్రి/భర్త పేరు'
        ]);
        const colAadhaarIdx = findHeaderIndex(headers, [
          'aadhaar', 'aadhar', 'uniq', 'unique id', 'aadhaar_no', 'aadharno', 'aadhaar no', 'unique id number',
          'ఆధార్', 'ఆధార్ నంబర్', 'ఆధార్ సంఖ్య', 'ఆధార్ నెంబరు'
        ]);
        const colMobileIdx = findHeaderIndex(headers, [
          'mobile', 'phone', 'contact', 'address', 'postal', 'mobile_no', 'mobileno', 'contact_no', 'postal address',
          'ఫోన్', 'ఫోన్ నంబర్', 'చరవాణి'
        ]);
        // Mask Broad/Sub category columns so the raw Pahani (Telugu) nature/classification lookups can never pick them
        const levelCols = new Set<number>([
          findLevelHeaderIndex(headers, 'nature', 'broad'), findLevelHeaderIndex(headers, 'nature', 'sub'),
          findLevelHeaderIndex(headers, 'class', 'broad'), findLevelHeaderIndex(headers, 'class', 'sub')
        ].filter(i => i !== -1));
        const rawHeaders2 = headers.map((h, i) => (levelCols.has(i) ? '' : h));
        const colNatureIdx = findHeaderIndex(rawHeaders2, [
          'nature', 'category', 'land nature', 'nature of land', 'land_nature', 'natureofland',
          'భూమి రకం', 'భూ వర్గీకరణ', 'భూ స్వభావం', 'భూమి స్వభావం'
        ]);
        const colAnubhavaNatureIdx = findHeaderIndex(headers, [
          'anubhava nature', 'anubhava swabhavan', 'anubhavaswabhavan', 'anubhava_nature', 'anubhava category',
          'అనుభవ స్వభావం', 'అనుభవ స్వభావము', 'nature of enjoyment', 'enjoyer nature', 'అనుభవ'
        ]);
        const colNatureBroadIdx = findLevelHeaderIndex(headers, 'nature', 'broad');
        const colNatureSubIdx = findLevelHeaderIndex(headers, 'nature', 'sub');
        
        const colClassIdx = findHeaderIndex(rawHeaders2, [
          'classification', 'dry', 'wet', 'poramboke', 'class',
          'వర్గీకరణ', 'మెట్ట', 'మాగాణి'
        ]);
        const colClassBroadIdx = findLevelHeaderIndex(headers, 'class', 'broad');
        const colClassSubIdx = findLevelHeaderIndex(headers, 'class', 'sub');
        
        const colTotalExtentIdx = findHeaderIndex(headers, [
          'పూర్తి విస్తీర్ణం', 'పూర్తివిస్తీర్ణం', 'పూర్తి విస్తీర్ణము', 'పూర్తి విస్తీర్ణం(ఎకరాలు)', 'పూర్తి విస్తీర్ణం (ఎకరాలు)',
          'మొత్తం విస్తీర్ణం', 'total extent', 'full extent', 'total area'
        ]);

        const colPattadarExtentIdx = findHeaderIndex(headers, [
          'అనుభవ విస్తీర్ణం', 'అనుభవవిస్తీర్ణం', 'అనుభవ విస్తీర్ణము', 'అనుభవ విస్తీర్ణం(ఎకరాలు)', 'అనుభవ విస్తీర్ణం (ఎకరాలు)', 'అనుభవ విస్తీర్ణము(ఎకరాలు)',
          'పట్టాదారు విస్తీర్ణం', 'అనుభవదారు విస్తీర్ణం', 'అనుభవ విస్తీర్ణం / పట్టాదారు విస్తీర్ణం',
          'anubhava extent', 'enjoyed extent', 'enjoyer extent', 'anubhava_extent', 'pattadar extent', 'holding extent', 'pattadar area'
        ]);

        const colExtentIdx = findHeaderIndex(headers, [
          // For Webland/Adangal, 'అనుభవ విస్తీర్ణం' (Enjoyer Extent) takes priority over 'పూర్తి విస్తీర్ణం' (Total Extent)
          'అనుభవ విస్తీర్ణం', 'అనుభవవిస్తీర్ణం', 'అనుభవ విస్తీర్ణము', 'అనుభవ విస్తీర్ణం(ఎకరాలు)', 'అనుభవ విస్తీర్ణం (ఎకరాలు)', 'అనుభవ విస్తీర్ణము(ఎకరాలు)',
          'పట్టాదారు విస్తీర్ణం', 'అనుభవదారు విస్తీర్ణం', 'అనుభవ విస్తీర్ణం / పట్టాదారు విస్తీర్ణం',
          'anubhava extent', 'enjoyed extent', 'enjoyer extent', 'anubhava_extent', 'pattadar extent', 'holding extent', 'pattadar area',
          'extent', 'area', 'acreage', 'cts', 'size',
          'విస్తీర్ణం', 'విస్తీర్ణము', 'విస్తీర్ణం(ఎకరాలు)', 'విస్తీర్ణం (ఎకరాలు)', 'విస్తీర్ణము(ఎకరాలు)',
          'పూర్తి విస్తీర్ణం', 'పూర్తివిస్తీర్ణం', 'పూర్తి విస్తీర్ణము', 'పూర్తి విస్తీర్ణం(ఎకరాలు)', 'పూర్తి విస్తీర్ణం (ఎకరాలు)',
          'మొత్తం విస్తీర్ణం', 'total extent', 'full extent', 'total area'
        ]);
        const colLpmNoExtentIdx = findHeaderIndex(headers, [
          'lpm extent', 'lpm no extent', 'lpm no. extent', 'lpm_extent', 'lpm_no_extent', 'parcel extent', 'lp extent', 'lp_extent', 'lpm area', 'lpm acreage'
        ]);
        const colJointIdx = findHeaderIndex(headers, ['joint', 'joint cultivator', 'joint cultivation']);
        const colUseIdx = findHeaderIndex(headers, ['nature of land use', 'land use', 'use', 'వినియోగ స్వభావం', 'భూమి వినియోగం', 'భూమి వినియోగ స్వభావం', 'land_use', 'landuse']);
        const colTitleIdx = findHeaderIndex(headers, ['title', 'confirmation', 'title confirmation']);
        const colStatusIdx = findHeaderIndex(headers, ['status', 'పురోగతి', 'స్థితి', 'అప్‌డేట్']);
        let colRemarksIdx = findHeaderIndex(headers, [
          'remarks', 'remark', 'రిమార్కులు', 'రిమార్క్స్', 'రిమార్కు', 'షరా', 'గమనికలు', 'గమనిక', 'కామెంట్', 'comment'
        ]);
        if (colRemarksIdx === -1) {
          colRemarksIdx = findHeaderIndex(headers, ['వివరణ', 'verification']);
        }
        // Also collect all columns that could hold remarks or status in case there are multiple remarks columns
        const allRemarksIndices: number[] = [];
        headers.forEach((h, idx) => {
          const cl = String(h || '').toLowerCase();
          if (
            cl.includes('remark') ||
            cl.includes('రిమార్') ||
            cl.includes('షరా') ||
            cl.includes('గమనిక') ||
            cl.includes('కామెంట్') ||
            cl.includes('comment')
          ) {
            allRemarksIndices.push(idx);
          }
        });
        if (colRemarksIdx !== -1 && !allRemarksIndices.includes(colRemarksIdx)) {
          allRemarksIndices.push(colRemarksIdx);
        }

        // Determine derived source based on the sheet name correction
        let derivedSource = source;
        if (sheetName === 'DLR_Report') {
          derivedSource = 'DLR';
        } else if (sheetName === 'Pahani_Result') {
          derivedSource = 'Adangal';
        }

        // Maintain running state for merged cells pre-filling (e.g., merged Survey No and Land Nature cells)
        let lastSurveyNo = '';
        let lastLandNature = '';

        // Parse data rows
        for (let r = headerRowIndex + 1; r < rows.length; r++) {
          const row = rows[r];
          if (!row || row.length === 0) continue;

          // Check if it's a completely empty row or some footer (e.g. "Total" or "Grand Total")
          const firstCell = cleanCellText(row[0]).toLowerCase();
          if (firstCell.includes('total') || firstCell.includes('grand')) continue;

          // Detect and skip helper serial number rows like [1, 2, 3, 4, 5...] immediately following header
          let numericCount = 0;
          let sequentialMatchCount = 0;
          for (let c = 0; c < Math.min(10, row.length); c++) {
            const val = row[c];
            if (val !== undefined && val !== null && val !== '') {
              const num = Number(val);
              if (!isNaN(num)) {
                numericCount++;
                if (Math.abs(num - (c + 1)) <= 0.001) {
                  sequentialMatchCount++;
                }
              }
            }
          }
          if (numericCount >= 3 && sequentialMatchCount >= 2) {
            console.log(`[Parser] Skipping sequential column numbers helper row at index ${r}`);
            continue;
          }

          const isAdangal = derivedSource === 'Adangal';

          // Parse cells with strict HTML & nbsp cleaning
          // Pahani Result (Adangal) does NOT contain LPM No, LPM Extent, or Joint Cultivator
          const lpmNo = (!isAdangal && colLpmIdx !== -1) ? cleanCellText(row[colLpmIdx]) : '';
          let rawSurveyNo = colSurveyIdx !== -1 ? cleanCellText(row[colSurveyIdx]) : '';
          
          // Apply Column O (Khata) conversion using equivalent of TEXT(O2, 0)
          const khataNoRaw = colKhataIdx !== -1 ? row[colKhataIdx] : '';
          let khataNo = cleanCellText(transformKhataToText(khataNoRaw), true);

          let pattadarName = colPattadarIdx !== -1 ? cleanCellText(row[colPattadarIdx]) : '';
          let relationName = colRelationIdx !== -1 ? cleanCellText(row[colRelationIdx]) : '';
          let aadhaar = (colAadhaarIdx !== -1 && colAadhaarIdx !== colKhataIdx) ? cleanCellText(row[colAadhaarIdx]) : '';
          const mobile = colMobileIdx !== -1 ? cleanCellText(row[colMobileIdx]) : '';
          let rawLandNature = colNatureIdx !== -1 ? cleanCellText(row[colNatureIdx]) : '';
          let rawAnubhavaNature = colAnubhavaNatureIdx !== -1 ? cleanCellText(row[colAnubhavaNatureIdx]) : '';
          const landClassification = colClassIdx !== -1 ? cleanCellText(row[colClassIdx]) || 'Dry' : 'Dry';
          const totalSurveyExtent = colTotalExtentIdx !== -1 ? parseNumber(row[colTotalExtentIdx]) : 0;
          const enjoyerExtent = colPattadarExtentIdx !== -1 ? parseNumber(row[colPattadarExtentIdx]) : undefined;
          const generalExtent = colExtentIdx !== -1 ? parseNumber(row[colExtentIdx]) : 0;

          // For Adangal/Webland, extent MUST ALWAYS be అనుభవ విస్తీర్ణం (Enjoyer Extent), NOT పూర్తి విస్తీర్ణం (Total Survey Extent)
          let extent = generalExtent;
          if (isAdangal) {
            if (enjoyerExtent !== undefined && !isNaN(enjoyerExtent) && enjoyerExtent > 0) {
              extent = enjoyerExtent;
            } else if (colPattadarExtentIdx !== -1) {
              extent = parseNumber(row[colPattadarExtentIdx]);
            }
          }

          // For DLR, LPM Extent is in Column C as per input sheet
          let lpmNoExtent: number | undefined = undefined;
          if (!isAdangal) {
            if (colLpmNoExtentIdx !== -1) {
              lpmNoExtent = parseNumber(row[colLpmNoExtentIdx]);
            } else if (row.length > 2 && row[2] !== undefined && row[2] !== null && String(row[2]).trim() !== '' && !isNaN(Number(row[2]))) {
              lpmNoExtent = parseNumber(row[2]);
            }

            if (lpmNoExtent !== undefined && !isNaN(lpmNoExtent) && lpmNoExtent > 0) {
              extent = lpmNoExtent;
            }
          }

          const pattadarExtent = (enjoyerExtent !== undefined && !isNaN(enjoyerExtent)) ? enjoyerExtent : extent;
          const rsrExtent = totalSurveyExtent > 0 ? totalSurveyExtent : undefined;
          const jointCultivator = (!isAdangal && colJointIdx !== -1) ? cleanCellText(row[colJointIdx]) || 'No' : '---';
          const landUse = colUseIdx !== -1 ? cleanCellText(row[colUseIdx]) || 'Agriculture' : 'Agriculture';
          const titleConfirmation = colTitleIdx !== -1 ? cleanCellText(row[colTitleIdx]) || 'YES' : 'YES';
          const rawStatus = colStatusIdx !== -1 ? cleanCellText(row[colStatusIdx]) : (!isAdangal && row.length > 26 ? cleanCellText(row[26]) : '');
          const remarksParts: string[] = [];
          if (allRemarksIndices.length > 0) {
            for (const rIdx of allRemarksIndices) {
              const val = cleanCellText(row[rIdx]);
              if (val && !remarksParts.includes(val)) {
                remarksParts.push(val);
              }
            }
          } else if (!isAdangal && row.length > 27) {
            const fallbackVal = cleanCellText(row[27]);
            if (fallbackVal) remarksParts.push(fallbackVal);
          }

          // Scan all cells in the row for any authority deletion remarks (e.g. DELETED BY MRO / DELETED BY RDO / DELETED BY JC)
          // in case the Remarks column had a merged/blank header or shifted index
          for (let c = 0; c < row.length; c++) {
            const cellStr = cleanCellText(row[c]);
            if (cellStr && isDeletedByOfficerRemark(cellStr) && !remarksParts.includes(cellStr)) {
              remarksParts.push(cellStr);
            }
          }
          const rawRemarks = remarksParts.join(' | ');

          // Check if (అనుభవ స్వభావం) or row content has "Village Service Inam made FreeHold in 2023" or "Assigned Land made freehold in 2023"
          const fullRowText = row.map(cell => cleanCellText(cell)).join(' ').toLowerCase();
          const rawAnubhavaLower = rawAnubhavaNature.toLowerCase();
          const rawNatureLower = [rawLandNature, colNatureBroadIdx !== -1 ? cleanCellText(row[colNatureBroadIdx]) : '', colNatureSubIdx !== -1 ? cleanCellText(row[colNatureSubIdx]) : ''].join(' ').toLowerCase();

          const isAssignedFreehold = 
            rawAnubhavaLower.includes('assigned land made freehold') ||
            rawAnubhavaLower.includes('assigned land made free hold') ||
            rawNatureLower.includes('assigned land made freehold') ||
            rawNatureLower.includes('assigned land made free hold') ||
            fullRowText.includes('assigned land made freehold') ||
            fullRowText.includes('assigned land made free hold') ||
            (rawAnubhavaLower.includes('assigned') && (rawAnubhavaLower.includes('freehold') || rawAnubhavaLower.includes('free hold'))) ||
            (rawNatureLower.includes('assigned') && (rawNatureLower.includes('freehold') || rawNatureLower.includes('free hold')));

          const isFreeholdInam = !isAssignedFreehold && (
            rawAnubhavaLower.includes('village service inam made freehold') ||
            rawAnubhavaLower.includes('village service inam made free hold') ||
            rawAnubhavaLower.includes('village service inam') ||
            rawNatureLower.includes('village service inam made freehold') ||
            rawNatureLower.includes('village service inam made free hold') ||
            rawNatureLower.includes('village service inam') ||
            fullRowText.includes('village service inam made freehold') ||
            fullRowText.includes('village service inam made free hold') ||
            fullRowText.includes('freehold in 2023') ||
            fullRowText.includes('free hold in 2023') ||
            rawAnubhavaLower.includes('freehold') ||
            rawAnubhavaLower.includes('free hold')
          );

          // Extract raw subdivision early so we can check if it embeds the survey number
          let rawSubdiv = (colSubdivIdx !== -1 && colSubdivIdx !== colSurveyIdx && row[colSubdivIdx]) ? cleanCellText(row[colSubdivIdx]) : '';

          // Prefill Survey No from cell content or embedded in subdivision
          let surveyNo = rawSurveyNo;
          let subdivNo = rawSubdiv;

          // If rawSubdiv contains an embedded survey number prefix, e.g. "449/1A10" or "449-1A10"
          if (subdivNo && (subdivNo.includes('/') || subdivNo.includes('-') || subdivNo.includes('_'))) {
            const delimMatch = subdivNo.match(/[\/\-_]/);
            if (delimMatch) {
              const delim = delimMatch[0];
              const parts = subdivNo.split(delim);
              const prefix = parts[0].trim();
              const suffix = parts.slice(1).join(delim).trim();
              const prefixNum = prefix.replace(/[^\d]/g, '');
              if (prefixNum && !isInvalidOrSystemSurveyNo(prefixNum)) {
                // The true survey number is encoded in the subdivision column (e.g. 449 from 449/1A10)
                surveyNo = prefixNum;
                subdivNo = suffix;
              }
            }
          } else if (surveyNo && (surveyNo.includes('/') || surveyNo.includes('-') || surveyNo.includes('_'))) {
            const delimMatch = surveyNo.match(/[\/\-_]/);
            if (delimMatch) {
              const delim = delimMatch[0];
              const parts = surveyNo.split(delim);
              const prefix = parts[0].trim();
              const suffix = parts.slice(1).join(delim).trim();
              const prefixNum = prefix.replace(/[^\d]/g, '');
              if (prefixNum && !isInvalidOrSystemSurveyNo(prefixNum)) {
                surveyNo = prefixNum;
                if (!subdivNo) subdivNo = suffix;
              }
            }
          }

          // If surveyNo is missing/blank or system ID, fallback to lastSurveyNo only if valid
          if (isInvalidOrSystemSurveyNo(surveyNo)) {
            if (lastSurveyNo && !isInvalidOrSystemSurveyNo(lastSurveyNo)) {
              surveyNo = lastSurveyNo;
            } else {
              surveyNo = '';
            }
          }

          // If survey number changes, reset lastLandNature so Freehold does not bleed into other surveys!
          if (surveyNo && lastSurveyNo && surveyNo !== lastSurveyNo) {
            lastLandNature = '';
          }
          if (surveyNo && !isInvalidOrSystemSurveyNo(surveyNo)) {
            lastSurveyNo = surveyNo;
          }

          // Prefill Land Nature from above cell content if blank, or classify as Assigned/Inam FreeHold
          let landNature = rawLandNature;
          let calculatedBroad = colNatureBroadIdx !== -1 && row[colNatureBroadIdx] !== undefined ? String(row[colNatureBroadIdx] || '').trim() : '';
          let calculatedSub = colNatureSubIdx !== -1 && row[colNatureSubIdx] !== undefined ? String(row[colNatureSubIdx] || '').trim() : '';

          if (isAssignedFreehold) {
            landNature = 'Govt Land Alloted, Assigned land made free hold in 2023';
            calculatedBroad = 'Govt Land Alloted';
            calculatedSub = 'Assigned land made free hold in 2023';
            lastLandNature = landNature;
          } else if (isFreeholdInam) {
            landNature = 'Service Inam,Village service Inam made freehold in 2023';
            calculatedBroad = 'Service Inam';
            calculatedSub = 'Village service Inam made freehold in 2023';
            lastLandNature = landNature;
          } else if (!landNature && lastLandNature) {
            // Only carry over merged land nature if strictly within the same survey number!
            if (surveyNo && lastSurveyNo && surveyNo === lastSurveyNo) {
              landNature = lastLandNature;
            } else {
              landNature = derivedSource === 'DLR' ? 'Patta Land' : 'Patta';
            }
          } else if (landNature) {
            lastLandNature = landNature;
          } else if (!landNature) {
            landNature = derivedSource === 'DLR' ? 'Patta Land' : 'Patta';
          }

          // Skip records that are totally empty or dummy zero-extent header rows
          if (!surveyNo && !khataNo && !pattadarName && extent === 0 && !lpmNo && !rawStatus && !rawRemarks) continue;
          if (extent === 0 && (!pattadarExtent || pattadarExtent === 0) && (!lpmNoExtent || lpmNoExtent === 0)) {
            if ((!rawSurveyNo || rawSurveyNo === '---' || rawSurveyNo === '0' || isInvalidOrSystemSurveyNo(rawSurveyNo)) && (!lpmNo || lpmNo === '---' || lpmNo === '0')) {
              continue;
            }
          }
          if (extent === 0 && (!surveyNo || surveyNo === '---' || surveyNo === '0') && (!lpmNo || lpmNo === '---' || lpmNo === '0') && !rawStatus && !rawRemarks) continue;

          // Split merged Pattadar Name & Relation Name if formatted as "Name (Relation)" or "Name / Relation"
          if (!relationName && pattadarName.includes('(') && pattadarName.includes(')')) {
            const match = pattadarName.match(/^(.*?)\((.*?)\)$/);
            if (match) {
              pattadarName = match[1].trim();
              relationName = match[2].trim();
            }
          } else if (!relationName && pattadarName.includes('/')) {
            const parts = pattadarName.split('/');
            pattadarName = parts[0].trim();
            relationName = parts[1].trim();
          }

          // Split merged Khata & Aadhaar if formatted as multi-line or "Khata / Aadhaar" or parentheses/hyphen
          if (khataNo && khataNo !== '---') {
            let splitKhata = khataNo;
            let splitAadhaar = '';

            if (khataNo.includes('\n')) {
              const lines = khataNo.split('\n').map(l => l.trim()).filter(Boolean);
              splitKhata = lines[0];
              splitAadhaar = lines.slice(1).join(' ').trim();
            } else if (khataNo.includes('/')) {
              const parts = khataNo.split('/');
              splitKhata = parts[0].trim();
              splitAadhaar = parts.slice(1).join('/').trim();
            } else if (khataNo.includes('(') && khataNo.includes(')')) {
              const match = khataNo.match(/^(.*?)\((.*?)\)$/);
              if (match) {
                splitKhata = match[1].trim();
                splitAadhaar = match[2].trim();
              }
            } else if (khataNo.includes(' - ')) {
              const parts = khataNo.split(' - ');
              splitKhata = parts[0].trim();
              splitAadhaar = parts[1].trim();
            } else if (khataNo.includes(',') && !khataNo.startsWith('0,')) {
              const parts = khataNo.split(',');
              splitKhata = parts[0].trim();
              splitAadhaar = parts.slice(1).join(',').trim();
            } else {
              // Space separated e.g. "123 892213244531" or "123 8922 1324 4531"
              const parts = khataNo.split(/\s+/);
              if (parts.length >= 2) {
                const digitsInRest = parts.slice(1).join('').replace(/[^\d]/g, '');
                if (digitsInRest.length === 12 || digitsInRest.length >= 8) {
                  splitKhata = parts[0];
                  splitAadhaar = parts.slice(1).join(' ');
                }
              }
            }

            // Strip trailing decimal zeroes if present e.g. "123.0" -> "123"
            if (splitKhata.includes('.')) {
              splitKhata = splitKhata.split('.')[0];
            }

            khataNo = splitKhata || khataNo;

            if (splitAadhaar && (!aadhaar || aadhaar === '---' || aadhaar === '')) {
              aadhaar = splitAadhaar;
            }
          }

          // Split Subdivision No from Survey Number (equivalent to Stage 1 Clean)
          let cleanSurvey = surveyNo;

          // If subdivNo contains an embedded survey number e.g. "449/1A10", "449-1A10"
          if (subdivNo && (subdivNo.includes('/') || subdivNo.includes('-') || subdivNo.includes('_'))) {
            const delimMatch = subdivNo.match(/[\/\-_]/);
            if (delimMatch) {
              const delim = delimMatch[0];
              const parts = subdivNo.split(delim);
              const prefix = parts[0].trim();
              const suffix = parts.slice(1).join(delim).trim();
              const prefixNum = prefix.replace(/[^\d]/g, '');
              if (prefixNum && !isInvalidOrSystemSurveyNo(prefixNum)) {
                cleanSurvey = prefixNum;
                subdivNo = suffix;
              }
            }
          }

          // If subdivNo still begins with cleanSurvey (e.g. cleanSurvey is "449" and subdivNo is "449 1A10" or "449/1A10")
          if (cleanSurvey && subdivNo && subdivNo.startsWith(cleanSurvey)) {
            const remainder = subdivNo.slice(cleanSurvey.length).replace(/^[\/\-_\s]+/, '').trim();
            if (remainder) subdivNo = remainder;
          }

          // Strip alphabets/text in between survey number / sub division numbers if pure numeric base exists
          const numOnly = cleanSurvey.replace(/[^\d]/g, '');
          if (numOnly && !isInvalidOrSystemSurveyNo(numOnly)) {
            cleanSurvey = numOnly;
          }

          // Final safeguard against system keys or invalid survey numbers
          if (isInvalidOrSystemSurveyNo(cleanSurvey)) {
            if (lastSurveyNo && !isInvalidOrSystemSurveyNo(lastSurveyNo)) {
              cleanSurvey = lastSurveyNo;
            } else {
              cleanSurvey = '---';
            }
          } else {
            lastSurveyNo = cleanSurvey;
          }

          const parsedSNo = (colSlNoIdx !== -1 && row[colSlNoIdx] !== undefined && row[colSlNoIdx] !== null && String(row[colSlNoIdx]).trim() !== '')
            ? cleanCellText(row[colSlNoIdx])
            : (row[0] !== undefined && row[0] !== null && !isNaN(Number(row[0])) ? cleanCellText(row[0]) : (r - headerRowIndex));
          const parsedChaltaNo = colChaltaIdx !== -1 && row[colChaltaIdx] ? cleanCellText(row[colChaltaIdx]) : '';

          records.push({
            id: `${derivedSource.toLowerCase()}_row_${r}_${sheetName}`,
            sNo: parsedSNo,
            chaltaNo: parsedChaltaNo,
            lpmNo,
            surveyNo: cleanSurvey,
            subdivNo,
            khataNo: khataNo || '---',
            pattadarName,
            relationName,
            aadhaar,
            mobile,
            landNature,
            landNatureBroad: calculatedBroad || (colNatureBroadIdx !== -1 && row[colNatureBroadIdx] !== undefined ? String(row[colNatureBroadIdx] || '').trim() : (derivedSource === 'DLR' ? '' : landNature)),
            landNatureSub: calculatedSub || (colNatureSubIdx !== -1 && row[colNatureSubIdx] !== undefined ? String(row[colNatureSubIdx] || '').trim() : (derivedSource === 'DLR' ? '' : landNature)),
            landClassification,
            landClassificationBroad: colClassBroadIdx !== -1 && row[colClassBroadIdx] !== undefined ? String(row[colClassBroadIdx] || '').trim() : (derivedSource === 'DLR' ? '' : landClassification),
            landClassificationSub: colClassSubIdx !== -1 && row[colClassSubIdx] !== undefined ? String(row[colClassSubIdx] || '').trim() : (derivedSource === 'DLR' ? '' : landClassification),
            anubhavaNature: rawAnubhavaNature || (isAssignedFreehold ? 'Assigned land made free hold in 2023' : isFreeholdInam ? 'Village service Inam made freehold in 2023' : ''),
            extent,
            lpmNoExtent,
            pattadarExtent,
            rsrExtent,
            isDlr: derivedSource === 'DLR',
            jointCultivator,
            landUse,
            titleConfirmation,
            source: derivedSource,
            status: rawStatus,
            remarks: rawRemarks
          });
        }
      });

      resolve(records);
    } catch (error) {
      reject(error);
    }
  });
}

/**
 * Downloads a list of Reconciled Records as a CSV or Excel-compatible format.
 */
export function exportToCSV(data: any[], fileName: string) {
  if (data.length === 0) return;

  const headers = Object.keys(data[0]).filter(k => !k.startsWith('_'));
  const csvRows = [headers.join(',')];

  data.forEach(row => {
    const values = headers.map(header => {
      const val = row[header];
      const escaped = String(val === null || val === undefined ? '' : val)
        .replace(/"/g, '""')
        .trim();
      return `"${escaped}"`;
    });
    csvRows.push(values.join(','));
  });

  const blob = new Blob(['\uFEFF' + csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `${fileName}.csv`);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Calculates optimal column widths for Excel sheets, ensuring proper readability
 * without clipped text or numeric "###" overflow.
 */
function calculateColumnWidths(data: any[], headers?: string[]): { wch: number }[] {
  if (!data || data.length === 0) return [];

  const allHeaders = headers && headers.length > 0 
    ? headers 
    : Object.keys(data[0] || {}).filter(k => !k.startsWith('_'));
  
  if (allHeaders.length === 0) return [];

  // Minimum column width based on field context
  const getMinColWidth = (header: string): number => {
    const h = header.toLowerCase();
    if (h.includes('pattadar') || h.includes('enjoyer') || h.includes('owner') || h.includes('name')) return 26;
    if (h.includes('description') || h.includes('remedy') || h.includes('explanation') || h.includes('source') || h.includes('remarks')) return 36;
    if (h.includes('broad') || h.includes('sub-category') || h.includes('nature') || h.includes('classification')) return 22;
    if (h.includes('aadhaar') || h.includes('mobile') || h.includes('address') || h.includes('relation')) return 22;
    if (h.includes('survey') || h.includes('sy.no') || h.includes('lpm') || h.includes('khata')) return 16;
    if (h.includes('extent') || h.includes('acreage') || h.includes('variance') || h.includes('sum') || h.includes('variation') || h.includes('total')) return 16;
    if (h.includes('status') || h.includes('rule') || h.includes('joint') || h.includes('context')) return 18;
    return 14;
  };

  const widths: number[] = allHeaders.map(h => Math.max(h.length, getMinColWidth(h)));

  // Sample rows (up to 150 rows per sheet for high speed and accuracy)
  const sampleSize = Math.min(data.length, 150);
  for (let r = 0; r < sampleSize; r++) {
    const row = data[r];
    if (!row) continue;
    allHeaders.forEach((h, colIdx) => {
      const val = row[h];
      if (val !== undefined && val !== null) {
        let str = String(val);
        // If formula cell with precomputed value format '=...||value'
        if (str.includes('||')) {
          str = str.split('||')[1] || '';
        }
        const len = str.length;
        if (len > widths[colIdx]) {
          widths[colIdx] = len;
        }
      }
    });
  }

  // Final column width formatting: minimum 14, padded +4, capped at 65
  return widths.map(w => ({
    wch: Math.min(Math.max(w + 4, 14), 65)
  }));
}

/**
 * Generates an Excel (.xlsx) file Blob containing multiple sheets with auto-fitted columns and formula parsing.
 */
export async function generateMultiSheetWorkbookBlob(
  sheets: { 
    name: string; 
    headers?: string[]; 
    data: any[];
    title?: string;
    subtitle?: string;
    columnNumbers?: (number | string)[];
    excelSheetName?: string;
    /** Cell highlights keyed `${dataRowIndex}|${header}` (one cell) or `${dataRowIndex}|*` (whole row) -> '#rrggbb' */
    highlights?: Record<string, string>;
    /** Add Excel filter drop-downs on the header row (default true) */
    autoFilter?: boolean;
  }[]
): Promise<Blob> {
  if (!sheets || sheets.length === 0) {
    return new Blob([], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  // Yield to main thread briefly to allow UI spinners / status updates to render
  await new Promise(resolve => setTimeout(resolve, 50));

  const workbook = XLSX.utils.book_new();
  const usedNames = new Set<string>();
  // Highlighted cells per sheet (in the order sheets are appended) - applied as real Excel fills after writing
  const styledCells: { r: number; c: number; color: string }[][] = [];

  sheets.forEach((sh, idx) => {
    // Clean sheet name to be under 31 characters, remove illegal characters, and ensure uniqueness
    const preferredName = sh.excelSheetName || sh.name;
    let cleanName = (preferredName || `Sheet_${idx + 1}`)
      .replace(/[\\*?:/[\]]/g, ' ')
      .trim();

    if (cleanName.length > 31) {
      cleanName = cleanName.substring(0, 31).trim();
    }
    if (!cleanName) {
      cleanName = `Sheet_${idx + 1}`;
    }

    if (usedNames.has(cleanName.toLowerCase())) {
      let suffix = 2;
      let candidate = cleanName;
      while (usedNames.has(candidate.toLowerCase())) {
        const suffixStr = `_${suffix}`;
        const baseLen = 31 - suffixStr.length;
        candidate = `${cleanName.substring(0, baseLen)}${suffixStr}`;
        suffix++;
      }
      cleanName = candidate;
    }
    usedNames.add(cleanName.toLowerCase());

    const cleanData = sh.data.map(row => {
      const cleaned: Record<string, any> = {};
      for (const k in row) {
        if (!k.startsWith('_')) {
          cleaned[k] = row[k];
        }
      }
      return cleaned;
    });

    let worksheet: XLSX.WorkSheet;

    if (sh.title) {
      const headers = sh.headers && sh.headers.length > 0 
        ? sh.headers 
        : (cleanData.length > 0 ? Object.keys(cleanData[0]) : []);
      const aoa: any[][] = [];
      aoa.push([sh.title]);
      if (sh.subtitle) {
        aoa.push([sh.subtitle]);
      }
      aoa.push(headers);
      if (sh.columnNumbers && sh.columnNumbers.length > 0) {
        aoa.push(sh.columnNumbers);
      }
      cleanData.forEach(row => {
        const rowArr = headers.map(h => (row[h] !== undefined && row[h] !== null ? row[h] : ''));
        aoa.push(rowArr);
      });

      worksheet = XLSX.utils.aoa_to_sheet(aoa);

      const merges: XLSX.Range[] = [
        { s: { r: 0, c: 0 }, e: { r: 0, c: Math.max(0, headers.length - 1) } }
      ];
      if (sh.subtitle) {
        merges.push({ s: { r: 1, c: 0 }, e: { r: 1, c: Math.max(0, headers.length - 1) } });
      }
      worksheet['!merges'] = merges;
    } else {
      worksheet = XLSX.utils.json_to_sheet(cleanData);
    }

    // Auto-fit and expand column widths for clear visibility in Excel
    const colWidths = calculateColumnWidths(cleanData, sh.headers);
    if (colWidths.length > 0) {
      worksheet['!cols'] = colWidths;
    }

    // Header row position and data start row (0-based) for this sheet layout
    const hdrList = sh.headers && sh.headers.length > 0 ? sh.headers : (cleanData.length > 0 ? Object.keys(cleanData[0]) : []);
    const headerRow = sh.title
      ? 1 + (sh.subtitle ? 1 : 0)
      : 0;
    const dataStartRow = headerRow + 1 + (sh.title && sh.columnNumbers && sh.columnNumbers.length > 0 ? 1 : 0);

    // Excel filter drop-downs on every column of the header row
    if (sh.autoFilter !== false && hdrList.length > 0 && cleanData.length > 0) {
      worksheet['!autoFilter'] = {
        ref: XLSX.utils.encode_range({ s: { r: headerRow, c: 0 }, e: { r: dataStartRow + cleanData.length - 1, c: hdrList.length - 1 } })
      };
    }

    // Collect highlights; make sure the target cells exist so they can carry a fill
    const cellsForSheet: { r: number; c: number; color: string }[] = [];
    if (sh.highlights) {
      const colIndex = new Map<string, number>();
      hdrList.forEach((h, i) => colIndex.set(h, i));
      for (const key of Object.keys(sh.highlights)) {
        const sep = key.indexOf('|');
        if (sep < 0) continue;
        const rowIdx = Number(key.slice(0, sep));
        const col = key.slice(sep + 1);
        const color = sh.highlights[key];
        if (!Number.isInteger(rowIdx) || rowIdx < 0 || rowIdx >= cleanData.length || !/^#[0-9a-fA-F]{6}$/.test(color)) continue;
        const targets = col === '*' ? hdrList.map((_, i) => i) : (colIndex.has(col) ? [colIndex.get(col)!] : []);
        for (const c of targets) cellsForSheet.push({ r: dataStartRow + rowIdx, c, color: color.slice(1).toUpperCase() });
      }
      for (const cell of cellsForSheet) {
        const addr = XLSX.utils.encode_cell({ r: cell.r, c: cell.c });
        if (!worksheet[addr]) worksheet[addr] = { t: 's', v: '' };
      }
      if (cellsForSheet.length > 0) {
        const range = XLSX.utils.decode_range(worksheet['!ref'] || 'A1');
        for (const cell of cellsForSheet) {
          if (cell.r > range.e.r) range.e.r = cell.r;
          if (cell.c > range.e.c) range.e.c = cell.c;
        }
        worksheet['!ref'] = XLSX.utils.encode_range(range);
      }
    }
    styledCells.push(cellsForSheet);

    // Post-process the worksheet cells to detect and format live Excel formulas (O(cells))
    const cellKeys = Object.keys(worksheet);
    for (let i = 0; i < cellKeys.length; i++) {
      const cellAddress = cellKeys[i];
      if (cellAddress.startsWith('!')) continue;
      const cell = worksheet[cellAddress];
      if (cell && typeof cell.v === 'string' && cell.v.startsWith('=')) {
        const rawStr = cell.v;
        if (rawStr.includes('||')) {
          const parts = rawStr.split('||');
          const formulaStr = parts[0].substring(1); // strip leading '='
          const precomputedVal = parts[1];

          cell.f = formulaStr;
          if (precomputedVal === '') {
            cell.v = '';
            cell.t = 's';
          } else if (!isNaN(Number(precomputedVal)) && precomputedVal !== 'TRUE' && precomputedVal !== 'FALSE') {
            cell.v = parseFloat(precomputedVal);
            cell.t = 'n';
          } else if (precomputedVal === 'TRUE' || precomputedVal === 'FALSE') {
            cell.v = precomputedVal === 'TRUE';
            cell.t = 'b';
          } else {
            cell.v = precomputedVal;
            cell.t = 's';
          }
        } else {
          cell.f = rawStr.substring(1);
          delete cell.v;
        }
      }
    }

    XLSX.utils.book_append_sheet(workbook, worksheet, cleanName);
  });

  // Yield before binary encoding
  await new Promise(resolve => setTimeout(resolve, 20));

  // Write workbook to array buffer
  const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  let finalBuffer: ArrayBuffer | Uint8Array = excelBuffer;
  if (styledCells.some(list => list.length > 0)) {
    try {
      finalBuffer = await applyCellFills(excelBuffer as ArrayBuffer, styledCells);
    } catch (err) {
      console.error('Could not apply highlights to the workbook, exporting without them:', err);
    }
  }
  return new Blob([finalBuffer as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/**
 * Writes real Excel background fills (survive opening in Excel / LibreOffice / Google Sheets).
 * The community SheetJS build cannot write cell styles, so the .xlsx package is patched directly:
 * new <fill> + <xf> entries are added to xl/styles.xml and the highlighted cells get the matching s="" index.
 */
export async function applyCellFills(
  buffer: ArrayBuffer | Uint8Array,
  perSheet: { r: number; c: number; color: string }[][]
): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(buffer);
  const stylesFile = zip.file('xl/styles.xml');
  if (!stylesFile) throw new Error('styles.xml not found');
  let styles = await stylesFile.async('string');

  // Distinct colours -> fill + xf indexes
  const colors = Array.from(new Set(perSheet.flat().map(c => c.color)));
  const fillsMatch = styles.match(/<fills[^>]*count="(\d+)"[^>]*>/);
  const xfsMatch = styles.match(/<cellXfs[^>]*count="(\d+)"[^>]*>/);
  if (!fillsMatch || !xfsMatch) throw new Error('unexpected styles.xml layout');
  const baseFill = parseInt(fillsMatch[1], 10);
  const baseXf = parseInt(xfsMatch[1], 10);
  const fillXml = colors.map(c => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>`).join('');
  const xfXml = colors.map((_, i) => `<xf numFmtId="0" fontId="0" fillId="${baseFill + i}" borderId="0" xfId="0" applyFill="1"/>`).join('');
  styles = styles
    .replace(/(<fills[^>]*count=")\d+("[^>]*>)/, `$1${baseFill + colors.length}$2`)
    .replace('</fills>', fillXml + '</fills>')
    .replace(/(<cellXfs[^>]*count=")\d+("[^>]*>)/, `$1${baseXf + colors.length}$2`)
    .replace('</cellXfs>', xfXml + '</cellXfs>');
  zip.file('xl/styles.xml', styles);
  const xfIndex = new Map(colors.map((c, i) => [c, baseXf + i]));

  for (let i = 0; i < perSheet.length; i++) {
    const cells = perSheet[i];
    if (cells.length === 0) continue;
    const path = `xl/worksheets/sheet${i + 1}.xml`;
    const f = zip.file(path);
    if (!f) continue;
    let xml = await f.async('string');
    const want = new Map<string, number>();
    for (const cell of cells) want.set(XLSX.utils.encode_cell({ r: cell.r, c: cell.c }), xfIndex.get(cell.color)!);
    xml = xml.replace(/<c r="([A-Z]+\d+)"([^>]*?)(\/?)>/g, (m, addr: string, attrs: string, selfClose: string) => {
      const sIdx = want.get(addr);
      if (sIdx === undefined) return m;
      const cleaned = attrs.replace(/\s+s="\d+"/, '');
      return `<c r="${addr}"${cleaned} s="${sIdx}"${selfClose}>`;
    });
    zip.file(path, xml);
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/**
 * Exports multiple sheets of data into a single Excel (.xlsx) file with auto-fitted columns.
 */
export async function exportMultiSheetWorkbook(
  sheets: { 
    name: string; 
    headers?: string[]; 
    data: any[];
    title?: string;
    subtitle?: string;
    columnNumbers?: (number | string)[];
    excelSheetName?: string;
    highlights?: Record<string, string>;
    autoFilter?: boolean;
  }[],
  fileName: string = 'Multi_Sheet_Export.xlsx'
): Promise<Blob> {
  const blob = await generateMultiSheetWorkbookBlob(sheets);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  const safeFileName = fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`;
  link.setAttribute('download', safeFileName);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return blob;
}


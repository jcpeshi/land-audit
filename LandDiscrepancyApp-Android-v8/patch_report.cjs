const fs = require('fs');

const file = 'src/utils/reportGenerator.ts';
let code = fs.readFileSync(file, 'utf8');

const targetFunctionStr = `export function generateKhataWiseComparisonData(records: LandRecord[]): any[] {`;

const newFunction = `
export function generateFreeholdDetailedReportData(records: LandRecord[]): any[] {
  const freeholdRaw = records.filter(r => {
    if (!r.landNature) return false;
    const s = String(r.landNature).toLowerCase().replace(/[\\s,.-]+/g, '');
    if (s.includes('inam') && s.includes('free')) return true;
    if (s.includes('assigned') && s.includes('free')) return true;
    return false;
  });

  const bySurvey: Record<string, { adangal: LandRecord[], dlr: LandRecord[] }> = {};
  
  freeholdRaw.forEach(r => {
    const sy = r.surveyNo || 'Unknown';
    if (!bySurvey[sy]) bySurvey[sy] = { adangal: [], dlr: [] };
    if (r.isDlr) bySurvey[sy].dlr.push(r);
    else bySurvey[sy].adangal.push(r);
  });
  
  const sortedSurveys = Object.keys(bySurvey).sort((a, b) => parseNumSafe(a) - parseNumSafe(b));
  
  const result: any[] = [];
  let siNo = 1;
  
  for (const sy of sortedSurveys) {
    const { adangal, dlr } = bySurvey[sy];
    const totalAdangalExtent = adangal.reduce((sum, r) => sum + (r.extent || 0), 0);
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
        const s = String(r.landNature).toLowerCase().replace(/[\\s,.-]+/g, '');
        if (s.includes('inam') && s.includes('free')) return 'Village Service Inam made FreeHold in 2023';
        if (s.includes('assigned') && s.includes('free')) return 'Assigned Land Made Freehold in 2023';
        return r.landNature;
      }))).join(', ');
      
      const lpms = Array.from(new Set(kDlr.map(r => r.lpmNo).filter(Boolean))).join(', ');
      const lpmExtent = kDlr.reduce((sum, r) => sum + (r.extent || 0), 0);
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
        'Survey No': isFirstSurveyRow ? \`'\${sy}'\` : '',
        'Total Extent': isFirstSurveyRow ? (Math.round(totalAdangalExtent * 1000) / 1000) : '',
        'Land Nature': isFirstSurveyRow ? commonLandNature : '',
        'KHATA NO.': khata || '---',
        'Pattadar Name/Relation name': pattadarNames || '---',
        'Enjoyment extent': Math.round(enjoymentExtent * 1000) / 1000,
        'Category': dlrCategories || '---',
        'LPM': lpms || '---',
        'LPM EXTENT': Math.round(lpmExtent * 1000) / 1000,
        'Nature of the land / Sub Nature': dlrLandNatures || '---',
        'Variation': variation === 0 ? '0' : (variation > 0 ? \`(+)\${(Math.round(variation * 1000) / 1000)}\` : \`(-)\${(Math.round(Math.abs(variation) * 1000) / 1000)}\`),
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
        'LPM EXTENT': Math.round(surveyTotalLpm * 1000) / 1000,
        'Nature of the land / Sub Nature': '',
        'Variation': surveyTotalVariation === 0 ? '0' : (surveyTotalVariation > 0 ? \`(+)\${(Math.round(surveyTotalVariation * 1000) / 1000)}\` : \`(-)\${(Math.round(Math.abs(surveyTotalVariation) * 1000) / 1000)}\`),
        'REMARKS': ''
      });
    }
    siNo++;
  }
  return result;
}
`;

code = code.replace(targetFunctionStr, newFunction + '\n' + targetFunctionStr);

const oldGenKhataStr = `  // 04. Khata Wise Extent Comparison (Old Adangal vs DLR) (Sorted by Khata No)
  const khataComparisonData = generateKhataWiseComparisonData(records).sort((a, b) => {
    return parseNumSafe(a['Khata No']) - parseNumSafe(b['Khata No']);
  });
  addSheet(
    'S04_KHATA_EXTENT_COMPARISON',
    '04. Khata Wise Extent Comparison',
    'Khata-wise comparative acreage audit comparing Old Adangal / Webland enjoyer extents (అనుభవ విస్తీర్ణం) against DLR LPM extents with Land Nature (Broad Category), Land Nature (Sub Category), Land Classification, percentage of variation, and allowance remarks.',
    [
      'S No',
      'Khata No',
      'Pattadar Name (as per Webland)',
      'Pattadar Name (as per DLR)',
      'Webland Sy.No',
      'Webland Sub-Div',
      'Webland Extent',
      'Webland Classifi.',
      'Correlated LN',
      'DLR LPM',
      'DLR Sy.no',
      'DLR Extent',
      'Land Nature (Broad Category)',
      'Land Nature (Sub Category)',
      'DLR Classifi.',
      'Joint Cult.',
      'Variance (Ac)',
      'Percentage of Variation (%)',
      'Remarks'
    ],
    khataComparisonData
  );`;

const newGenKhataStr = `  // 04. Freehold Detailed Report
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
      'LPM EXTENT',
      'Nature of the land / Sub Nature',
      'Variation',
      'REMARKS'
    ],
    freeholdDetailedData
  );`;

code = code.replace(oldGenKhataStr, newGenKhataStr);

fs.writeFileSync(file, code);

const fs = require('fs');
const file = 'src/utils/reportGenerator.ts';
let code = fs.readFileSync(file, 'utf8');

const oldVroSheet = `    ['Rule ID', 'Rule Name', 'LPM No', 'Survey No', 'Khata No', 'Pattadar Name', 'Offending Value', 'Risk Severity', 'Detailed Description'],
    sortedViolations.map(v => ({
      'Rule ID': v.ruleId,
      'Rule Name': v.ruleName,
      'LPM No': v.lpmNo || '---',
      'Survey No': v.surveyNo || '---',
      'Khata No': v.khataNo || '---',
      'Pattadar Name': v.pattadarName || '---',
      'Offending Value': v.valueFound,
      'Risk Severity': v.severity.toUpperCase(),
      'Detailed Description': v.description
    }))`;

const newVroSheet = `    ['Rule ID', 'Rule Name', 'LPM No', 'Survey No', 'Khata No', 'Pattadar Name', 'Land Nature (Broad Category)', 'Land Nature (Sub Category)', 'Offending Value', 'Risk Severity', 'Detailed Description'],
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
    }))`;

code = code.replace(oldVroSheet, newVroSheet);

const oldRule14 = `'Land Nature (Broad category)': v.landNatureBroad || '---',`;
const newRule14 = `'Land Nature (Broad Category)': v.landNatureBroad || '---',`;
code = code.replace(oldRule14, newRule14);

const oldRule14Headers = `['LPM No', 'Survey No', 'Khata No', 'Pattadar Name', 'Land Nature (Broad category)', 'Land Nature (Sub Category)', 'Offending Value', 'Severity', 'Correction Remedy']`;
const newRule14Headers = `['LPM No', 'Survey No', 'Khata No', 'Pattadar Name', 'Land Nature (Broad Category)', 'Land Nature (Sub Category)', 'Offending Value', 'Severity', 'Correction Remedy']`;
code = code.replace(oldRule14Headers, newRule14Headers);
code = code.replace(oldRule14Headers, newRule14Headers); // there's a Rule 15 right below it that also needs it!

fs.writeFileSync(file, code);

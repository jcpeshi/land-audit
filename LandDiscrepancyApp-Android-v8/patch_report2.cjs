const fs = require('fs');
const file = 'src/utils/reportGenerator.ts';
let code = fs.readFileSync(file, 'utf8');

const helper = `\nconst parseNumSafe = (val: any): number => {
  if (val === undefined || val === null) return 0;
  const num = parseFloat(String(val).replace(/[^0-9.-]+/g, ''));
  return isNaN(num) ? 0 : num;
};\n`;

code = code.replace(`export function generateFreeholdDetailedReportData`, helper + `export function generateFreeholdDetailedReportData`);
fs.writeFileSync(file, code);

const fs = require('fs');
const file = 'src/utils/reportGenerator.ts';
let code = fs.readFileSync(file, 'utf8');

const oldLpmCalc = `      const lpms = Array.from(new Set(kDlr.map(r => r.lpmNo).filter(Boolean))).join(', ');
      const lpmExtent = kDlr.reduce((sum, r) => sum + (r.extent || 0), 0);`;

const newLpmCalc = `      const lpmsSet = new Set(kDlr.map(r => r.lpmNo).filter(Boolean));
      const lpms = Array.from(lpmsSet).join(', ');
      
      const uniqueLpms = new Set<string>();
      let lpmExtent = 0;
      for (const r of kDlr) {
        if (r.lpmNo && r.lpmNo.trim() !== '' && r.lpmNo.trim() !== '---') {
          if (!uniqueLpms.has(r.lpmNo)) {
            uniqueLpms.add(r.lpmNo);
            lpmExtent += (r.extent || 0);
          }
        } else {
          lpmExtent += (r.extent || 0);
        }
      }`;

code = code.replace(oldLpmCalc, newLpmCalc);

fs.writeFileSync(file, code);

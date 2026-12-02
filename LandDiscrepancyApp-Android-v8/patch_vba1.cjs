const fs = require('fs');
const file = 'src/utils/reconciler.ts';
let code = fs.readFileSync(file, 'utf8');

const oldVba1Def = `  const vba1Dict: Record<string, { 
    inamAd: number; 
    inamDlr: number; 
    inamLpms: Set<string>; 
    assAd: number; 
    assDlr: number; 
    assLpms: Set<string>; 
  }> = {};`;

const newVba1Def = `  const vba1Dict: Record<string, { 
    inamAd: number; 
    inamDlrLpms: Map<string, number>; 
    inamDlrNoLpm: number;
    assAd: number; 
    assDlrLpms: Map<string, number>;
    assDlrNoLpm: number;
  }> = {};`;

code = code.replace(oldVba1Def, newVba1Def);

const oldVba1Init = `vba1Dict[key] = { inamAd: 0, inamDlr: 0, inamLpms: new Set(), assAd: 0, assDlr: 0, assLpms: new Set() };`;
const newVba1Init = `vba1Dict[key] = { inamAd: 0, inamDlrLpms: new Map(), inamDlrNoLpm: 0, assAd: 0, assDlrLpms: new Map(), assDlrNoLpm: 0 };`;

code = code.replace(oldVba1Init, newVba1Init);

const oldVba1Loop = `    if (catType === 'INAM') {
      if (r.isDlr) vba1Dict[key].inamDlr += r.extent;
      else vba1Dict[key].inamAd += r.extent;
      if (lpmStr && lpmStr !== '---') vba1Dict[key].inamLpms.add(lpmStr);
    } else if (catType === 'ASSIGNED') {
      if (r.isDlr) vba1Dict[key].assDlr += r.extent;
      else vba1Dict[key].assAd += r.extent;
      if (lpmStr && lpmStr !== '---') vba1Dict[key].assLpms.add(lpmStr);
    }`;

const newVba1Loop = `    const hasLpm = lpmStr && lpmStr !== '---';
    if (catType === 'INAM') {
      if (r.isDlr) {
        if (hasLpm) vba1Dict[key].inamDlrLpms.set(lpmStr, r.extent);
        else vba1Dict[key].inamDlrNoLpm += r.extent;
      } else {
        vba1Dict[key].inamAd += r.extent;
      }
    } else if (catType === 'ASSIGNED') {
      if (r.isDlr) {
        if (hasLpm) vba1Dict[key].assDlrLpms.set(lpmStr, r.extent);
        else vba1Dict[key].assDlrNoLpm += r.extent;
      } else {
        vba1Dict[key].assAd += r.extent;
      }
    }`;

code = code.replace(oldVba1Loop, newVba1Loop);

const oldInamCalc = `    // Inam
    if (val.inamAd !== 0 || val.inamDlr !== 0) {
      const adSum = Math.round(val.inamAd * 1000) / 1000;
      const dlrSum = Math.round(val.inamDlr * 1000) / 1000;`;

const newInamCalc = `    // Inam
    const inamDlrTotal = Array.from(val.inamDlrLpms.values()).reduce((sum, ext) => sum + ext, 0) + val.inamDlrNoLpm;
    if (val.inamAd !== 0 || inamDlrTotal !== 0) {
      const adSum = Math.round(val.inamAd * 1000) / 1000;
      const dlrSum = Math.round(inamDlrTotal * 1000) / 1000;`;

code = code.replace(oldInamCalc, newInamCalc);

const oldInamLpm = `const lpmNoJoined = Array.from(val.inamLpms).sort((a, b) => (parseInt(a) || 0) - (parseInt(b) || 0)).join(', ') || '---';`;
const newInamLpm = `const lpmNoJoined = Array.from(val.inamDlrLpms.keys()).sort((a, b) => (parseInt(a) || 0) - (parseInt(b) || 0)).join(', ') || '---';`;
code = code.replace(oldInamLpm, newInamLpm);

const oldAssCalc = `    // Assigned
    if (val.assAd !== 0 || val.assDlr !== 0) {
      const adSum = Math.round(val.assAd * 1000) / 1000;
      const dlrSum = Math.round(val.assDlr * 1000) / 1000;`;

const newAssCalc = `    // Assigned
    const assDlrTotal = Array.from(val.assDlrLpms.values()).reduce((sum, ext) => sum + ext, 0) + val.assDlrNoLpm;
    if (val.assAd !== 0 || assDlrTotal !== 0) {
      const adSum = Math.round(val.assAd * 1000) / 1000;
      const dlrSum = Math.round(assDlrTotal * 1000) / 1000;`;

code = code.replace(oldAssCalc, newAssCalc);

const oldAssLpm = `const lpmNoJoined = Array.from(val.assLpms).sort((a, b) => (parseInt(a) || 0) - (parseInt(b) || 0)).join(', ') || '---';`;
const newAssLpm = `const lpmNoJoined = Array.from(val.assDlrLpms.keys()).sort((a, b) => (parseInt(a) || 0) - (parseInt(b) || 0)).join(', ') || '---';`;
code = code.replace(oldAssLpm, newAssLpm);

fs.writeFileSync(file, code);

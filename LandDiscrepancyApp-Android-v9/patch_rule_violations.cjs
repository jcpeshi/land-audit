const fs = require('fs');
const file = 'src/components/RuleViolations.tsx';
let code = fs.readFileSync(file, 'utf8');

const oldTableHead = `            <tr className="bg-slate-800 text-white text-[11px] font-bold uppercase tracking-wider">
              <th className="py-3 px-4 rounded-tl-xl">LPM / Sy. No</th>
              <th className="py-3 px-4">Khata</th>
              <th className="py-3 px-4">Pattadar Name</th>
              <th className="py-3 px-4">Rule Violated</th>
              <th className="py-3 px-4">Offending Value</th>
              <th className="py-3 px-4 rounded-tr-xl">Detailed Impact / Remediation</th>
            </tr>`;

const newTableHead = `            <tr className="bg-slate-800 text-white text-[11px] font-bold uppercase tracking-wider">
              <th className="py-3 px-4 rounded-tl-xl">LPM / Sy. No</th>
              <th className="py-3 px-4">Khata</th>
              <th className="py-3 px-4">Pattadar Name</th>
              <th className="py-3 px-4">Broad Category</th>
              <th className="py-3 px-4">Sub Category</th>
              <th className="py-3 px-4">Rule Violated</th>
              <th className="py-3 px-4">Offending Value</th>
              <th className="py-3 px-4 rounded-tr-xl">Detailed Impact / Remediation</th>
            </tr>`;

code = code.replace(oldTableHead, newTableHead);

const oldTableRow = `                <tr key={\`\${v.ruleId}-\${i}\`} className="hover:bg-slate-50 transition">
                  <td className="py-3.5 px-4 font-mono font-semibold">
                    {v.lpmNo ? \`LPM \${v.lpmNo}\` : ''} {v.surveyNo ? \`(Sy. \${v.surveyNo})\` : '---'}
                  </td>
                  <td className="py-3.5 px-4">{v.khataNo || '---'}</td>
                  <td className="py-3.5 px-4 font-medium text-slate-800">{v.pattadarName || '---'}</td>
                  <td className="py-3.5 px-4 text-slate-600 font-semibold">{v.ruleName}</td>
                  <td className="py-3.5 px-4 font-mono text-red-600 bg-red-50/30 px-2 py-0.5 rounded max-w-xs truncate">{v.valueFound}</td>
                  <td className="py-3.5 px-4 text-slate-500 max-w-sm" title={v.description}>{v.description}</td>
                </tr>`;

const newTableRow = `                <tr key={\`\${v.ruleId}-\${i}\`} className="hover:bg-slate-50 transition">
                  <td className="py-3.5 px-4 font-mono font-semibold">
                    {v.lpmNo ? \`LPM \${v.lpmNo}\` : ''} {v.surveyNo ? \`(Sy. \${v.surveyNo})\` : '---'}
                  </td>
                  <td className="py-3.5 px-4">{v.khataNo || '---'}</td>
                  <td className="py-3.5 px-4 font-medium text-slate-800">{v.pattadarName || '---'}</td>
                  <td className="py-3.5 px-4 text-slate-600">{v.landNatureBroad || '---'}</td>
                  <td className="py-3.5 px-4 text-slate-600">{v.landNatureSub || '---'}</td>
                  <td className="py-3.5 px-4 text-slate-600 font-semibold">{v.ruleName}</td>
                  <td className="py-3.5 px-4 font-mono text-red-600 bg-red-50/30 px-2 py-0.5 rounded max-w-xs truncate">{v.valueFound}</td>
                  <td className="py-3.5 px-4 text-slate-500 max-w-sm" title={v.description}>{v.description}</td>
                </tr>`;

code = code.replace(oldTableRow, newTableRow);

const oldColSpan = `colSpan={6}`;
const newColSpan = `colSpan={8}`;
code = code.replace(oldColSpan, newColSpan);

fs.writeFileSync(file, code);

import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';

// Initialize Gemini SDK with User-Agent header for telemetry
const getGeminiClient = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.warn('Warning: GEMINI_API_KEY is not defined in the environment.');
  }
  return new GoogleGenAI({
    apiKey: apiKey || '',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
};

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '50mb' }));

  // API Route: AI-powered Land Audit Summary
  app.post('/api/audit-summary', async (req, res) => {
    try {
      const { stats, discrepancies, violations, isSingleSheetAudit, sheetName, sheetDescription } = req.body;

      if (!stats) {
        return res.status(400).json({ error: 'Missing audit data' });
      }

      const ai = getGeminiClient();

      let prompt = '';
      if (isSingleSheetAudit) {
        prompt = `
          You are an expert Land Revenue Administrator and Audit Officer.
          You are analyzing the specific sub-report sheet titled "${sheetName}" inside a 30-sheet village land audit workbook.
          
          Sheet Description:
          ${sheetDescription}

          Sample data rows from this sheet (up to 20 rows):
          ${JSON.stringify(discrepancies || [], null, 2)}

          Please write a concise, highly professional audit report on this sheet's data.
          Include:
          1. ## Audit Finding Overview: Summarize the findings, total record anomalies listed, and specific categories detected.
          2. ## Revenue and Litigation Risks: Explain why these specific records are risky (e.g. tax loss, double registrations, government land encroachment, missing ID tags).
          3. ## Correction Recommendations: Provide a 3-step action plan for the local Tahsildar or surveyor to inspect, issue notices, and correct these records.
          Keep your tone administrative, constructive, and formal.
        `;
      } else {
        prompt = `
          You are a senior Land Revenue Administrator and Expert Audit Officer.
          Analyze the following statistics and discrepancy reports from a village land survey audit:

          Audit Statistics:
          - Total Land Parcel Map (LPM) Count: ${stats.totalLPMCount}
          - Total DLR Acreage surveyed: ${stats.totalAcreageDLR.toFixed(3)} acres
          - Total Adangal (Pahani) Acreage recorded: ${stats.totalAcreageAdangal.toFixed(3)} acres
          - Total Mismatches Detected: ${stats.totalMismatches}
          - Category Mismatches (Nature differences): ${stats.categoryMismatches}
          - Extent Mismatches (Acreage difference): ${stats.extentMismatches}
          - Khata Mismatches: ${stats.khataMismatches}
          - Orphan Adangal (Missing in survey maps): ${stats.orphanAdangalCount}
          - Orphan DLR (Extra surveyed parcels): ${stats.orphanDLRCount}
          - Joint Cultivations listed: ${stats.jointCultivationsCount}

          Selected Key Discrepancies:
          ${JSON.stringify((discrepancies || []).slice(0, 15), null, 2)}

          Rule Violations (Aadhaar, contact, junk, multi-khata errors):
          ${JSON.stringify((violations || []).slice(0, 15), null, 2)}

          Please generate a beautifully formatted, highly professional, executive-level Land Audit Report.
          Format your response as markdown. Include:
          1. **Executive Summary**: A high-level overview of the audit findings, error rate, and significance of the discrepancies.
          2. **Detailed Analysis & Risks**: Group the discrepancies into Category, Extent, and Title/Aadhaar/Khata mismatches. Describe the legal and administrative risks (e.g., encroachment, tax leakages, registration litigation).
          3. **Specific Action Plan & Recommendations**: Provide clear, direct steps for the Tahsildar, Revenue Inspectors, and Surveyors to resolve these issues (e.g., field-level verification, notice issues to enjoyers, corrections in Adangal / Webland).
          4. **Appreciation & Conclusion**: Standard administrative conclusion concluding the report. Keep the tone formal, professional, objective, and constructive. Mention that the audit supports modernizing digital land registries.
        `;
      }


      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
      });

      res.json({ report: response.text });
    } catch (error: any) {
      console.error('Gemini API Error:', error);
      res.status(500).json({ error: error.message || 'Failed to generate audit report' });
    }
  });

  // Usage tracking (web / Android): forwards to the Google Apps Script receiver. Never fails the UI.
  app.post('/api/usage/audit', async (req, res) => {
    res.json({ ok: true });
    try {
      let endpoint = process.env.TRACKING_ENDPOINT || '';
      let token = process.env.TRACKING_TOKEN || '';
      if (!endpoint) {
        try {
          const fs = await import('fs');
          const cfg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'tracking-config.json'), 'utf8'));
          endpoint = cfg.endpoint || ''; token = cfg.token || token;
        } catch { /* no config */ }
      }
      if (!/^https:\/\//i.test(endpoint)) return;
      const b = req.body || {};
      const cap = (v: any, n = 80) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
      await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          token, installId: cap(b.installId, 40), sessionId: cap(b.sessionId, 40), event: 'audit',
          appVersion: 'web', platform: cap(b.platform || 'web-android'), osRelease: '',
          timestamp: new Date().toISOString(),
          district: cap(b.district), mandal: cap(b.mandal), village: cap(b.village), username: cap(b.username, 60),
        }),
        redirect: 'follow',
      });
    } catch { /* ignore */ }
  });

  // Health check
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString() });
  });

  // API Route: Extract RAR archive files
  app.post('/api/extract-rar', express.raw({ type: '*/*', limit: '100mb' }), async (req, res) => {
    try {
      const { createExtractorFromData } = await import('node-unrar-js');
      const rawBody = req.body;
      if (!rawBody || !(rawBody instanceof Buffer) || rawBody.length === 0) {
        return res.status(400).json({ error: 'No RAR data received in request' });
      }

      const arrayBuffer = rawBody.buffer.slice(rawBody.byteOffset, rawBody.byteOffset + rawBody.byteLength);
      const extractor = await createExtractorFromData({ data: arrayBuffer });
      const extracted = extractor.extract();

      const files: { name: string; contentBase64: string }[] = [];
      for (const file of extracted.files) {
        if (!file.fileHeader.flags.directory && file.extraction) {
          files.push({
            name: file.fileHeader.name,
            contentBase64: Buffer.from(file.extraction).toString('base64')
          });
        }
      }

      res.json({ success: true, files });
    } catch (err: any) {
      console.error('Server RAR extraction error:', err);
      res.status(500).json({ error: err.message || 'Failed to extract RAR archive' });
    }
  });

  // Vite integration
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT} in ${process.env.NODE_ENV || 'development'} mode`);
  });
}

startServer();

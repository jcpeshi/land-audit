# Android version (online, server-based)

The Android app is a thin shell that opens the **same web app** from your server, so every feature
(audit, 40 sheets, SHP map, Gemini AI summary, RAR extraction, usage tracking) works exactly as on desktop.
The phone needs internet. Heavy processing runs in the phone's browser engine; the server provides the UI, the
Gemini AI route, RAR extraction and usage tracking.

## Step 1 - Host the server (pick one)
**A. Render / Railway / Fly.io / any Docker host (easiest):** create a Web Service from this folder (a `Dockerfile` is included).
Set environment variables:
- `GEMINI_API_KEY` = your Gemini key (AI summaries)
- `TRACKING_ENDPOINT` = your Apps Script `/exec` URL (optional; otherwise `tracking-config.json` is used)
- `TRACKING_TOKEN` = token (optional)
Port is read from `PORT`. You will get an `https://...` URL.

**B. Your own PC/VM:** `npm install && npm run build && set NODE_ENV=production && npm start` (port 3000), put it behind HTTPS (Cloudflare Tunnel, Caddy, nginx).
HTTPS is required for Android install and the service worker.

## Step 2a - Install without building anything (PWA)
Open the server URL in Chrome on the phone > menu > **Install app / Add to Home screen**. Done.
It has the logo icon and runs full-screen. A username is requested once on the first audit.

## Step 2b - Real APK (Capacitor)
1. Install Node 20+, JDK 17 and Android Studio (Android SDK).
2. Edit `android-app/capacitor.config.json`: set `server.url` to your https server URL.
3. In `android-app` run `bash BUILD-ANDROID.sh` (Windows: use Git Bash).
4. APK: `android-app/android/app/build/outputs/apk/debug/app-debug.apk`. Copy to the phone and install (allow unknown sources).
For Play Store you need a signed release build (Android Studio > Build > Generate Signed Bundle).

## Notes
- Not tested on a device here (no Android SDK / network in the build environment).
- Big workbooks and the SHP satellite map are memory heavy; a recent phone or tablet is recommended.
- Do not share your server URL publicly if the Gemini key is set (anyone with the URL could use AI summaries). Add a login or IP restriction at the host if needed.

#!/bin/bash
# Builds the Android APK (needs Node 20+, JDK 17, Android Studio / Android SDK). Works on Windows (Git Bash), Mac, Linux.
# 1) Put your hosted server URL in capacitor.config.json  ("server.url": "https://...")
cd "$(dirname "$0")" || exit 1
grep -q "YOUR-SERVER-URL-HERE" capacitor.config.json && { echo "Edit capacitor.config.json first: set server.url to your hosted server."; exit 1; }
npm install || exit 1
[ -d android ] || npx cap add android || exit 1
npx @capacitor/assets generate --android 2>/dev/null
npx cap sync android || exit 1
cd android && ./gradlew assembleDebug || { echo "Gradle build failed - or open the 'android' folder in Android Studio > Build > Build APK(s)"; exit 1; }
echo "APK: $(pwd)/app/build/outputs/apk/debug/app-debug.apk   (copy to phone and install)"

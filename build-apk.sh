#!/bin/sh
# Builds the test version of the app: Notespace.apk, and version.json, which tells installed apps that there is a new one
set -e
cd "$(dirname "$0")"
export JAVA_HOME="${JAVA_HOME:-$HOME/.local/share/jdk-21}" ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
npx vite build
npx cap sync android
cd android
nice sh ./gradlew assembleDebug --no-daemon --console=plain -q
cp app/build/outputs/apk/debug/app-debug.apk ../Notespace.apk
grep -o '"versionCode": [0-9]*' app/build/outputs/apk/debug/output-metadata.json | sed 's/.*/{ & }/' > ../version.json
echo "Built: $(cd .. && pwd)/Notespace.apk"

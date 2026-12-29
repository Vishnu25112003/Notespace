#!/bin/sh
# Builds the test version of the app: output/Notespace.apk
set -e
cd "$(dirname "$0")"
export JAVA_HOME="${JAVA_HOME:-$HOME/.local/share/jdk-21}" ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
npx vite build
npx cap sync android
cd android
nice sh ./gradlew assembleDebug --no-daemon --console=plain -q
mkdir -p ../output && cp app/build/outputs/apk/debug/app-debug.apk ../output/Notespace.apk
echo "Built: $(cd ../output && pwd)/Notespace.apk"

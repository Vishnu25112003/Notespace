#!/bin/sh
# After an update: builds output/Notespace.apk again, but only if something the app is made of changed since the last one.
# Runs by itself after every commit. On a new computer, turn that on once with:
#   printf '#!/bin/sh\nexec sh update-apk.sh\n' > .git/hooks/post-commit && chmod +x .git/hooks/post-commit
cd "$(dirname "$0")" || exit 1
apk=output/Notespace.apk

# shortcut: a file that was only deleted is not noticed, run build-apk.sh yourself then
changed=$(git ls-files -coz --exclude-standard -- src android index.html package.json package-lock.json vite.config.js capacitor.config.json build-apk.sh |
  xargs -0 sh -c 'apk=$1; shift; for f; do [ -e "$f" ] && { [ ! -e "$apk" ] || [ "$f" -nt "$apk" ]; } && echo "$f"; done; :' _ "$apk" | head -n 1)

if [ -z "$changed" ]; then
  echo "The APK is up to date: $apk"
  exit 0
fi
echo "Changed since the last APK: $changed. Building..."
mkdir -p output
if sh build-apk.sh >output/build.log 2>&1; then
  echo "New APK: $apk"
else
  echo "The APK was not built, the old one stays. See output/build.log" >&2
  exit 1
fi

#!/bin/sh
# After an update: builds Notespace.apk again if something the app is made of changed, and puts it in place of the old one,
# so the project and GitHub always have one APK, the current one.
# Runs by itself in every commit, and the APK goes into that commit. On a new computer, turn that on once with:
#   printf '#!/bin/sh\nexec sh update-apk.sh\n' > .git/hooks/pre-commit && chmod +x .git/hooks/pre-commit
cd "$(dirname "$0")" || exit 1
apk=Notespace.apk

# shortcut: a file that was only deleted is not noticed, run build-apk.sh yourself then
changed=$(git ls-files -coz --exclude-standard -- src android index.html package.json package-lock.json vite.config.js capacitor.config.json build-apk.sh |
  xargs -0 sh -c 'apk=$1; shift; for f; do [ -e "$f" ] && { [ ! -e "$apk" ] || [ "$f" -nt "$apk" ]; } && echo "$f"; done; :' _ "$apk" 2>/dev/null | head -n 1)

if [ -z "$changed" ]; then
  echo "The APK is up to date: $apk"
else
  echo "Changed since the last APK: $changed. Building..."
  mkdir -p output
  if ! sh build-apk.sh >output/build.log 2>&1; then
    echo "The APK was not built, the old one stays and nothing is committed. See output/build.log" >&2
    exit 1
  fi
  echo "New APK: $apk"
fi
git add "$apk" version.json

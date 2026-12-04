#!/usr/bin/env sh
# Runs the Capacitor CLI. @capacitor/cli 9 needs Node >= 24; the default node here
# may be older, so prefer /opt/node24 when it exists. Usage: sh scripts/cap.sh sync android
set -e
if [ -x /opt/node24/bin/node ]; then
  PATH="/opt/node24/bin:$PATH"
  export PATH
fi
exec npx cap "$@"

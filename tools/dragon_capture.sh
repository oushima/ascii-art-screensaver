#!/bin/zsh
# Original scene for this project (not derived from any other work).
# Capture the dragon through the real pipeline at three window sizes in parallel. Usage: tools/dragon_capture.sh <round>
set -e
cd "$(dirname "$0")/.." || exit 1
node scripts/build.mjs --out=/tmp/build-dragonpolish >/dev/null 2>&1
for sz in 1280x720 540x960 2880x540; do
  (SS_OFFSCREEN=1 node_modules/.bin/electron /tmp/build-dragonpolish --dev-window=$sz --capture=dragon --capture-times=4,15,26,37,48,59,70,81 --capture-dir=/tmp/cap-dragonpolish/$1-$sz >/tmp/cap-dragonpolish/$1-$sz.log 2>&1) &
done
wait
ls /tmp/cap-dragonpolish/$1-*

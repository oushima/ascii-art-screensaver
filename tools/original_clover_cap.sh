#!/bin/sh
# Original scene for this project (not derived from any other work).
# Capture real-pipeline frames of a scene: original_clover_cap.sh <scene> <WxH> <times> <outdir>
set -e
cd "$(dirname "$0")/.." || exit 1
node scripts/build.mjs --out=/tmp/build-clover-diamond >/dev/null 2>&1
SS_OFFSCREEN=1 node_modules/.bin/electron /tmp/build-clover-diamond --dev-window=$2 --capture=$1 --capture-times=$3 --capture-dir=$4 >/dev/null 2>&1
ls $4

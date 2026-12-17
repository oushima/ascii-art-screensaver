#!/bin/bash
cd "$(dirname "$0")/../.." || exit 1
ARR=($(ls src/scenes/places | grep '^china-'))
for k in 0 1 2; do
  L=""
  for ((i=k;i<${#ARR[@]};i+=3)); do L="$L,${ARR[$i]}"; done
  L=${L#,}
  nohup node tools/places_capture.mjs "$L" /tmp/final6/p$k 5,12,20,28,36,44 final6$k 1280x720 > /tmp/final6/p$k.log 2>&1 &
done

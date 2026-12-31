#!/usr/bin/env bash
# bash scripts/package.sh ROLL-NUMBER : builds the submission ZIP from committed files only
set -euo pipefail
roll=${1:?roll number}; out=$PWD/exports; d=$(mktemp -d); mkdir -p "$out" "$d/$roll"
git archive HEAD | tar -x -C "$d/$roll"
git bundle create -q "$d/$roll/nereid-history.bundle" baseline v2.0.0 v2.1.0 v2.1.1 v2.2.0 main HEAD
cp docs/REPORT.pdf "$d/$roll/$roll-REPORT.pdf"
(cd "$d/$roll" && find . -type f ! -name MANIFEST.sha256 -print0 | sort -z | xargs -0 sha256sum > MANIFEST.sha256)
(cd "$d" && zip -FSqr "$out/$roll.zip" "$roll"); ls -lh "$out/$roll.zip"

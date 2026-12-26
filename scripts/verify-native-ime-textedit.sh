#!/usr/bin/env bash
set -euo pipefail
cat <<'MANUAL'
Manual check only. This script never edits or closes a document.
1. Open a new empty document in TextEdit. Switch to Best Input yourself.
2. Type wozaixie code review. Confirm the first candidate is 我在写 code review.
3. Check that Tab cycles candidates, Escape cancels, and Return commits once.
4. Confirm the document keeps focus and the non-activating Flow Bar clears.
5. Repeat in Chrome and Visual Studio Code. Restore your previous source.
MANUAL

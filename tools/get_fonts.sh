#!/bin/sh
# Saves the page's web fonts (Pixelify Sans, Inter, JetBrains Mono, from Google Fonts) into DIR, for
# `FONTS=DIR node tools/phone_check.js ...`, so its screenshots show the real fonts. DIR stays out of the repo.
# Usage: tools/get_fonts.sh DIR
set -e
DIR="${1:?usage: tools/get_fonts.sh DIR}"
mkdir -p "$DIR"
URL=$(grep -o 'https://fonts.googleapis.com/css2[^"]*' "$(dirname "$0")/../app/next.html" | head -1 | sed 's/&amp;/\&/g')
curl -sf -A "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36" "$URL" -o "$DIR/fonts.css"
grep -o 'https://fonts.gstatic.com/[^)]*' "$DIR/fonts.css" | sort -u | while read -r u; do
  f=$(echo "$u" | sed 's|https://fonts.gstatic.com/||; s|/|_|g')
  [ -f "$DIR/$f" ] || curl -sf "$u" -o "$DIR/$f"
done
echo "fonts saved in $DIR"

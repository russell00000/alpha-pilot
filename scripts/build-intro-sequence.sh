#!/usr/bin/env bash
# Cuts the intro clips into the still frames the scroll film draws (src/components/intro/ScrollFilm.tsx).
# Usage: scripts/build-intro-sequence.sh clip-1.mp4 clip-2.mp4 clip-3.mp4
# Writes public/intro/seq/d (1600 px wide, desktop) and public/intro/seq/m (900 px, phones) at $FPS fps (default 15).
set -euo pipefail
out=public/intro/seq
rm -rf "$out"; mkdir -p "$out/d" "$out/m"
tmp=$(mktemp -d)
ffmpeg -v error -y $(for c in "$@"; do printf -- '-i %s ' "$c"; done) \
  -filter_complex "$(for i in $(seq 0 $(($#-1))); do printf '[%d:v]' $i; done)concat=n=$#:v=1[v];[v]fps=${FPS:-15}[f]" -map "[f]" "$tmp/f%04d.png"
for f in "$tmp"/*.png; do
  n=$(basename "$f" .png)
  ffmpeg -v error -y -i "$f" -vf scale=1600:-2 -c:v libwebp -quality 60 "$out/d/$n.webp"
  ffmpeg -v error -y -i "$f" -vf scale=900:-2 -c:v libwebp -quality 55 "$out/m/$n.webp"
done
rm -rf "$tmp"
echo "frames: $(ls "$out/d" | wc -l)  desktop: $(du -sh "$out/d" | cut -f1)  mobile: $(du -sh "$out/m" | cut -f1)"

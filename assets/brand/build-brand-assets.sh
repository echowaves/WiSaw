#!/bin/bash
# Regenerate every derived brand asset from the master logo.
#
#   wisaw-logo.png    master artwork (never referenced by app code)
#   icon.png          iOS / general app icon, full-bleed artwork, opaque
#   adaptive-icon.png Android adaptive foreground, same artwork
#   splash.png        splash emblem centred on transparent canvas
#   favicon.png       web favicon
#   wisaw-mark.png    kit tile badge (navy field); not rendered in-app since the 2026-12-31 revision
#   wisaw-mark-transparent.png  bare coral mark on transparent, the in-app mark in both modes
#
# Requires ImageMagick 7. Run from the repo root:
#   bash assets/brand/build-brand-assets.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
M="$ROOT/assets/brand/wisaw-logo.png"
A="$ROOT/assets"
B="$ROOT/assets/brand"
WORK="$(mktemp -d -t wisaw-brand)"
trap 'rm -rf "$WORK"' EXIT
MASK="$WORK/mask.png"
EMBLEM="$WORK/emblem.png"

# Preflight: the transparent in-app mark renders from the vector master. A
# missing SVG would abort mid-script after some derived assets were already
# rewritten, leaving a mixed-state regeneration with only a non-zero exit as
# the signal.
[ -f "$B/wisaw-mark.svg" ] || { echo "missing SVG master: $B/wisaw-mark.svg" >&2; exit 1; }

# Soft-edged badge: the whole tile, its alpha feathered to nothing just inside
# the artwork's own rounded corners so small-size uses (splash emblem, favicon,
# kit badge) blend into any background instead of showing a hard box seam.
# The feather mask must be written out as a matte-free grayscale file first --
# an inline gradient carries an opaque matte, which CopyOpacity then copies as
# "fully opaque" and ImageMagick discards the alpha channel entirely.
magick -size 1254x1254 xc:black \
  -fill white -draw "roundrectangle 36,36 1217,1217 190,190" \
  -alpha off -blur 0x38 "$MASK"
magick "$M" "$MASK" -compose CopyOpacity -composite -depth 8 "$EMBLEM"

# App icon: artwork full-bleed, opaque.
magick "$M" -resize 1024x1024 -background black -flatten -alpha off -depth 8 "$A/icon.png"
# Android adaptive foreground: mark padded inside Google's 66dp-of-108dp safe
# zone (outermost content r <= 0.305 of canvas) on the flat BRAND_FIELD, so no
# launcher mask clips the viewfinder corners. Flat field == backgroundColor, so
# the shrunk tile's edges are invisible and no seam shows.
magick -size 1024x1024 xc:'#0B1E33' \
  \( "$M" -resize 660x660 \) -gravity center -composite -alpha off -depth 8 "$A/adaptive-icon.png"

# Web favicon, and the kit tile badge at 4x the largest rendered size (72pt).
# color-type 6 keeps TrueColorAlpha: flat artwork drops under ImageMagick's
# PNG8 colour threshold at 48px and would quantise the brand coral.
magick "$EMBLEM" -resize 48x48 -define png:color-type=6 -depth 8 "$A/favicon.png"
magick "$EMBLEM" -resize 256x256 -depth 8 "$B/wisaw-mark.png"

# In-app mark: the bare strokes on transparent read on light and dark surfaces
# alike (the navy tile of wisaw-mark.png is kit artwork, not rendered in-app).
# Rendered from the vector master (the raster master carries the navy field),
# with the density paired to an explicit resize per the oversized-raster pitfall.
# color-type 6 pins TrueColorAlpha: the bare mark's flat art drops under
# ImageMagick's PNG8 colour threshold at <=256 colours and would quantise the
# brand coral (same guard as the favicon above).
magick -background none -density 300 "$B/wisaw-mark.svg" \
  -resize 256x256 -define png:color-type=6 -depth 8 "$B/wisaw-mark-transparent.png"

# Splash: emblem centred on transparent; the navy field comes from
# splash.backgroundColor in app.config.js.
magick -size 1242x2436 xc:none \
  \( "$EMBLEM" -resize 620x620 \) -gravity center -composite -depth 8 "$A/splash.png"

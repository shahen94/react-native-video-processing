#!/usr/bin/env bash
# Regenerates the small clips the example app's self-test runs against. Requires ffmpeg >= 6.1.
set -euo pipefail

out="$(cd "$(dirname "$0")/.." && pwd)/example/assets/fixtures"
mkdir -p "$out"
cd "$out"

# 3 s, 1280x720 @ 30 fps, H.264 + AAC tone.
ffmpeg -y -loglevel error \
  -f lavfi -i "testsrc2=size=1280x720:rate=30:duration=3" \
  -f lavfi -i "sine=frequency=440:sample_rate=44100:duration=3" \
  -c:v libx264 -preset veryfast -crf 32 -pix_fmt yuv420p -g 30 \
  -c:a aac -b:a 64k -ac 2 -shortest -movflags +faststart landscape.mp4

# The same stream stored landscape but flagged to display rotated by 90 degrees,
# like a phone held upright. Displays as 720x1280.
ffmpeg -y -loglevel error -display_rotation 90 -i landscape.mp4 -c copy -movflags +faststart portrait.mp4

# 2 s, 640x480 @ 24 fps, no audio track. A different size and aspect ratio for merge tests.
ffmpeg -y -loglevel error \
  -f lavfi -i "testsrc=size=640x480:rate=24:duration=2" \
  -c:v libx264 -preset veryfast -crf 32 -pix_fmt yuv420p -g 24 -an -movflags +faststart silent.mp4

# 2 s, 320x240, four solid quadrants (red, green, blue, mid grey) for the filter pixel checks.
# Written directly as YUV so the grey is exactly neutral (Cb = Cr = 128): converting an RGB grey
# rounds Cr to 127, and decoders that assume different colour matrices then disagree on its tint.
# The frames are labelled BT.709 with setparams rather than output flags, which would make ffmpeg
# convert them and round the grey off neutral again.
quadrant() { echo "if(lt(X,W/2),if(lt(Y,H/2),$1,$3),if(lt(Y,H/2),$2,$4))"; }
ffmpeg -y -loglevel error \
  -f lavfi -i "nullsrc=s=320x240:r=24:d=2,format=yuv420p,geq=lum='$(quadrant 83 137 71 126)':cb='$(quadrant 109 89 191 128)':cr='$(quadrant 207 71 113 128)',setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv" \
  -c:v libx264 -preset veryfast -crf 12 -g 24 -an -movflags +faststart patches.mp4

# A 2-point LUT mapping (r, g, b) to (g, b, r). Rotating the channels catches a LUT read along the
# wrong axes, which a symmetric LUT like invert would not. Entries list red fastest, then green.
{
  echo 'TITLE "rotate channels"'
  echo 'LUT_3D_SIZE 2'
  for b in 0 1; do for g in 0 1; do for r in 0 1; do echo "$g $b $r"; done; done; done
} > rotate.cube

ls -lh "$out"

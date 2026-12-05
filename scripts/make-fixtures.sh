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
# Tagged BT.709 so every decoder converts its colours the same way.
ffmpeg -y -loglevel error \
  -f lavfi -i "color=c=0xDC2828:s=160x120:r=24:d=2" \
  -f lavfi -i "color=c=0x28B43C:s=160x120:r=24:d=2" \
  -f lavfi -i "color=c=0x283CC8:s=160x120:r=24:d=2" \
  -f lavfi -i "color=c=0x808080:s=160x120:r=24:d=2" \
  -filter_complex "[0][1][2][3]xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0,format=yuv420p" \
  -c:v libx264 -preset veryfast -crf 12 -g 24 -an \
  -colorspace bt709 -color_primaries bt709 -color_trc bt709 -movflags +faststart patches.mp4

ls -lh "$out"

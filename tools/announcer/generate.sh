#!/usr/bin/env bash
# Regenerates the freeze-streak announcer clips in public/audio/announcer/ with Microsoft Edge's online
# neural voices (edge-tts), then gives them an arena-announcer finish with ffmpeg.
#
# Needs:  edge-tts (pip install edge-tts, e.g. in a venv) and ffmpeg with libmp3lame.
#   python3 -m venv /tmp/tts && /tmp/tts/bin/pip install edge-tts
#   EDGE_TTS=/tmp/tts/bin/edge-tts tools/announcer/generate.sh
#
# Only some clips:  ONLY="match-over winner" tools/announcer/generate.sh
#
# Another voice:  VOICE=en-US-GuyNeural PITCH=-20Hz RATE=-5% tools/announcer/generate.sh
#   (edge-tts --list-voices lists them; deep English males: en-US-ChristopherNeural, en-US-GuyNeural,
#    en-US-RogerNeural, en-US-SteffanNeural, en-GB-RyanNeural, en-AU-WilliamMultilingualNeural)
#
# The voice: Santa as an arena announcer. en-US-ChristopherNeural is the deepest US voice with some life in
# its intonation (median pitch ~110 Hz here, against ~185 Hz for Guy and ~150 Hz for Roger); a lower pitch
# and a slightly slower rate make it a big, jolly boom. The biggest moments get a "Ho ho ho!" after the call
# (after, so a splash that cuts in clips only the laugh).
# Post-processing: trim silence, warm low end and a presence lift, compression, a short dense arena echo,
# then peak-normalized to -1 dBFS and encoded as small mono MP3s (Safari plays MP3).
#
# src/audio/announcer.ts maps each announcer phrase from src/sim/streaks.ts to one of these files.
set -euo pipefail

VOICE="${VOICE:-en-US-ChristopherNeural}"
RATE="${RATE:--8%}"
PITCH="${PITCH:--12Hz}"
EDGE_TTS="${EDGE_TTS:-edge-tts}"
OUT="$(cd "$(dirname "$0")/../.." && pwd)/public/audio/announcer"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# file name | what the voice says
CLIPS=(
  "first-frost|First frost! Ho ho ho!"
  "double-freeze|Double freeze!"
  "triple-freeze|Triple freeze!"
  "multi-freeze|Multi freeze!"
  "brr-zerk|Brrr-zerk! Ho ho ho!"
  "on-ice|On ice!"
  "snowtacular|Snow-tacular!"
  "unfreezable|Unfreezable!"
  "avalanche|Avalanche! Ho ho ho!"
  "icebreaker|Icebreaker!"
  "match-over|Match over!"
  "winner|Winner! Ho ho ho!"
  "one-minute|One minute remaining!"
  "fight|Fight!"
  "round|New round!"
)

# Trim leading/trailing silence, then shape: rumble cut, a warm boom around 140 Hz, presence at 3 kHz,
# compression, and a short dense echo (a big hall's PA) with room for its tail
SHAPE="silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.02:detection=peak,\
areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.06:detection=peak,areverse,\
highpass=f=70,equalizer=f=140:t=q:w=1.2:g=3,equalizer=f=3200:t=q:w=1.5:g=2.5,\
acompressor=threshold=-20dB:ratio=3:attack=5:release=120:makeup=2,\
apad=pad_dur=0.5,aecho=1.0:0.7:47|83|127|181|240:0.30|0.22|0.15|0.10|0.06,\
areverse,silenceremove=start_periods=1:start_threshold=-60dB:start_silence=0.02:detection=peak,areverse"

mkdir -p "$OUT"
for entry in "${CLIPS[@]}"; do
  name="${entry%%|*}"
  text="${entry#*|}"
  if [[ -n "${ONLY:-}" && " $ONLY " != *" $name "* ]]; then continue; fi
  "$EDGE_TTS" --voice "$VOICE" --rate="$RATE" --pitch="$PITCH" --text "$text" --write-media "$TMP/$name.raw.mp3" 2>/dev/null
  ffmpeg -v error -y -i "$TMP/$name.raw.mp3" -af "$SHAPE" -ac 1 -ar 24000 -c:a pcm_s16le "$TMP/$name.wav"
  # Peak-normalize to -1 dBFS
  peak="$(ffmpeg -hide_banner -i "$TMP/$name.wav" -af volumedetect -f null - 2>&1 | sed -n 's/.*max_volume: \(-*[0-9.]*\) dB.*/\1/p')"
  gain="$(awk -v p="$peak" 'BEGIN { printf "%.2f", -1 - p }')"
  ffmpeg -v error -y -i "$TMP/$name.wav" -af "volume=${gain}dB" -ac 1 -ar 24000 -c:a libmp3lame -b:a 48k "$OUT/$name.mp3"
  printf '%-14s %6s bytes  %s\n' "$name" "$(wc -c < "$OUT/$name.mp3" | tr -d ' ')" "$text"
done
echo "voice=$VOICE rate=$RATE pitch=$PITCH -> $OUT"

#!/usr/bin/env bash
# Prepara os áudios CC0 (data/audio/*) para o jogo: recorta, faz loops sem emenda (crossfade) e codifica em Opus mono.
# Requer ffmpeg. Saída: assets/audio/*.opus
set -euo pipefail
IN=data/audio; OUT=assets/audio; mkdir -p "$OUT"
loop() { # entrada início duração crossfade bitrate saída
  local f="$1" s="$2" L="$3" F="$4" br="$5" o="$6"
  ffmpeg -v error -y -ss "$s" -t "$(echo "$L + $F" | bc)" -i "$f" -ac 1 -filter_complex \
   "[0]asplit=3[a][b][c];[a]atrim=0:$F,asetpts=PTS-STARTPTS[head];[b]atrim=$L:$(echo "$L + $F" | bc),asetpts=PTS-STARTPTS[tail];[c]atrim=$F:$L,asetpts=PTS-STARTPTS[body];[tail][head]acrossfade=d=$F[x];[x][body]concat=n=2:v=0:a=1" \
   -c:a libopus -b:a "$br" "$OUT/$o.opus"
}
loop "$IN/Howling_wind.ogg" 10 40 3 40k wind
loop "$IN/433589_jackthemurray_stream-river-water-up-close.wav" 5 40 3 48k water
ffmpeg -v error -y -ss 4 -t 54 -i "$IN/Fringilla_coelebs_singing_in_Norfolk_England.ogg" -ac 1 -af "afade=t=in:d=0.2,afade=t=out:st=53.5:d=0.5" -c:a libopus -b:a 40k "$OUT/birds.opus"
ls -la "$OUT"

#!/usr/bin/env bash
# Stage 2 judge panel: gives three models only what Devpost judges receive (submission text,
# gallery, video script, the spec, the public list of other entries) and saves each verdict.
# Usage: scripts/judge-eval.sh <spec-repo-checkout> <out-dir>
# Needs `claude` (Fable 5.2, Opus 5.5) and `codex` (gpt-6.3-astra) signed in. Codex gets the
# text inline because its read-only sandbox may not run shell commands on this machine.
set -euo pipefail
spec=$1 out=$2
repo=$(cd "$(dirname "$0")/.." && pwd)
pack=$out/pack
mkdir -p "$pack/gallery" "$out"
sed -n '/^## Project name/,$p' "$repo/docs/DEVPOST.md" > "$pack/submission.md"
sed -n '/^## 장면 순서/,/^## 내레이션 뜻/p' "$repo/docs/DEMO.md" | sed '$d' > "$pack/video-script.md"
cp "$spec/docs/agentic_websites.md" "$pack/other-entries.md"
cp "$spec/docs/worldwide_agentic_web_mvp_spec.md" "$pack/spec.md"
# Only the images the gallery table lists.
for f in $(grep -o '^| `[0-9]*-[a-z0-9-]*\.png`' "$pack/submission.md" | tr -d '| `'); do cp "$repo/docs/devpost/$f" "$pack/gallery/"; done
prompt=$repo/docs/eval/judge-prompt.txt
{ cat "$prompt"; echo; echo "The folder's text files follow inline (your shell may not be able to open them); the gallery images are attached in numbered order."
  for f in submission.md video-script.md spec.md other-entries.md; do printf '\n===== %s =====\n' "$f"; cat "$pack/$f"; done; } > "$out/prompt-inline.md"
imgs=(); for f in $(ls "$pack"/gallery/*.png | sort -V); do imgs+=(-i "$f"); done
cd "$pack"
tools=Read,Glob,Grep,WebFetch
claude -p --model claude-fable-5-2 --effort high --tools $tools --allowedTools $tools < "$prompt" > "$out/fable.md" &
claude -p --model claude-opus-5-5 --effort high --tools $tools --allowedTools $tools < "$prompt" > "$out/opus.md" &
codex exec --skip-git-repo-check -C "$pack" -s read-only -m gpt-6.3-astra -c model_reasoning_effort=high "${imgs[@]}" -o "$out/astra.md" - < "$out/prompt-inline.md" > "$out/astra.log" 2>&1 &
wait
wc -w "$out"/fable.md "$out"/opus.md "$out"/astra.md

#!/bin/bash
# Runs OpenClaw with our profile against the mock model and mock Brave, then
# prints the prompt size per agent and what the search tool sent.
# usage: OC=/path/to/openclaw.mjs test/run-profile.sh OUTDIR
set -u
cd "$(dirname "$0")/.."
OUT=${1:?outdir}; mkdir -p "$OUT"
export OOD_HOME="$OUT/ood-home" HOME="$OUT/home" OOD_PLUGINS="$PWD/plugins"
export OOD_MODEL_URL=http://127.0.0.1:18555/v1 OOD_BRAVE_URL=http://127.0.0.1:18555 OOD_BRAVE_KEY=test-key
mkdir -p "$HOME" "$OOD_HOME"
cp config/openclaw.json5 "$OOD_HOME/openclaw.json5"
export OPENCLAW_CONFIG_PATH="$OOD_HOME/openclaw.json5" OPENCLAW_STATE_DIR="$OOD_HOME/state"
printf 'Acme Corp\n' > "$OOD_HOME/private-words.txt"
node "$OC" config validate 2>&1 | grep -v -i experimental
for agent in code assistant; do
  rm -f "$OUT/$agent.jsonl"
  MOCK_LOG="$OUT/$agent.jsonl" node test/mock-llm.mjs >/dev/null & M=$!; sleep 1
  node "$OC" agent --local --agent "$agent" --message "hello" 2>&1 | grep -E "MOCK_OK|rror" | head -3
  kill $M; wait $M 2>/dev/null
  echo "== $agent prompt"; node test/measure.mjs "$OUT/$agent.jsonl" "$OUT/$agent-system.txt"
done
rm -f "$OUT/search.jsonl"
MOCK_LOG="$OUT/search.jsonl" node test/mock-llm.mjs >/dev/null & M=$!; sleep 1
node "$OC" agent --local --agent assistant --session-id search1 --message "search: acme corp holiday policy jane@example.com" 2>&1 | grep -E "MOCK_OK|rror" | head -3
kill $M; wait $M 2>/dev/null
echo "== what reached Brave"; grep '"brave"' "$OUT/search.jsonl"
echo "== local search log"; cat "$OOD_HOME/search-log.jsonl"
echo "== tool result the model saw"; grep -o '"role":"tool"[^}]*' "$OUT/search.jsonl" | head -2 | cut -c1-400
echo "== web off: nothing may reach Brave"
touch "$OOD_HOME/web-off"; rm -f "$OUT/off.jsonl"
MOCK_LOG="$OUT/off.jsonl" node test/mock-llm.mjs >/dev/null & M=$!; sleep 1
node "$OC" agent --local --agent assistant --session-id off1 --message "search: weather tomorrow" 2>&1 | grep -E "MOCK_OK|rror" | head -2
kill $M; wait $M 2>/dev/null; rm -f "$OOD_HOME/web-off"
if grep -q '"brave"' "$OUT/off.jsonl"; then echo "FAIL: query reached Brave while off"; else echo "PASS: no request reached Brave"; fi
tail -1 "$OOD_HOME/search-log.jsonl"
echo "== mac_health tool (on Linux it reports unknown)"
node -e 'import("./plugins/ood/index.js").then(m=>m.macHealth()).then(h=>console.log(JSON.stringify(h)))'

#!/bin/bash
# Tests bin/ood on Linux with stand-ins for pmset, sysctl, memory_pressure and llama-server.
# usage: OC_RUNTIME=/dir/with/node_modules/openclaw test/launcher.sh OUTDIR
set -u
cd "$(dirname "$0")/.."
OUT=${1:?outdir}; rm -rf "$OUT"; mkdir -p "$OUT"
export OOD_HOME="$OUT/ood" HOME="$OUT/home" PATH="$PWD/test/stubs:$PATH"
mkdir -p "$HOME" "$OOD_HOME/runtime"
ln -s "$OC_RUNTIME/node_modules" "$OOD_HOME/runtime/node_modules"
pass=0; fail=0
check() { if eval "$2"; then echo "PASS $1"; pass=$((pass+1)); else echo "FAIL $1"; fail=$((fail+1)); fi; }

echo test-key | bin/ood setup > "$OUT/setup.log" 2>&1
check "setup validates config" "grep -q 'Config valid' $OUT/setup.log"
check "brave key saved private (600)" "[ \"\$(stat -c %a $OOD_HOME/brave-key)\" = 600 ]"
check "gateway token created" "[ -s $OOD_HOME/gateway-token ]"

echo "battery 95" > "$OOD_HOME/fake-power"
bin/ood start > "$OUT/s1.log" 2>&1
check "refuses on battery" "grep -q 'not on the charger' $OUT/s1.log && [ ! -f $OOD_HOME/model.pid ]"
echo "ac 70" > "$OOD_HOME/fake-power"
bin/ood start > "$OUT/s2.log" 2>&1
check "refuses under 80%" "grep -q 'battery at 70%' $OUT/s2.log && [ ! -f $OOD_HOME/model.pid ]"

echo "ac 95" > "$OOD_HOME/fake-power"
export OOD_MODEL_FILE="$OUT/fake.gguf"; touch "$OOD_MODEL_FILE"
timeout 180 bin/ood start > "$OUT/s3.log" 2>&1
check "starts on charger" "grep -q 'Model ready' $OUT/s3.log && grep -q 'Gateway on 127.0.0.1' $OUT/s3.log"
check "model flags: offline, one slot, loopback" "grep -q -- '--offline' $OOD_HOME/llama-args.txt && grep -q -- '-np 1' $OOD_HOME/llama-args.txt && grep -q -- '--host 127.0.0.1' $OOD_HOME/llama-args.txt"
# /proc/net/tcp*: port 18789 = 0x4965. Every listening socket on it must be loopback.
check "gateway listens on loopback only" "python3 -c \"
import sys
rows=[l.split() for f in ('/proc/net/tcp','/proc/net/tcp6') if __import__('os').path.exists(f) for l in open(f).read().splitlines()[1:]]
mine=[r[1] for r in rows if r[1].endswith(':4965') and r[3]=='0A']
ok=mine and all(a.startswith('0100007F') or a.startswith('00000000000000000000000001000000') for a in mine)
sys.exit(0 if ok else 1)\""

export OOD_PLUGINS="$PWD/plugins" OPENCLAW_CONFIG_PATH="$OOD_HOME/openclaw.json5" OPENCLAW_STATE_DIR="$OOD_HOME/state" OOD_MODEL_URL=http://127.0.0.1:8091/v1 BRAVE_API_KEY=test-key
export OPENCLAW_GATEWAY_TOKEN=$(cat "$OOD_HOME/gateway-token")
timeout 120 node "$OOD_HOME/runtime/node_modules/openclaw/openclaw.mjs" agent --agent assistant --message "hello" > "$OUT/turn.log" 2>&1
check "a turn runs through the gateway and the model" "grep -q MOCK_OK $OUT/turn.log"

bin/ood web off >/dev/null; check "web off switch" "[ -f $OOD_HOME/web-off ]"
bin/ood web on >/dev/null; check "web on switch" "[ ! -f $OOD_HOME/web-off ]"
bin/ood meh "picked the wrong file" >/dev/null; check "meh logs feedback" "grep -q 'wrong file' $OOD_HOME/feedback.jsonl"

echo "battery 95" > "$OOD_HOME/fake-power"; sleep 35
check "watchdog unloads the model when unplugged" "[ ! -f $OOD_HOME/model.pid ] && ! curl -sf http://127.0.0.1:8091/health >/dev/null"

bin/ood stop > /dev/null 2>&1; sleep 2
check "stop leaves nothing running" "! curl -sf http://127.0.0.1:18789/ >/dev/null && ! curl -sf http://127.0.0.1:8091/health >/dev/null"
check "nothing written inside the repo" "[ -z \"\$(git status --porcelain --untracked-files=all . | grep -v -E ' agent/(README.md|bin/|config/openclaw.json5|lib/|plugins/ood/|test/)')\" ] && [ \$(ls config | wc -l) = 1 ]"
echo "passed $pass, failed $fail"
[ "$fail" = 0 ]

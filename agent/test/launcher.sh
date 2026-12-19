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
FAKE_FREE=20 bin/ood start > "$OUT/s2b.log" 2>&1
check "refuses under 25% free memory" "grep -q 'only 20% memory free' $OUT/s2b.log && [ ! -f $OOD_HOME/model.pid ]"

# Secrets in the user's shell must never reach what we start.
export GITHUB_TOKEN=ghp_FAKESECRET123 SLACK_TOKEN=xoxp-FAKESECRET456
export OOD_MODEL_FILE="$OUT/fake.gguf"; touch "$OOD_MODEL_FILE"
timeout 180 bin/ood start > "$OUT/s3.log" 2>&1
check "starts on charger" "grep -q 'Model ready' $OUT/s3.log && grep -q 'Gateway on 127.0.0.1' $OUT/s3.log"
check "model flags: offline, one slot, loopback, key, 32K" "grep -q -- '--offline' $OOD_HOME/llama-args.txt && grep -q -- '-np 1' $OOD_HOME/llama-args.txt && grep -q -- '--host 127.0.0.1' $OOD_HOME/llama-args.txt && grep -q -- '--api-key-file' $OOD_HOME/llama-args.txt && grep -q -- '-c 32768' $OOD_HOME/llama-args.txt"
check "model key saved private (600)" "[ \"\$(stat -c %a $OOD_HOME/model-key)\" = 600 ]"
check "model refuses calls without the key" "[ \"\$(curl -s -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:8091/v1/chat/completions -d '{}')\" = 401 ]"
gpid=$(cat $OOD_HOME/gateway.pid); mpid=$(cat $OOD_HOME/model.pid)
check "shell tokens kept out of model and gateway env" "! grep -qa FAKESECRET /proc/$gpid/environ /proc/$mpid/environ && ! (for p in \$(pgrep -x node); do cat /proc/\$p/environ 2>/dev/null; done) | grep -qa FAKESECRET"
check "gateway token not on any command line" "! (for p in \$(pgrep -f openclaw); do tr '\\0' ' ' < /proc/\$p/cmdline; done) | grep -q -- \"\$(cat $OOD_HOME/gateway-token)\""
check "Bonjour off and channels skipped in gateway env" "grep -qa OPENCLAW_DISABLE_BONJOUR=1 /proc/$gpid/environ"
unset GITHUB_TOKEN SLACK_TOKEN
# /proc/net/tcp*: port 18789 = 0x4965. Every listening socket on it must be loopback.
check "gateway listens on loopback only" "python3 -c \"
import sys
rows=[l.split() for f in ('/proc/net/tcp','/proc/net/tcp6') if __import__('os').path.exists(f) for l in open(f).read().splitlines()[1:]]
mine=[r[1] for r in rows if r[1].endswith(':4965') and r[3]=='0A']
ok=mine and all(a.startswith('0100007F') or a.startswith('00000000000000000000000001000000') for a in mine)
sys.exit(0 if ok else 1)\""

export OOD_PLUGINS="$PWD/plugins" OPENCLAW_CONFIG_PATH="$OOD_HOME/openclaw.json5" OPENCLAW_STATE_DIR="$OOD_HOME/state" OOD_MODEL_URL=http://127.0.0.1:8091/v1 OOD_BRAVE_KEY=test-key
export OPENCLAW_GATEWAY_TOKEN=$(cat "$OOD_HOME/gateway-token") OOD_MODEL_KEY=$(cat "$OOD_HOME/model-key")
timeout 120 node "$OOD_HOME/runtime/node_modules/openclaw/openclaw.mjs" agent --agent assistant --message "hello" > "$OUT/turn.log" 2>&1
check "a turn runs through the gateway and the model (with key)" "grep -q MOCK_OK $OUT/turn.log && ! grep bad-key $OOD_HOME/model-requests.jsonl | grep -qv curl/"
check "only our plugin loads, no plugin downloads" "! grep -qiE \"brave-plugin|npm view\" $OOD_HOME/logs/gateway.log && ! pgrep -f \"npm view\" >/dev/null"

bin/ood web off >/dev/null; check "web off switch" "[ -f $OOD_HOME/web-off ]"
bin/ood web on >/dev/null; check "web on switch" "[ ! -f $OOD_HOME/web-off ]"
bin/ood meh "picked the wrong file" >/dev/null; check "meh logs feedback" "grep -q 'wrong file' $OOD_HOME/feedback.jsonl"

echo "battery 95" > "$OOD_HOME/fake-power"; sleep 35
check "watchdog unloads the model when unplugged" "[ ! -f $OOD_HOME/model.pid ] && ! curl -sf http://127.0.0.1:8091/health >/dev/null"

bin/ood stop > /dev/null 2>&1; sleep 2
check "stop leaves nothing running" "! curl -sf http://127.0.0.1:18789/ >/dev/null && ! curl -sf http://127.0.0.1:8091/health >/dev/null"
check "nothing written inside the repo" "[ -z \"\$(git status --porcelain --untracked-files=all . | grep -v -E ' agent/(README.md|bin/|config/openclaw.json5|lib/|plugins/ood/|test/|workspace/)')\" ] && [ \$(ls config | wc -l) = 1 ]"
echo "passed $pass, failed $fail"
[ "$fail" = 0 ]

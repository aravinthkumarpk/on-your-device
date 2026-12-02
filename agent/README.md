# On Your Device local agent (week 1 dogfood)

A local AI agent for your Mac that codes and helps with everyday tasks. The model runs on the Mac. Only scrubbed web search words leave it.

It's [OpenClaw](https://github.com/openclaw/openclaw) (MIT), which runs on the [pi](https://github.com/earendil-works/pi) agent core, plus our profile, our plugin and a launcher.

## What's here

| Path | What it does |
| --- | --- |
| `bin/ood` | Launcher. Safety check, model start and stop, unplug watchdog, gateway, web on/off, feedback |
| `config/openclaw.json5` | Our OpenClaw profile: two agents, tool lists, safe defaults, local model |
| `plugins/ood/` | Our plugin: private web search, Mac health, `/meh` feedback |
| `lib/scrub.mjs` | Removes emails, phone numbers, paths, keys and your private words from search queries |
| `test/` | Fake model and fake Brave server, prompt measurement, launcher tests |

## Two agents

| Agent | Tools | For |
| --- | --- | --- |
| `code` | read, write, edit, apply_patch, ls, exec, process, search_web, web_fetch, mac_health | Coding, running tests, long jobs in the background |
| `assistant` | read, ls, search_web, web_fetch, mac_health | Questions, research, checking the Mac. No shell, no file changes |

Shell commands run under `tools.exec.mode: "ask"`: commands on the allowlist run, anything new asks you first. The model can never use `openclaw`, `gateway`, `plugins`, `skill_workshop`, `skill_library`, `message`, `browser`, `nodes`, `computer` or `automations`, so it can't install skills or plugins, change its own config, or message anyone. No bundled skills are loaded.

## Prompt size (measured with a fake model, 2 Dec 2026)

| Setup | Tools sent | System prompt | Tool schemas | Total (est. tokens, chars / 4) |
| --- | --- | --- | --- | --- |
| Stock OpenClaw, local model | 16 | 21,140 chars | 19,548 chars | about 10,200 |
| Our `code` agent | 10 | 9,286 chars | 8,978 chars | about 4,600 |
| Our `assistant` agent | 5 | 8,561 chars | 2,470 chars | about 2,800 |

Reproduce: `test/run-profile.sh OUTDIR` with `OC` pointing at `openclaw.mjs` (and the stock run in `test/baseline.json5`).

## Web search privacy

1. Only the query goes to Brave, with your key. No chat, files, cookies or device id.
2. The scrubber removes emails, phone numbers, file paths, IPs, keys and tokens, and every word in `~/.ood/private-words.txt`. If that leaves almost nothing, it doesn't search and asks you to reword.
3. The tool result starts with `Searched the web for: "..."`, the exact words sent, plus what was removed.
4. Every search and page fetch is logged in `~/.ood/search-log.jsonl` on the Mac. `ood log` shows the last 20.
5. `ood web off` blocks search and page fetches until `ood web on`.
6. Pages are fetched straight from the site and turned into text on the Mac (OpenClaw `web_fetch`).

The provider is one function in `plugins/ood/index.js`, so swapping Brave for SearXNG, Parallel, Exa or Tavily is a small change.

## Install on your Mac

Needs Node 24.16 or newer, llama.cpp (`llama-server`) and a downloaded model. All three steps below change your Mac, so they need your yes.

```bash
git clone -b claude/local-agent-week1 https://github.com/aravinthkumarpk/on-your-device ~/CascadeProjects/on-your-device-agent
cd ~/CascadeProjects/on-your-device-agent/agent
bin/ood setup      # installs OpenClaw 2026.12.1 into ~/.ood/runtime, asks for your Brave key
bin/ood start      # needs the charger, 80%+ battery, Ollama quit
```

Model choice: 24 GB Macs use Inkling Fast (`LuceLoop-26B-Fast IQ4_NL-16GB`) at 32K context, 16 GB Macs use Inkling 2 Mini GSQ IQ2_S at 16K. Point at any other `.gguf` with `OOD_MODEL_FILE=/path/model.gguf` in `~/.ood/config.env`. The launcher never downloads a model (`--offline`).

Daily use:

```bash
bin/ood chat code        # terminal chat with the coding agent in this folder
bin/ood chat assistant   # terminal chat with the everyday agent
bin/ood start            # browser window (OpenClaw Control UI)
bin/ood meh "it edited the wrong file"   # or /meh in chat
bin/ood stop             # unload the model
```

## Tests

```bash
npm run test:agent                                   # scrubber unit tests
OC=/path/openclaw.mjs agent/test/run-profile.sh /tmp/x    # prompt size, search privacy, web off
OC_RUNTIME=/dir/with/openclaw agent/test/launcher.sh /tmp/y  # launcher with stand-ins for pmset and llama-server
```

## Not in week 1

Grammar-locked tool calls, plan-then-run with git checkpoints, idle unload, our own chat window (AI SDK UI and CopilotKit), connectors, and the 16 GB handoff. See the roadmap.

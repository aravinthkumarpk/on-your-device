// Prints the size of the first model request OpenClaw sent: system prompt and
// tool schemas, in characters and estimated tokens (chars / 4, an estimate).
import fs from "node:fs";
const file = process.argv[2];
const first = JSON.parse(fs.readFileSync(file, "utf8").split("\n")[0]);
const b = first.body;
const text = (c) => typeof c === "string" ? c : (c || []).map(p => p.text || "").join("");
const sys = (b.messages || []).filter(m => m.role === "system" || m.role === "developer").map(m => text(m.content)).join("\n");
const tools = JSON.stringify(b.tools || []);
const est = (n) => Math.round(n / 4);
const out = { tools: (b.tools || []).map(t => t.function?.name), system_chars: sys.length, tool_chars: tools.length,
  est_tokens_system: est(sys.length), est_tokens_tools: est(tools.length), est_tokens_total: est(sys.length + tools.length) };
console.log(JSON.stringify(out, null, 1));
if (process.argv[3]) fs.writeFileSync(process.argv[3], sys);

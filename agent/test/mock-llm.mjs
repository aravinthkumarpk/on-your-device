// Fake OpenAI-compatible model server for tests. Records every request body to
// MOCK_LOG (one JSON per line) and answers from a script: if the last user message
// contains "search:" it asks for web_search once, otherwise it replies with text.
import http from "node:http";
import fs from "node:fs";
const port = Number(process.env.MOCK_PORT || 18555);
const log = process.env.MOCK_LOG || "mock-requests.jsonl";
function lastUser(msgs) {
  for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].role === "user") {
    const c = msgs[i].content; return typeof c === "string" ? c : (c || []).map(p => p.text || "").join(" ");
  }
  return "";
}
http.createServer((req, res) => {
  if (req.method === "GET" && req.url.startsWith("/res/v1/web/search")) {
    const u = new URL(req.url, "http://x");
    fs.appendFileSync(log, JSON.stringify({ brave: true, query: u.searchParams.get("q"), token: req.headers["x-subscription-token"] ? "present" : "missing", cookie: req.headers.cookie || null }) + "\n");
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify({ web: { results: [{ title: "Example result", url: "https://example.com/a", description: "A <b>mock</b> snippet." }] } }));
  }
  if (req.method === "GET" && req.url === "/health") { res.writeHead(200); return res.end('{"status":"ok"}'); }
  if (req.method === "GET") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ data: [{ id: "mock" }], object: "list" })); }
  // Like llama-server --api-key-file: refuse model calls without the key.
  const keyFile = process.env.MOCK_KEY_FILE;
  if (keyFile && fs.existsSync(keyFile)) {
    const want = "Bearer " + fs.readFileSync(keyFile, "utf8").trim();
    if (req.headers.authorization !== want) {
      fs.appendFileSync(log, JSON.stringify({ url: req.url, rejected: "bad-key", auth: (req.headers.authorization || "none").slice(0, 14), ua: req.headers["user-agent"] || "" }) + "\n");
      res.writeHead(401, { "content-type": "application/json" }); return res.end('{"error":"invalid api key"}');
    }
  }
  let body = "";
  req.on("data", d => body += d);
  req.on("end", () => {
    let b = {}; try { b = JSON.parse(body); } catch {}
    fs.appendFileSync(log, JSON.stringify({ url: req.url, body: b }) + "\n");
    const msgs = b.messages || [];
    const toolsSeen = msgs.some(m => m.role === "tool");
    // The real user text may sit before OpenClaw's runtime-context message.
    const u = msgs.filter(m => m.role === "user").map(m => typeof m.content === "string" ? m.content : (m.content || []).map(p => p.text || "").join(" ")).reverse().find(s => /search:/i.test(s)) || lastUser(msgs);
    const tools = (b.tools || []).map(t => t.function?.name);
    let message;
    const m = u.match(/search:[ \t]*([^\n]*)/i);
    if (m && !toolsSeen && tools.includes("search_web")) {
      message = { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "search_web", arguments: JSON.stringify({ query: m[1].trim() }) } }] };
    } else {
      message = { role: "assistant", content: "MOCK_OK tools=" + tools.join(",") };
    }
    const out = { id: "x", object: "chat.completion", created: 0, model: b.model || "mock",
      choices: [{ index: 0, message, finish_reason: message.tool_calls ? "tool_calls" : "stop" }],
      usage: { prompt_tokens: 0, completion_tokens: 1, total_tokens: 1 } };
    if (b.stream) {
      res.writeHead(200, { "content-type": "text/event-stream" });
      const delta = message.tool_calls ? { role: "assistant", tool_calls: message.tool_calls.map((t, i) => ({ index: i, ...t })) } : { role: "assistant", content: message.content };
      res.write("data: " + JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 0, model: out.model, choices: [{ index: 0, delta, finish_reason: null }] }) + "\n\n");
      res.write("data: " + JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 0, model: out.model, choices: [{ index: 0, delta: {}, finish_reason: out.choices[0].finish_reason }], usage: out.usage }) + "\n\n");
      res.end("data: [DONE]\n\n");
    } else { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(out)); }
  });
}).listen(port, "127.0.0.1", () => console.log("mock llm on", port));

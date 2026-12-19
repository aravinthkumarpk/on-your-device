// WebLLM engine (MLC). Open the app with ?engine=webllm to use it.
// It speaks the same message protocol as worker.js, so the rest of the app
// doesn't know which engine runs. Built to compare memory on iPhone Safari
// against transformers.js: same Qwen3.5 models, compiled ahead of time to
// WebGPU kernels instead of running through ONNX Runtime.
//
// Switch, read from this worker's URL:
//   webllm=<model_id>  force a WebLLM model id, like Qwen3-0.6B-q4f16_1-MLC

import { CreateMLCEngine, prebuiltAppConfig } from "https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.89/+esm";

const params = new URLSearchParams(self.location.search);
let engine = null;
let loadedId = null;

const log = (entry) => self.postMessage({ status: "log", entry: { t: Date.now(), host: "huggingface.co", ...entry } });

// Our model list names transformers.js builds. Map each to the same model
// compiled for WebLLM. The 16-bit build needs the GPU's shader-f16 feature.
function webllmId(modelConfig, hasF16) {
  const forced = params.get("webllm");
  if (forced) return forced;
  const id = modelConfig?.id ?? "";
  const size = id.includes("0.8B") ? "0.8B" : id.includes("4B") ? "4B" : "2B";
  const quant = hasF16 && modelConfig?.dtype !== "q4" ? "q4f16_1" : "q4f32_1";
  return `Qwen3.5-${size}-${quant}-MLC`;
}

async function storageNote() {
  try {
    const { usage = 0, quota = 0 } = (await navigator.storage?.estimate?.()) ?? {};
    return { usedGB: +(usage / 1e9).toFixed(2), quotaGB: +(quota / 1e9).toFixed(2) };
  } catch {
    return {};
  }
}

function friendlyError(error) {
  const message = String(error?.message ?? error);
  if (/out of memory|OOM|allocate|Device was lost|device lost/i.test(message)) {
    return "Your device ran out of GPU memory. Close other tabs or pick the smaller model.";
  }
  if (/fetch|network|Load failed/i.test(message)) {
    return "The download kept dropping. A VPN, firewall or patchy Wi-Fi can do this. Try again: finished files are kept.";
  }
  if (/WebGPU|adapter|shader-f16/i.test(message)) {
    return `WebGPU problem: ${message}`;
  }
  return message;
}

async function load(modelConfig) {
  self.postMessage({ status: "loading", data: "Checking WebGPU..." });
  try {
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter) throw new Error("WebGPU is not available in this browser.");
    const hasF16 = adapter.features.has("shader-f16");
    const id = webllmId(modelConfig, hasF16);
    const record = prebuiltAppConfig.model_list.find((m) => m.model_id === id);
    log({ level: "info", event: "load", engine: "webllm", model: id, vramMB: record?.vram_required_MB, shaderF16: hasF16,
      maxBufferMB: Math.round(adapter.limits.maxBufferSize / 1e6), online: navigator.onLine, ...(await storageNote()) });
    if (!record) throw new Error(`WebLLM has no model called ${id}.`);
    if (engine && loadedId === id) {
      self.postMessage({ status: "ready" });
      return;
    }
    self.postMessage({ status: "loading", data: "Downloading the model..." });
    const file = id;
    self.postMessage({ status: "initiate", file, progress: 0 });
    let lastStep = "";
    engine = await CreateMLCEngine(
      id,
      {
        initProgressCallback: (report) => {
          const progress = Math.round((report.progress ?? 0) * 100);
          self.postMessage({ status: "progress", file, progress });
          // One log line per stage (fetching, loading to GPU, compiling shaders).
          const step = String(report.text ?? "").split(/[[(:]/)[0].trim();
          if (step && step !== lastStep) {
            lastStep = step;
            log({ level: "info", event: "step", file: id, message: String(report.text).slice(0, 160) });
          }
        },
      },
      // A smaller context window means a smaller KV cache on the GPU.
      { context_window_size: 2048 },
    );
    loadedId = id;
    self.postMessage({ status: "done", file });
    log({ level: "info", event: "loaded", engine: "webllm", ...(await storageNote()) });
    self.postMessage({ status: "ready" });
  } catch (error) {
    engine = null;
    log({ level: "error", event: "gave-up", message: String(error?.message ?? error) });
    self.postMessage({ status: "error", data: friendlyError(error), kind: /memory|lost/i.test(String(error)) ? "memory" : undefined });
  }
}

function splitThinking(raw) {
  const start = raw.indexOf("<think>");
  const end = raw.indexOf("</think>");
  if (start === -1) return { thought: "", answer: raw };
  if (end > start) return { thought: raw.slice(start + 7, end).trim(), answer: raw.slice(end + 8).trimStart() };
  return { thought: raw.slice(start + 7), answer: raw.slice(0, start) };
}

async function generate(id, turns) {
  if (!engine) {
    self.postMessage({ status: "error", id, data: "The model is not loaded yet." });
    return;
  }
  self.postMessage({ status: "start", id });
  let raw = "";
  let tokens = 0;
  let startTime;
  let tps;
  try {
    // Each request carries the whole chat, so start from a clean slate.
    await engine.resetChat();
    const stream = await engine.chat.completions.create({
      messages: turns,
      stream: true,
      // Qwen team's settings for chat with thinking off.
      temperature: 0.7,
      top_p: 0.8,
      presence_penalty: 1.5,
      max_tokens: 1024,
      extra_body: { enable_thinking: false },
    });
    for await (const chunk of stream) {
      const text = chunk.choices?.[0]?.delta?.content ?? "";
      if (!text) continue;
      startTime ??= performance.now();
      if (tokens++ > 0) tps = (tokens / (performance.now() - startTime)) * 1000;
      raw += text;
      const { thought, answer } = splitThinking(raw);
      self.postMessage({ status: "update", id, output: answer, thought, tps });
    }
    self.postMessage({ status: "complete", id, output: splitThinking(raw).answer });
  } catch (error) {
    self.postMessage({ status: "error", id, data: friendlyError(error) });
  }
}

self.addEventListener("message", (e) => {
  const { type, id, data, model } = e.data;
  if (type === "load") load(model);
  if (type === "generate") generate(id, data);
  if (type === "interrupt") engine?.interruptGenerate();
});

// Memory-light loading for phones.
//
// iPhone Safari kills a tab that goes over its memory limit (about 2 GB,
// often less) and reloads it with no error. Three things pushed us over:
//
// 1. Transformers.js 4.3.2 downloads a file into one big buffer, then hands
//    the browser cache a second copy (`cache.put(new Response(buffer))`).
//    For the 0.8B model that is about 1.2 GB of buffers at the end of the
//    download. We stream the big files into the cache ourselves first, so
//    Transformers.js only ever sees a cache hit and holds one copy.
// 2. Transformers.js always picks ONNX Runtime's Asyncify build. Where the
//    browser supports JSPI, the JSPI build is smaller (17 MB vs 27 MB) and
//    was measured about 730 MB lower at peak on Safari.
// 3. ONNX Runtime's ConstantFolding copies a tied weight into WebAssembly
//    memory, which never shrinks, and puts a second copy on the GPU.
//    Turning that one optimizer off gives identical output.
//
// Sources: transformers.js issue 1883, onnxruntime issue 33793 and
// daveycodez/tanstack-ai-browser issue 27.

/** The big model files for one dtype. Small JSON files are left to Transformers.js. */
export function modelFiles(dtype) {
  const files = [];
  for (const session of ["embed_tokens", "decoder_model_merged"]) {
    files.push(`onnx/${session}_${dtype}.onnx`, `onnx/${session}_${dtype}.onnx_data`);
  }
  return files;
}

/** The cache key Transformers.js looks up for a file (its default remote URL). */
export function cacheUrl(remoteHost, id, file) {
  const host = remoteHost.endsWith("/") ? remoteHost : `${remoteHost}/`;
  return `${host}${id}/resolve/main/${file}`;
}

/**
 * Streams each big file straight into the browser cache, so no file is ever
 * held whole in memory during the download. Files already cached are skipped.
 * A file that fails midway is not stored (cache.put only commits a full body).
 *
 * @param {{ id: string, dtype: string, cache: Cache, fetchFn: typeof fetch,
 *   remoteHost?: string, onProgress?: (p: { file: string, loaded: number, total: number }) => void }} opts
 */
export async function prefetchToCache({ id, dtype, cache, fetchFn, remoteHost = "https://huggingface.co/", onProgress = () => {} }) {
  for (const file of modelFiles(dtype)) {
    const url = cacheUrl(remoteHost, id, file);
    const hit = await cache.match(url);
    if (hit) {
      const size = Number(hit.headers.get("content-length")) || 0;
      onProgress({ file, loaded: size, total: size });
      continue;
    }
    const res = await fetchFn(url);
    if (res.status === 404) continue; // optional file, like a model with no external data
    if (!res.ok || !res.body) throw Object.assign(new Error(`HTTP ${res.status} for ${file}`), { kind: "http", status: res.status });
    const total = Number(res.headers.get("content-length")) || 0;
    let loaded = 0;
    const counted = res.body.pipeThrough(
      new TransformStream({
        transform(chunk, controller) {
          loaded += chunk.byteLength;
          onProgress({ file, loaded, total });
          controller.enqueue(chunk);
        },
      }),
    );
    const headers = new Headers({ "content-type": res.headers.get("content-type") ?? "application/octet-stream" });
    if (total) headers.set("content-length", String(total));
    await cache.put(url, new Response(counted, { status: 200, headers }));
  }
}

/** ONNX Runtime session options that keep WebAssembly memory low. */
export const LOW_MEMORY_SESSION_OPTIONS = {
  extra: { "optimization.disable_specified_optimizers": "ConstantFolding" },
};

/** Point ONNX Runtime at its JSPI build when the browser supports JSPI. Returns the build used. */
export function useJspiBuild(onnxEnv) {
  const version = onnxEnv?.versions?.web;
  if (!version || !onnxEnv.wasm || typeof WebAssembly?.Suspending !== "function") return "asyncify";
  const base = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${version}/dist/`;
  onnxEnv.wasm.wasmPaths = { mjs: `${base}ort-wasm-simd-threaded.jspi.mjs`, wasm: `${base}ort-wasm-simd-threaded.jspi.wasm` };
  return "jspi";
}

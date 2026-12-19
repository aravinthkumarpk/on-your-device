import { describe, expect, it } from 'vitest';
import { cacheUrl, modelFiles, prefetchToCache, useJspiBuild } from '../../public/model-files.js';

class FakeCache {
    store = new Map<string, Response>();
    async match(url: string) {
        return this.store.get(url);
    }
    async put(url: string, res: Response) {
        await res.arrayBuffer().then((b) => this.store.set(url, new Response(b, { headers: { 'content-length': String(b.byteLength) } })));
    }
}

describe('model files', () => {
    it('lists the four big files for a dtype', () => {
        expect(modelFiles('q4f16')).toEqual([
            'onnx/embed_tokens_q4f16.onnx',
            'onnx/embed_tokens_q4f16.onnx_data',
            'onnx/decoder_model_merged_q4f16.onnx',
            'onnx/decoder_model_merged_q4f16.onnx_data',
        ]);
    });

    it('uses the same cache key as Transformers.js', () => {
        expect(cacheUrl('https://huggingface.co/', 'org/m', 'onnx/a.onnx')).toBe('https://huggingface.co/org/m/resolve/main/onnx/a.onnx');
    });

    it('streams missing files into the cache and skips cached ones', async () => {
        const cache = new FakeCache();
        const cached = cacheUrl('https://huggingface.co/', 'org/m', 'onnx/embed_tokens_q4.onnx');
        await cache.put(cached, new Response('cached'));
        const fetched: string[] = [];
        const fetchFn = async (url: string) => {
            fetched.push(url.split('/').pop()!);
            return new Response('x'.repeat(10), { headers: { 'content-length': '10' } });
        };
        const progress: number[] = [];
        await prefetchToCache({ id: 'org/m', dtype: 'q4', cache: cache as unknown as Cache, fetchFn: fetchFn as unknown as typeof fetch, onProgress: (p: { loaded: number }) => progress.push(p.loaded) });
        expect(fetched).toEqual(['embed_tokens_q4.onnx_data', 'decoder_model_merged_q4.onnx', 'decoder_model_merged_q4.onnx_data']);
        expect(cache.store.size).toBe(4);
        expect(progress).toContain(10);
    });

    it('skips an optional file that is missing on the server', async () => {
        const cache = new FakeCache();
        const fetchFn = async (url: string) => (url.endsWith('_data') ? new Response('', { status: 404 }) : new Response('ok'));
        await prefetchToCache({ id: 'org/m', dtype: 'q4', cache: cache as unknown as Cache, fetchFn: fetchFn as unknown as typeof fetch });
        expect(cache.store.size).toBe(2);
    });

    it('keeps the Asyncify build when the browser has no JSPI', () => {
        const env = { versions: { web: '1.31.0' }, wasm: {} as Record<string, unknown> };
        const hasJspi = typeof (WebAssembly as unknown as { Suspending?: unknown }).Suspending === 'function';
        expect(useJspiBuild(env)).toBe(hasJspi ? 'jspi' : 'asyncify');
    });
});

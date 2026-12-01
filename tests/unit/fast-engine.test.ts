import { describe, expect, it, vi } from 'vitest';
import {
    decodeSaved,
    encodeSaved,
    fastEngineModel,
    openaiStreamer,
    preferInkling,
    probeServer,
    sse,
} from '@root/lib/fast-engine';

const stream = (chunks: string[]) =>
    new ReadableStream<Uint8Array>({
        start(c) {
            const enc = new TextEncoder();
            chunks.forEach((x) => c.enqueue(enc.encode(x)));
            c.close();
        },
    });

async function collect<T>(it: AsyncIterable<T>) {
    const out: T[] = [];
    for await (const x of it) out.push(x);
    return out;
}

describe('probeServer', () => {
    it('is ready when /v1/models answers with CORS', async () => {
        const f = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
        expect(await probeServer('http://x', f)).toBe('ready');
    });
    it('is blocked when only a no-cors request gets through', async () => {
        const f = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(new Response(null, { status: 200 }));
        expect(await probeServer('http://x', f)).toBe('blocked');
        expect(f.mock.calls[1][1].mode).toBe('no-cors');
    });
    it('is missing when nothing answers', async () => {
        const f = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
        expect(await probeServer('http://x', f)).toBe('missing');
    });
});

describe('model helpers', () => {
    it('puts Inkling first', () => {
        expect(preferInkling(['qwen3', 'unsloth/Inkling-2-Mini-GGUF:UD-Q4_K_M', 'gemma'])[0]).toMatch(/Inkling/);
    });
    it('labels a Splash model by its short name', () => {
        const m = fastEngineModel('splash', 'unsloth/Inkling-2-Mini-GGUF:UD-Q4_K_M');
        expect(m.label).toBe('Inkling-2-Mini on Splash');
        expect(m.engine).toBe('splash');
        expect(m.tag).toBe('unsloth/Inkling-2-Mini-GGUF:UD-Q4_K_M');
    });
    it('round-trips a saved fast engine and leaves Ollama tags alone', () => {
        const m = fastEngineModel('lmstudio', 'inkling-2-mini');
        expect(decodeSaved(encodeSaved(m))).toEqual({ engine: 'lmstudio', modelId: 'inkling-2-mini' });
        expect(encodeSaved({ ...m, engine: 'ollama', tag: 'qwen3:8b' })).toBe('qwen3:8b');
        expect(decodeSaved('qwen3:8b')).toBeNull();
    });
});

describe('sse', () => {
    it('joins lines split across chunks', async () => {
        const out = await collect(sse(stream(['data: {"a"', ':1}\n\ndata: [DO', 'NE]\n'])));
        expect(out).toEqual(['{"a":1}', '[DONE]']);
    });
});

describe('openaiStreamer', () => {
    const body = (...parts: string[]) => stream(parts.map((p) => `data: ${p}\n\n`));
    it('yields the delta text and stops at [DONE]', async () => {
        const f = vi.fn().mockResolvedValue(
            new Response(body('{"choices":[{"delta":{"content":"Hi"}}]}', '{"choices":[{"delta":{"content":" there"}}]}', '[DONE]', '{"choices":[{"delta":{"content":"late"}}]}')),
        );
        const out = await collect(openaiStreamer('http://x', 'm', { fetchFn: f })([{ role: 'user', content: 'hey' }]));
        expect(out.join('')).toBe('Hi there');
        const sent = JSON.parse(f.mock.calls[0][1].body);
        expect(sent).toMatchObject({ model: 'm', stream: true });
    });
    it('throws a plain error when the server says no', async () => {
        const f = vi.fn().mockResolvedValue(new Response('nope', { status: 500 }));
        await expect(collect(openaiStreamer('http://x', 'm', { fetchFn: f, label: 'Splash' })([]))).rejects.toThrow(/Splash did not answer/);
    });
    it('surfaces an error chunk', async () => {
        const f = vi.fn().mockResolvedValue(new Response(body('{"error":{"message":"out of memory"}}')));
        await expect(collect(openaiStreamer('http://x', 'm', { fetchFn: f })([]))).rejects.toThrow('out of memory');
    });
});

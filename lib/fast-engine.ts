import type { ChatTurn } from '@root/lib/engine';
import type { TextStreamer } from '@root/lib/chrome-bridge';
import type { LocalModel } from '@root/lib/ollama';

/**
 * The fast engine: Splash (Inco AI) or LM Studio running on this Mac, with
 * Inkling 2 Mini and its DFlash2 drafter. Both speak the OpenAI chat API on
 * localhost, so the page talks to them directly, like Ollama. Splash needs an
 * M3 or newer, macOS 26.4+ and 36 GB of memory (48 GB recommended).
 */

export type FastEngineId = 'splash' | 'lmstudio';

export interface FastEngine {
    id: FastEngineId;
    label: string;
    base: string;
    /** Terminal lines that get it running with Inkling 2 Mini. */
    setup: string[];
}

export const FAST_ENGINES: Record<FastEngineId, FastEngine> = {
    splash: {
        id: 'splash',
        label: 'Splash',
        base: 'http://127.0.0.1:8000',
        setup: ['brew install incoai/tap/splash', 'splash serve --model unsloth/Inkling-2-Mini-GGUF:UD-Q4_K_M'],
    },
    lmstudio: {
        id: 'lmstudio',
        label: 'LM Studio',
        base: 'http://127.0.0.1:1234',
        setup: [],
    },
};

/** Smallest Mac memory Splash supports for Inkling 2 Mini at 4 bits. */
export const FAST_ENGINE_MIN_RAM_GB = 36;

type Fetch = typeof fetch;
const loopback = { targetAddressSpace: 'loopback' } as RequestInit;

/**
 * missing  nothing answers on the port
 * blocked  it runs, but doesn't let this site in (no CORS)
 * ready    it runs and lets this site in
 */
export type ServerState = 'missing' | 'blocked' | 'ready';

export async function probeServer(base: string, fetchFn: Fetch = fetch): Promise<ServerState> {
    try {
        const res = await fetchFn(`${base}/v1/models`, { ...loopback, cache: 'no-store' });
        if (res.ok) return 'ready';
    } catch {
        // Not running, or running without CORS. A no-cors request tells them apart.
    }
    try {
        await fetchFn(`${base}/v1/models`, { ...loopback, mode: 'no-cors', cache: 'no-store' });
        return 'blocked';
    } catch {
        return 'missing';
    }
}

/** Model ids the server has loaded or can load. */
export async function listServerModels(base: string, fetchFn: Fetch = fetch): Promise<string[]> {
    const res = await fetchFn(`${base}/v1/models`, { ...loopback, cache: 'no-store' });
    if (!res.ok) return [];
    const body = (await res.json()) as { data?: Array<{ id?: string }> };
    return (body.data ?? []).map((m) => m.id).filter((id): id is string => !!id);
}

/** Puts Inkling first when the server has it, so "Use" picks the right one. */
export function preferInkling(ids: string[]): string[] {
    const rank = (id: string) => (/inkling/i.test(id) ? 0 : 1);
    return [...ids].sort((a, b) => rank(a) - rank(b));
}

/** A model on a fast engine, in the shape the rest of the app uses for local models. */
export function fastEngineModel(engine: FastEngineId, modelId: string): LocalModel {
    const name = modelId.split('/').pop()?.split(':')[0] ?? modelId;
    return {
        tag: modelId,
        label: `${name.replace(/-GGUF$/i, '')} on ${FAST_ENGINES[engine].label}`,
        downloadGB: 0,
        minRamGB: FAST_ENGINE_MIN_RAM_GB,
        note: '',
        engine,
    };
}

/** What we keep in localStorage to reconnect next visit: "splash|<model id>". */
export function encodeSaved(model: LocalModel): string {
    return model.engine && model.engine !== 'ollama' ? `${model.engine}|${model.tag}` : model.tag;
}

export function decodeSaved(saved: string): { engine: FastEngineId; modelId: string } | null {
    const [engine, ...rest] = saved.split('|');
    if ((engine === 'splash' || engine === 'lmstudio') && rest.length) return { engine, modelId: rest.join('|') };
    return null;
}

/** Reads an OpenAI-style server-sent event stream, yielding each data payload. */
export async function* sse(body: ReadableStream<Uint8Array>): AsyncIterable<string> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf('\n')) >= 0) {
            const line = buffer.slice(0, nl).trim();
            buffer = buffer.slice(nl + 1);
            if (line.startsWith('data:')) yield line.slice(5).trim();
        }
    }
    const last = buffer.trim();
    if (last.startsWith('data:')) yield last.slice(5).trim();
}

/** Streams a chat reply from an OpenAI-compatible server on this computer. */
export function openaiStreamer(base: string, model: string, { fetchFn = fetch, label = 'The engine' }: { fetchFn?: Fetch; label?: string } = {}): TextStreamer {
    return async function* (turns: ChatTurn[], signal?: AbortSignal) {
        const res = await fetchFn(`${base}/v1/chat/completions`, {
            ...loopback,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model, messages: turns, stream: true }),
            signal,
        });
        if (!res.ok || !res.body) throw new Error(`${label} did not answer (HTTP ${res.status}). Is it still running?`);
        for await (const data of sse(res.body)) {
            if (data === '[DONE]') return;
            let chunk: { choices?: Array<{ delta?: { content?: string } }>; error?: { message?: string } | string };
            try {
                chunk = JSON.parse(data);
            } catch {
                continue;
            }
            if (chunk.error) throw new Error(typeof chunk.error === 'string' ? chunk.error : chunk.error.message ?? 'The engine sent an error.');
            const piece = chunk.choices?.[0]?.delta?.content;
            if (piece) yield piece;
        }
    };
}

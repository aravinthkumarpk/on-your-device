'use client';

import { useCallback, useState } from 'react';
import { Check, Copy, Loader2, Zap } from 'lucide-react';
import {
    FAST_ENGINES,
    FAST_ENGINE_MIN_RAM_GB,
    fastEngineModel,
    listServerModels,
    preferInkling,
    probeServer,
    type FastEngineId,
    type ServerState,
} from '@root/lib/fast-engine';
import type { LocalModel } from '@root/lib/ollama';

function CopyLine({ text, testId }: { text: string; testId?: string }) {
    const [copied, setCopied] = useState(false);
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        } catch {
            // Clipboard blocked: the text is selectable.
        }
    };
    return (
        <div className="flex items-start gap-2 rounded-lg border border-border bg-secondary/40 p-2">
            <code className="min-w-0 flex-1 select-all whitespace-pre-wrap font-mono text-xs [overflow-wrap:anywhere]" data-testid={testId}>{text}</code>
            <button type="button" onClick={copy} aria-label="Copy command" className="shrink-0 rounded p-1 hover:bg-secondary">
                {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
            </button>
        </div>
    );
}

/**
 * The faster path for big Macs: Inkling 2 Mini on Splash (or LM Studio, which
 * ships Splash), with the DFlash2 drafter. Two lines in Terminal, then Connect.
 */
export function FastEngineSection({ onConnect }: { onConnect: (model: LocalModel) => void }) {
    const [engine, setEngine] = useState<FastEngineId>('splash');
    const [state, setState] = useState<ServerState | 'idle' | 'checking'>('idle');
    const [models, setModels] = useState<string[]>([]);
    const fast = FAST_ENGINES[engine];

    const connect = useCallback(async () => {
        setState('checking');
        const result = await probeServer(fast.base);
        if (result === 'ready') {
            const ids = preferInkling(await listServerModels(fast.base).catch((): string[] => []));
            setModels(ids);
        }
        setState(result);
    }, [fast.base]);

    const pick = (id: FastEngineId) => {
        setEngine(id);
        setState('idle');
        setModels([]);
    };

    return (
        <details className="rounded-lg border border-border p-3 text-sm" data-testid="fast-engine">
            <summary className="flex cursor-pointer items-center gap-2 font-medium">
                <Zap className="size-4 shrink-0" aria-hidden /> Faster: Inkling 2 Mini with Splash
            </summary>
            <div className="mt-3 space-y-3">
                <p className="text-muted-foreground">
                    Splash runs Inkling with a drafter that guesses ahead, so replies come faster with the same answers.
                    It needs an M3 or newer Mac with {FAST_ENGINE_MIN_RAM_GB} GB of memory or more (48 GB is best) and macOS 26.4.
                </p>

                <div className="flex gap-2" role="radiogroup" aria-label="Fast engine">
                    {(Object.keys(FAST_ENGINES) as FastEngineId[]).map((id) => (
                        <button
                            key={id}
                            type="button"
                            role="radio"
                            aria-checked={engine === id}
                            onClick={() => pick(id)}
                            className={`rounded-lg border px-3 py-1.5 transition-[transform,border-color] duration-150 ease-out active:scale-[0.97] ${engine === id ? 'border-primary bg-primary/5' : 'border-border hover:bg-secondary/50'}`}
                        >
                            {FAST_ENGINES[id].label}
                        </button>
                    ))}
                </div>

                {engine === 'splash' ? (
                    <ol className="space-y-2">
                        <li>1. Install Splash and start Inkling in Terminal. The first start downloads about 17 GB.</li>
                        {fast.setup.map((line, i) => <li key={line}><CopyLine text={line} testId={`splash-line-${i}`} /></li>)}
                        <li>2. Leave that Terminal window open, then press Connect.</li>
                    </ol>
                ) : (
                    <ol className="space-y-2">
                        <li>1. In LM Studio, download Inkling 2 Mini and load it with the Splash engine.</li>
                        <li>2. Open the Developer tab, turn on <span className="font-medium">Enable CORS</span>, and start the server on port 1234.</li>
                        <li>3. Press Connect.</li>
                    </ol>
                )}

                {state !== 'ready' && (
                    <button
                        type="button"
                        onClick={connect}
                        disabled={state === 'checking'}
                        className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-primary-foreground transition-transform duration-150 ease-out active:scale-[0.97] disabled:opacity-60"
                    >
                        {state === 'checking' && <Loader2 className="size-4 animate-spin" aria-hidden />} Connect to {fast.label}
                    </button>
                )}

                <div aria-live="polite">
                    {state === 'missing' && (
                        <p className="text-muted-foreground">Nothing answers on {fast.base.replace('http://', '')}. Is {fast.label} running? If Chrome asked about local network access, click Allow.</p>
                    )}
                    {state === 'blocked' && (
                        <p className="text-muted-foreground" data-testid="fast-blocked">
                            {fast.label} is running, but it doesn&apos;t let web pages talk to it.
                            {engine === 'splash'
                                ? ' Splash has no setting for that yet. Use LM Studio instead: it ships the same Splash engine and has an Enable CORS switch.'
                                : ' Turn on Enable CORS in the Developer tab, then press Connect again.'}
                        </p>
                    )}
                    {state === 'ready' && models.length === 0 && (
                        <p className="text-muted-foreground">{fast.label} is connected but has no model loaded. Load Inkling 2 Mini, then press Connect again.</p>
                    )}
                    {state === 'ready' && models.length > 0 && (
                        <div className="space-y-2">
                            <p className="flex items-center gap-2"><Check className="size-4 text-primary" aria-hidden /> Connected to {fast.label}.</p>
                            {models.slice(0, 4).map((id) => (
                                <button
                                    key={id}
                                    type="button"
                                    onClick={() => onConnect(fastEngineModel(engine, id))}
                                    className="block w-full rounded-lg border border-border px-3 py-2 text-left transition-transform duration-150 ease-out hover:bg-secondary/50 active:scale-[0.97]"
                                >
                                    Use {id}
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        </details>
    );
}

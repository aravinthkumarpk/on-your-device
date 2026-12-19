'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@root/components/ui/dialog';
import {
    RAM_CHOICES,
    allowSiteCommand,
    serveCommand,
    hasModel,
    isSafari,
    listLocalModels,
    fallbackFor,
    isOllamaTag,
    localModelFor,
    pickLocalModel,
    suggestedModels,
    probeOllama,
    pullModel,
    type LocalModel,
    type OllamaState,
} from '@root/lib/ollama';
import { formatBytes } from '@root/lib/download';
import { cn } from '@root/lib/utils';

type Step = 'checking' | 'missing' | 'blocked' | 'pick' | 'pulling' | 'failed';

/**
 * The 3-action upgrade: install Ollama, paste one line, click Allow.
 * The panel watches for Ollama, picks a model from the Mac's memory size,
 * downloads it through Ollama's API, and hands the chat over.
 */
export function LocalEnginePanel({
    open,
    onOpenChange,
    onConnect,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onConnect: (model: LocalModel) => void;
}) {
    const [step, setStep] = useState<Step>('checking');
    const [ram, setRam] = useState<number | null>(null);
    const [installed, setInstalled] = useState<string[]>([]);
    const [progress, setProgress] = useState<{ completed: number; total: number; status: string } | null>(null);
    const [failure, setFailure] = useState<string | null>(null);
    const [chosen, setChosen] = useState<LocalModel | null>(null);
    const [customTag, setCustomTag] = useState('');
    const [copied, setCopied] = useState(false);
    const [origin, setOrigin] = useState('');
    const [safari, setSafari] = useState(false);
    const abortRef = useRef<AbortController | null>(null);

    useEffect(() => {
        setOrigin(window.location.origin);
        setSafari(isSafari(navigator.userAgent));
    }, []);

    // Watch for Ollama while the panel is open and not yet connected. Checks
    // start every 2 seconds and slow down to every 15, so a closed port doesn't
    // flood the console. Coming back to the tab checks right away, which is
    // when someone has just installed or opened Ollama.
    useEffect(() => {
        if (!open || step === 'pick' || step === 'pulling') return;
        let stopped = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let delay = 2000;
        const check = async () => {
            clearTimeout(timer);
            if (document.visibilityState === 'hidden') return;
            const state: OllamaState = await probeOllama();
            if (stopped) return;
            if (state === 'ready') {
                setInstalled(await listLocalModels().catch(() => []));
                setStep('pick');
                return;
            }
            if (step !== 'failed') setStep(state);
            timer = setTimeout(check, delay);
            delay = Math.min(delay * 1.5, 15000);
        };
        const onReturn = () => {
            if (document.visibilityState !== 'visible') return;
            delay = 2000;
            check();
        };
        check();
        document.addEventListener('visibilitychange', onReturn);
        window.addEventListener('focus', onReturn);
        return () => {
            stopped = true;
            clearTimeout(timer);
            document.removeEventListener('visibilitychange', onReturn);
            window.removeEventListener('focus', onReturn);
        };
    }, [open, step]);

    useEffect(() => () => abortRef.current?.abort(), []);

    const command = allowSiteCommand(origin);
    const copy = useCallback(async () => {
        try {
            await navigator.clipboard.writeText(command);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        } catch {
            // Clipboard blocked: the text is selectable.
        }
    }, [command]);

    const model = ram ? pickLocalModel(ram) : null;
    const fallback = model ? fallbackFor(model) : undefined;
    const others = installed.filter((t) => !(model && hasModel([t], model.tag)) && !(fallback && hasModel([t], fallback.tag)));
    const tag = customTag.trim();

    const download = async (m: LocalModel) => {
        if (hasModel(installed, m.tag)) {
            onConnect(m);
            return;
        }
        setChosen(m);
        setStep('pulling');
        setFailure(null);
        setProgress({ completed: 0, total: m.downloadGB * 1e9, status: 'Starting...' });
        abortRef.current = new AbortController();
        try {
            await pullModel(m.tag, (p) => setProgress({ ...p, total: p.total || m.downloadGB * 1e9 }), {
                signal: abortRef.current.signal,
            });
            onConnect(m);
        } catch (e) {
            if (abortRef.current?.signal.aborted) return;
            setFailure(e instanceof Error ? e.message : String(e));
            setStep('failed');
        }
    };

    const percent = progress && progress.total ? Math.floor((progress.completed / progress.total) * 100) : 0;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle>Use a bigger model with Ollama</DialogTitle>
                    <DialogDescription>
                        Ollama runs bigger models on your Mac. It stays on your computer, like everything else here.
                    </DialogDescription>
                </DialogHeader>

                {safari ? (
                    <p className="text-sm">Safari blocks web pages from talking to apps on your Mac. Open this page in Chrome to connect Ollama.</p>
                ) : (
                    <div className="space-y-4 text-sm" aria-live="polite">
                        {step === 'checking' && (
                            <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden /> Looking for Ollama...</p>
                        )}

                        {step === 'missing' && (
                            <ol className="space-y-3">
                                <li>
                                    <span className="font-medium">1. Install Ollama</span>
                                    <a
                                        href="https://ollama.com/download"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="mt-2 flex w-fit items-center gap-2 rounded-lg bg-primary px-4 py-2 text-primary-foreground transition-transform duration-150 ease-out active:scale-[0.97]"
                                    >
                                        <Download className="size-4" aria-hidden /> Get Ollama
                                    </a>
                                </li>
                                <li className="flex items-center gap-2 text-muted-foreground">
                                    <Loader2 className="size-4 animate-spin" aria-hidden /> Watching for it. This moves on by itself once Ollama is open.
                                </li>
                            </ol>
                        )}

                        {step === 'blocked' && (
                            <div className="space-y-3">
                                <p className="flex items-center gap-2 text-muted-foreground"><Check className="size-4 text-primary" aria-hidden /> Ollama is running on this Mac.</p>
                                <p><span className="font-medium">Let this site talk to it.</span> Paste this in Terminal. It also restarts Ollama.</p>
                                <div className="flex items-start gap-2 rounded-lg border border-border bg-secondary/40 p-2">
                                    <code className="min-w-0 flex-1 select-all whitespace-pre-wrap font-mono text-xs [overflow-wrap:anywhere]" data-testid="allow-command">{command}</code>
                                    <button type="button" onClick={copy} aria-label="Copy command" className="shrink-0 rounded p-1 hover:bg-secondary">
                                        {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                                    </button>
                                </div>
                                <p className="text-muted-foreground">If Chrome asks to let this site reach devices on your local network, click Allow. This moves on by itself once it works.</p>
                                <details className="rounded-lg border border-border p-3" data-testid="ollama-help">
                                    <summary className="cursor-pointer font-medium">Pasted it and still stuck here?</summary>
                                    <ul className="mt-2 space-y-2 text-muted-foreground">
                                        <li>
                                            <span className="text-foreground">Started Ollama from Terminal or Homebrew?</span> The paste above only reaches the Ollama app. Stop it, then start it with this site allowed:
                                            <code className="mt-1 block select-all whitespace-pre-wrap rounded bg-secondary/60 p-2 font-mono text-xs [overflow-wrap:anywhere]" data-testid="serve-command">{serveCommand(origin)}</code>
                                        </li>
                                        <li>
                                            <span className="text-foreground">Clicked Block by mistake?</span> Click the icon left of the address bar, open Site settings, and set Local network access to Allow.
                                        </li>
                                        <li>
                                            <span className="text-foreground">Restarted your Mac?</span> The setting resets. Paste the line again.
                                        </li>
                                    </ul>
                                </details>
                            </div>
                        )}

                        {step === 'pick' && (
                            <div className="space-y-3">
                                <p className="font-medium">Connected. Which Mac do you have?</p>
                                <div className="grid grid-cols-5 gap-2" role="radiogroup" aria-label="Mac memory">
                                    {RAM_CHOICES.map((gb) => (
                                        <button
                                            key={gb}
                                            type="button"
                                            role="radio"
                                            aria-checked={ram === gb}
                                            onClick={() => setRam(gb)}
                                            className={cn(
                                                'rounded-lg border px-2 py-2 tabular-nums transition-[transform,border-color] duration-150 ease-out active:scale-[0.97]',
                                                ram === gb ? 'border-primary bg-primary/5' : 'border-border hover:bg-secondary/50',
                                            )}
                                        >
                                            {gb === 48 ? '48+' : gb} GB
                                        </button>
                                    ))}
                                </div>
                                <p className="text-xs text-muted-foreground">Apple menu, About This Mac, Memory.</p>
                                {model && (
                                    <button
                                        type="button"
                                        onClick={() => download(model)}
                                        className="w-full rounded-xl bg-primary px-4 py-3 text-left text-primary-foreground transition-transform duration-150 ease-out active:scale-[0.97]"
                                    >
                                        <span className="block font-medium">
                                            {hasModel(installed, model.tag) ? `Use ${model.label}` : `Download ${model.label}`}
                                        </span>
                                        <span className="block text-xs opacity-75">
                                            {hasModel(installed, model.tag) ? 'Already on this Mac.' : `${formatBytes(model.downloadGB * 1e9)}. ${model.note}`}
                                        </span>
                                    </button>
                                )}
                                {fallback && (
                                    <button
                                        type="button"
                                        onClick={() => download(fallback)}
                                        className="w-full rounded-lg px-1 text-left text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                                    >
                                        {hasModel(installed, fallback.tag)
                                            ? `Use ${fallback.label} instead`
                                            : `Or download ${fallback.label} (${formatBytes(fallback.downloadGB * 1e9)}). ${fallback.note}`}
                                    </button>
                                )}
                                <details className="rounded-lg border border-border/60 px-3 py-2">
                                    <summary className="cursor-pointer text-muted-foreground">Pick a different model</summary>
                                    <div className="mt-2 space-y-2">
                                        {others.length > 0 && (
                                            <div className="flex flex-wrap gap-2" aria-label="Models already on this Mac">
                                                {others.map((t) => (
                                                    <button key={t} type="button" onClick={() => download(localModelFor(t))} className="rounded-full border border-border px-3 py-1 hover:bg-secondary/50">
                                                        Use {t}
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                        <form
                                            className="flex gap-2"
                                            onSubmit={(e) => {
                                                e.preventDefault();
                                                if (isOllamaTag(tag)) download(localModelFor(tag));
                                            }}
                                        >
                                            <input
                                                value={customTag}
                                                onChange={(e) => setCustomTag(e.target.value)}
                                                placeholder="Any Ollama model, like qwen3.6:35b-a3b"
                                                aria-label="Ollama model name"
                                                className="min-w-0 flex-1 rounded-lg border border-border bg-background px-2 py-1.5"
                                            />
                                            <button type="submit" disabled={!isOllamaTag(tag)} className="rounded-lg border border-border px-3 py-1.5 disabled:opacity-50">
                                                Get
                                            </button>
                                        </form>
                                        <p className="text-xs text-muted-foreground">Models you pick yourself get plain chat, without tools. We haven&apos;t tested them.</p>
                                    </div>
                                </details>
                            </div>
                        )}

                        {step === 'pulling' && progress && (
                            <div className="space-y-2">
                                <p className="font-medium">Downloading {chosen?.label} through Ollama</p>
                                <div role="progressbar" aria-label="Ollama download" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-2 overflow-hidden rounded-full bg-secondary">
                                    <div className="h-full w-full origin-left rounded-full bg-primary transition-transform duration-300 ease-linear" style={{ transform: `scaleX(${percent / 100})` }} />
                                </div>
                                <p className="tabular-nums text-muted-foreground">
                                    {progress.completed > 0 ? `${formatBytes(progress.completed)} of ${formatBytes(progress.total)}` : progress.status}
                                </p>
                                <p className="text-xs text-muted-foreground">You can keep chatting with the browser model meanwhile.</p>
                            </div>
                        )}

                        {step === 'failed' && (
                            <div role="alert" className="space-y-2">
                                <p className="font-medium">The download stopped</p>
                                <p className="text-muted-foreground">{failure}</p>
                                <button type="button" onClick={() => chosen && download(chosen)} className="rounded-lg border border-border px-3 py-1.5">
                                    Resume
                                </button>
                            </div>
                        )}
                    </div>
                )}

                <p className="text-xs text-muted-foreground">
                    Picks: {suggestedModels().map((m) => `${m.minRamGB === 48 ? '48+' : m.minRamGB} GB ${m.label}`).join(', ')}.
                </p>
            </DialogContent>
        </Dialog>
    );
}

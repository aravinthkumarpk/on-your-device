import { describe, expect, it } from 'vitest';
import { appendLog, diagnose, formatEntry, logReport, type LogEntry } from '@root/lib/download-log';

const t = Date.UTC(2026, 10, 25, 10, 31, 2);

describe('download log', () => {
    it('formats one readable line', () => {
        const line = formatEntry({ t, level: 'warn', event: 'dropped', file: 'model.onnx_data', host: 'huggingface.co', kind: 'network', loaded: 412e6, total: 1203.4e6, attempt: 2, message: 'network error' });
        expect(line).toBe('10:31:02 warn dropped model.onnx_data at 412.0 MB of 1203.4 MB (connection dropped, try 2, huggingface.co): network error');
    });

    it('keeps only the newest entries', () => {
        let log: LogEntry[] = [];
        for (let i = 0; i < 5; i++) log = appendLog(log, { t: i, level: 'info', event: `e${i}` }, 3);
        expect(log.map((e) => e.event)).toEqual(['e2', 'e3', 'e4']);
    });

    it('blames the network path when drops happen midway', () => {
        const log: LogEntry[] = [
            { t, level: 'warn', event: 'dropped', kind: 'network', loaded: 4e8, total: 1e9 },
            { t, level: 'info', event: 'resumed', loaded: 4e8, total: 1e9 },
        ];
        expect(diagnose(log)).toMatch(/dropped 1 time midway and resumed 1.*VPN/);
    });

    it('calls out a block when nothing ever arrives', () => {
        expect(diagnose([{ t, level: 'error', event: 'request-failed', kind: 'network' }])).toMatch(/blocking huggingface.co/);
    });

    it('uses the reachability probe to say which kind of block', () => {
        const failed: LogEntry = { t, level: 'error', event: 'request-failed', kind: 'network' };
        expect(diagnose([failed, { t, level: 'warn', event: 'probe', reachable: true }])).toMatch(/answering in its place/);
        expect(diagnose([failed, { t, level: 'warn', event: 'probe', reachable: false }])).toMatch(/cannot be reached/);
    });

    it('says nothing when all went well', () => {
        expect(diagnose([{ t, level: 'info', event: 'done' }])).toBeNull();
    });

    it('builds the copied report with the guess on top', () => {
        const report = logReport([{ t, level: 'error', event: 'request-failed', kind: 'storage' }], { model: 'Qwen3.5 2B', empty: undefined });
        expect(report.split('\n').slice(0, 3)).toEqual(['OnYourDevice download log', 'model: Qwen3.5 2B', 'Likely cause: The browser ran out of disk space for the model.']);
    });
});

describe('diagnoseChecks', () => {
    const fail = { t: 0, level: 'warn' as const, event: 'request-failed', file: 'preprocessor_config.json', kind: 'network' as const, attempt: 1, message: 'Failed to fetch' };
    const check = (name: string, ok: boolean, message = ok ? 'HTTP 200' : 'TypeError: Failed to fetch') =>
        ({ t: 0, level: 'info' as const, event: 'check', check: name, ok, message });

    it('blames an extension or setting when every cross-origin request fails', () => {
        const log = [fail, check('same-origin', true), check('cdn', false), check('hf-api', false), check('hf-file', false), check('hf-no-cors', true, 'opaque')];
        expect(diagnose(log)).toMatch(/extension/);
    });

    it('blames a block on huggingface.co when other sites work', () => {
        const log = [fail, check('cdn', true), check('hf-api', false), check('hf-file', false)];
        expect(diagnose(log)).toMatch(/requests to huggingface\.co are blocked/);
    });

    it('blames a download-filtering proxy when the API works but files fail', () => {
        const log = [fail, check('cdn', true), check('hf-api', true), check('hf-first-hop', false), check('hf-file', false)];
        expect(diagnose(log)).toMatch(/file downloads are blocked/);
    });

    it('points at the Local network access switch when Chrome denies it', () => {
        const log = [fail, check('hf-file', false), check('lna', false, 'Local network access permission: denied')];
        expect(diagnose(log)).toMatch(/Local network access to Allow/);
    });

    it('says it may have been temporary when the file check works', () => {
        expect(diagnose([fail, check('hf-file', true)])).toMatch(/temporary/);
    });
});

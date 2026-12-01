import { expect, test, type Page } from '@playwright/test';
import { fakeOllama } from './fake-ollama';
import { input, startFresh } from './helpers';

// A stand-in Splash on 127.0.0.1:8000 that speaks the OpenAI chat API.
async function fakeSplash(page: Page, mode: { value: 'ready' | 'blocked' }) {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
    await page.route('http://127.0.0.1:8000/**', async (route) => {
        const req = route.request();
        // Like a blocked Ollama: CORS requests (with an Origin) fail, a no-cors GET gets through.
        if (mode.value === 'blocked' && req.headers()['origin']) return route.abort('failed');
        if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
        const headers = mode.value === 'ready' ? cors : {};
        if (req.url().endsWith('/v1/models')) {
            return route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify({ data: [{ id: 'other-model' }, { id: 'unsloth/Inkling-2-Mini-GGUF:UD-Q4_K_M' }] }) });
        }
        if (req.url().endsWith('/v1/chat/completions')) {
            const pieces = ['Hello', ' from', ' Splash.'];
            const body = pieces.map((p) => `data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`).join('') + 'data: [DONE]\n\n';
            return route.fulfill({ status: 200, headers: { ...headers, 'Content-Type': 'text/event-stream' }, body });
        }
        return route.fulfill({ status: 404, headers });
    });
}

test('connects to Splash, chats through it, and reconnects next visit', async ({ page }) => {
    await fakeOllama(page, 'missing');
    const splash = { value: 'blocked' as 'ready' | 'blocked' };
    await fakeSplash(page, splash);
    await startFresh(page);

    await page.getByRole('button', { name: 'Bigger model' }).click();
    await page.getByText('Faster: Inkling 2 Mini with Splash').click();
    await expect(page.getByTestId('splash-line-0')).toHaveText('brew install incoai/tap/splash');
    await expect(page.getByTestId('splash-line-1')).toContainText('splash serve --model unsloth/Inkling-2-Mini-GGUF');

    // Running but no CORS: point to LM Studio, which has the switch.
    await page.getByRole('button', { name: 'Connect to Splash' }).click();
    await expect(page.getByTestId('fast-blocked')).toContainText('Use LM Studio instead');

    splash.value = 'ready';
    await page.getByRole('button', { name: 'Connect to Splash' }).click();
    // Inkling is listed first.
    const first = page.getByRole('button', { name: /^Use / }).first();
    await expect(first).toHaveText('Use unsloth/Inkling-2-Mini-GGUF:UD-Q4_K_M');
    await first.click();

    await expect(page.getByTestId('model-chip')).toContainText('Inkling-2-Mini on Splash');
    await expect(page.getByTestId('model-chip')).not.toContainText('(Ollama)');

    await input(page).fill('hi');
    await input(page).press('Enter');
    await expect(page.getByText('Hello from Splash.')).toBeVisible();
    await expect(page.getByText(/Answered by Splash/)).toBeVisible();

    await page.reload();
    await expect(page.getByTestId('model-chip')).toContainText('Inkling-2-Mini on Splash');
    await page.getByRole('button', { name: 'Stop using the fast engine' }).click();
    await expect(page.getByTestId('model-chip')).toHaveText('Qwen3.5 2B');
});

test('LM Studio steps mention the CORS switch', async ({ page }) => {
    await fakeOllama(page, 'missing');
    await startFresh(page);
    await page.getByRole('button', { name: 'Bigger model' }).click();
    await page.getByText('Faster: Inkling 2 Mini with Splash').click();
    await page.getByRole('radio', { name: 'LM Studio' }).click();
    await expect(page.getByText('Enable CORS')).toBeVisible();
    await page.getByRole('button', { name: 'Connect to LM Studio' }).click();
    await expect(page.getByText(/Nothing answers on 127\.0\.0\.1:1234/)).toBeVisible();
});

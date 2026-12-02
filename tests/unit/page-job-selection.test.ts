import { describe, expect, it, vi } from 'vitest';
import { createPageJobHandler, type PageJobDeps } from '../../src/background/page-job';
import { createTranslationGate } from '../../src/background/translation-gate';
import type {
  TranslateOptions,
  TranslationInput,
  TranslationProvider,
  TranslationResult,
} from '../../src/core/translation-provider';
import type { TranslationSettings } from '../../src/core/types';
import {
  MAX_OUTPUT_CHARS,
  PAGE_JOB_PORT_NAME,
  SELECTION_JOB_PORT_NAME,
} from '../../src/shared/page-messages';
import type { PortLike, PortSenderLike } from '../../src/shared/port-like';

const RUNTIME_ID = 'mjkoppimccgajnabfeheglepjapkchlk';
const JOB_ID = '0b9a6c1e-2f3d-4a5b-8c7d-9e0f1a2b3c4d';
const SEL_JOB_ID = '1c0b7d2f-3a4e-4b6c-9d8e-0f1a2b3c4d5e';
const TRANSLATED = 'O dragão dormia.';

const SETTINGS: TranslationSettings = {
  schemaVersion: 1,
  endpoint: 'http://localhost:11434',
  model: 'translategemma:4b',
  sourceLanguage: 'en',
  targetLanguage: 'pt-BR',
};

const VALID_SENDER: PortSenderLike = {
  id: RUNTIME_ID,
  url: 'https://example.com/novel',
  frameId: 0,
  documentId: 'DOC-7',
  documentLifecycle: 'active',
  tab: { id: 7 },
};

interface FakePort extends PortLike {
  sent: unknown[];
  disconnect: ReturnType<typeof vi.fn<() => void>>;
  emit(message: unknown): void;
  close(): void;
  listenerCount(): number;
}

function createFakePort(name: string, sender: PortSenderLike | null = VALID_SENDER): FakePort {
  const messageListeners = new Set<(message: unknown) => void>();
  const disconnectListeners = new Set<() => void>();
  let closed = false;
  const sent: unknown[] = [];
  return {
    name,
    ...(sender !== null ? { sender } : {}),
    sent,
    postMessage(message: unknown) {
      if (closed) throw new Error('Attempting to use a disconnected port object');
      sent.push(message);
    },
    disconnect: vi.fn(() => {
      closed = true;
    }),
    onMessage: {
      addListener: (listener) => messageListeners.add(listener),
      removeListener: (listener) => messageListeners.delete(listener),
    },
    onDisconnect: {
      addListener: (listener) => disconnectListeners.add(listener),
      removeListener: (listener) => disconnectListeners.delete(listener),
    },
    emit(message) {
      for (const listener of [...messageListeners]) listener(message);
    },
    close() {
      closed = true;
      for (const listener of [...disconnectListeners]) listener();
    },
    listenerCount: () => messageListeners.size + disconnectListeners.size,
  };
}

interface PendingCall {
  input: TranslationInput;
  options: TranslateOptions | undefined;
  resolve(result: TranslationResult): void;
}

function setup(overrides: Partial<PageJobDeps> = {}, settings: TranslationSettings = SETTINGS) {
  const calls: PendingCall[] = [];
  const provider: TranslationProvider = {
    translate: (input, options) =>
      new Promise<TranslationResult>((resolve) => {
        calls.push({ input, options, resolve });
      }),
  };
  const handler = createPageJobHandler({
    runtimeId: RUNTIME_ID,
    isInjectedDocument: (tabId, documentId) => tabId === 7 && documentId === 'DOC-7',
    loadSettings: async () => settings,
    createProvider: () => provider,
    gate: createTranslationGate(16),
    ...overrides,
  });
  return { handler, calls };
}

const unit = (unitId: string, jobId = SEL_JOB_ID, text = 'The dragon slept.') => ({
  type: 'job:unit',
  jobId,
  unitId,
  text,
});

const flush = async () => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

const done = (text = TRANSLATED): TranslationResult => ({ ok: true, text, durationMs: 1 });

describe('createPageJobHandler — Port de seleção: confiança', () => {
  it('aceita a Port de seleção de um remetente confiável', () => {
    const { handler } = setup();
    const port = createFakePort(SELECTION_JOB_PORT_NAME);
    handler(port);
    expect(port.disconnect).not.toHaveBeenCalled();
    expect(port.listenerCount()).toBe(2);
  });

  it('continua recusando nome de Port desconhecido', () => {
    const { handler } = setup();
    const port = createFakePort('lerium:outra');
    handler(port);
    expect(port.disconnect).toHaveBeenCalledTimes(1);
  });

  const untrusted: [string, PortSenderLike | null][] = [
    ['sem sender', null],
    ['outra extensão', { ...VALID_SENDER, id: 'abcdefghijklmnopabcdefghijklmnop' }],
    ['frame que não é o principal', { ...VALID_SENDER, frameId: 3 }],
    ['documento diferente do registrado', { ...VALID_SENDER, documentId: 'DOC-OLD' }],
    ['documento não ativo', { ...VALID_SENDER, documentLifecycle: 'prerender' }],
    ['url não web', { ...VALID_SENDER, url: 'chrome-extension://x/popup.html' }],
  ];
  it.each(untrusted)('recusa remetente não confiável: %s', (_label, sender) => {
    const { handler } = setup();
    const port = createFakePort(SELECTION_JOB_PORT_NAME, sender);
    handler(port);
    expect(port.disconnect).toHaveBeenCalledTimes(1);
    expect(port.listenerCount()).toBe(0);
  });
});

describe('createPageJobHandler — página e seleção na mesma aba', () => {
  it('convivem: nenhuma derruba a outra', async () => {
    const { handler, calls } = setup();
    const page = createFakePort(PAGE_JOB_PORT_NAME);
    handler(page);
    const selection = createFakePort(SELECTION_JOB_PORT_NAME);
    handler(selection);
    expect(page.disconnect).not.toHaveBeenCalled();
    expect(selection.disconnect).not.toHaveBeenCalled();

    page.emit(unit('p', JOB_ID));
    selection.emit(unit('s'));
    await flush();
    expect(calls).toHaveLength(2);
    expect(calls.every((call) => !call.options!.signal!.aborted)).toBe(true);
  });

  it('seleção aberta antes da página também não é derrubada por ela', () => {
    const { handler } = setup();
    const selection = createFakePort(SELECTION_JOB_PORT_NAME);
    handler(selection);
    const page = createFakePort(PAGE_JOB_PORT_NAME);
    handler(page);
    expect(selection.disconnect).not.toHaveBeenCalled();
    expect(page.disconnect).not.toHaveBeenCalled();
  });

  it('segunda Port de seleção derruba só a anterior de seleção', async () => {
    const { handler, calls } = setup();
    const page = createFakePort(PAGE_JOB_PORT_NAME);
    handler(page);
    const first = createFakePort(SELECTION_JOB_PORT_NAME);
    handler(first);
    page.emit(unit('p', JOB_ID));
    first.emit(unit('a'));
    await flush();
    const pageSignal = calls[0]!.options!.signal!;
    const firstSignal = calls[1]!.options!.signal!;

    const second = createFakePort(SELECTION_JOB_PORT_NAME);
    handler(second);
    expect(first.disconnect).toHaveBeenCalledTimes(1);
    expect(firstSignal.aborted).toBe(true);
    expect(page.disconnect).not.toHaveBeenCalled();
    expect(pageSignal.aborted).toBe(false);
    expect(second.disconnect).not.toHaveBeenCalled();
  });

  it('desconectar a seleção aborta só a requisição dela', async () => {
    const { handler, calls } = setup();
    const page = createFakePort(PAGE_JOB_PORT_NAME);
    handler(page);
    const selection = createFakePort(SELECTION_JOB_PORT_NAME);
    handler(selection);
    page.emit(unit('p', JOB_ID));
    selection.emit(unit('s'));
    await flush();

    selection.close();
    expect(calls[1]!.options!.signal!.aborted).toBe(true);
    expect(calls[0]!.options!.signal!.aborted).toBe(false);

    calls[0]!.resolve(done());
    await flush();
    expect(page.sent).toHaveLength(1);
  });

  it('desconectar a Port velha de seleção não remove a nova do registro', () => {
    const { handler } = setup();
    const first = createFakePort(SELECTION_JOB_PORT_NAME);
    handler(first);
    const second = createFakePort(SELECTION_JOB_PORT_NAME);
    handler(second);
    first.close();
    const third = createFakePort(SELECTION_JOB_PORT_NAME);
    handler(third);
    expect(second.disconnect).toHaveBeenCalledTimes(1);
  });
});

describe('createPageJobHandler — resultado da seleção', () => {
  it('traz targetLanguage do snapshot; o da página não traz', async () => {
    const { handler, calls } = setup({}, { ...SETTINGS, targetLanguage: 'es' });
    const page = createFakePort(PAGE_JOB_PORT_NAME);
    handler(page);
    const selection = createFakePort(SELECTION_JOB_PORT_NAME);
    handler(selection);
    page.emit(unit('p', JOB_ID));
    selection.emit(unit('s'));
    await flush();
    calls[0]!.resolve(done());
    calls[1]!.resolve(done());
    await flush();

    expect(page.sent).toEqual([
      { type: 'job:result', jobId: JOB_ID, unitId: 'p', ok: true, text: TRANSLATED },
    ]);
    expect(selection.sent).toEqual([
      {
        type: 'job:result',
        jobId: SEL_JOB_ID,
        unitId: 's',
        ok: true,
        text: TRANSLATED,
        targetLanguage: 'es',
      },
    ]);
  });

  it('o idioma de destino é o do snapshot da Port, não o de leituras posteriores', async () => {
    let target: TranslationSettings['targetLanguage'] = 'pt-BR';
    const { handler, calls } = setup({
      loadSettings: async () => ({ ...SETTINGS, targetLanguage: target }),
    });
    const selection = createFakePort(SELECTION_JOB_PORT_NAME);
    handler(selection);
    selection.emit(unit('a'));
    await flush();
    target = 'es';
    calls[0]!.resolve(done());
    await flush();
    expect(selection.sent[0]).toMatchObject({ ok: true, targetLanguage: 'pt-BR' });
  });

  it('resultado de erro da seleção não leva targetLanguage', async () => {
    const { handler, calls } = setup();
    const selection = createFakePort(SELECTION_JOB_PORT_NAME);
    handler(selection);
    selection.emit(unit('a'));
    await flush();
    calls[0]!.resolve({ ok: false, error: 'timeout', retryable: true });
    await flush();
    expect(selection.sent).toEqual([
      {
        type: 'job:result',
        jobId: SEL_JOB_ID,
        unitId: 'a',
        ok: false,
        error: 'timeout',
        retryable: true,
      },
    ]);
  });
});

describe('createPageJobHandler — seleção usa o mesmo semáforo e limites', () => {
  it('espera a vaga do semáforo global antes de chamar o provedor', async () => {
    const { handler, calls } = setup({ gate: createTranslationGate(1) });
    const page = createFakePort(PAGE_JOB_PORT_NAME);
    handler(page);
    const selection = createFakePort(SELECTION_JOB_PORT_NAME);
    handler(selection);
    page.emit(unit('p', JOB_ID));
    selection.emit(unit('s'));
    await flush();
    expect(calls).toHaveLength(1);

    calls[0]!.resolve(done());
    await flush();
    expect(calls).toHaveLength(2);
    expect(calls[1]!.input.text).toBe('The dragon slept.');
  });

  it('responde busy quando a janela da Port de seleção está cheia', async () => {
    const { handler, calls } = setup({ maxUnitsPerPort: 1 });
    const selection = createFakePort(SELECTION_JOB_PORT_NAME);
    handler(selection);
    selection.emit(unit('a'));
    selection.emit(unit('b'));
    await flush();
    expect(calls).toHaveLength(1);
    expect(selection.sent).toEqual([
      {
        type: 'job:result',
        jobId: SEL_JOB_ID,
        unitId: 'b',
        ok: false,
        error: 'busy',
        retryable: true,
      },
    ]);
  });

  it('aborta saída acima do limite e responde invalid_response', async () => {
    const { handler, calls } = setup();
    const selection = createFakePort(SELECTION_JOB_PORT_NAME);
    handler(selection);
    selection.emit(unit('a'));
    await flush();
    calls[0]!.options!.onToken!('x'.repeat(MAX_OUTPUT_CHARS + 1));
    expect(calls[0]!.options!.signal!.aborted).toBe(true);
    expect(selection.sent).toEqual([
      {
        type: 'job:result',
        jobId: SEL_JOB_ID,
        unitId: 'a',
        ok: false,
        error: 'invalid_response',
        retryable: false,
      },
    ]);
  });
});

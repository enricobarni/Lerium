import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import {
  createContentController,
  createOverlayStateListener,
  handlePageHide,
  toPageStateView,
  type ContentController,
} from '../../src/content/controller';
import { installOnce } from '../../src/content/install-once';
import { createJobRunner, type JobRunner, type JobState } from '../../src/content/job-runner';
import {
  PAGE_COMMAND_MESSAGE_TYPE,
  parsePageCommandResponse,
  type PageCommandName,
  type SelectionAck,
} from '../../src/shared/page-control';
import { PAGE_JOB_PORT_NAME, type JobUnitMessage } from '../../src/shared/page-messages';
import type { PortLike } from '../../src/shared/port-like';

const RUNTIME_ID = 'abcdefghijklmnopabcdefghijklmnop';
const ORIGIN = `chrome-extension://${RUNTIME_ID}/`;
const POPUP = { id: RUNTIME_ID, url: `${ORIGIN}src/popup/index.html` };
const JOB_ID = '00000000-0000-4000-8000-000000000001';

const command = (name: PageCommandName): unknown => ({
  type: PAGE_COMMAND_MESSAGE_TYPE,
  command: name,
});

function parse(body: string): Document {
  return new DOMParser().parseFromString(
    `<!doctype html><html><body>${body}</body></html>`,
    'text/html',
  );
}

const serialize = (document: Document): string => new XMLSerializer().serializeToString(document);

interface FakePort {
  readonly port: PortLike;
  readonly inFlight: JobUnitMessage[];
  disconnected(): boolean;
  /** Total de `job:unit` enviados por esta porta (inclusive os já respondidos). */
  readonly sentUnits: number;
  /** Entrega uma mensagem do service worker aos ouvintes da porta. */
  deliver(message: unknown): void;
  runToEnd(translate: (text: string) => string): void;
}

function createFakePort(): FakePort {
  const messageListeners = new Set<(message: unknown) => void>();
  const disconnectListeners = new Set<() => void>();
  const inFlight: JobUnitMessage[] = [];
  let disconnected = false;
  let sentUnits = 0;
  const port: PortLike = {
    name: PAGE_JOB_PORT_NAME,
    postMessage(message) {
      if (disconnected) throw new Error('disconnected');
      if ((message as { type?: unknown }).type === 'job:unit') {
        sentUnits += 1;
        inFlight.push(message as JobUnitMessage);
      }
    },
    disconnect() {
      disconnected = true;
    },
    onMessage: {
      addListener: (listener) => messageListeners.add(listener),
      removeListener: (listener) => messageListeners.delete(listener),
    },
    onDisconnect: {
      addListener: (listener) => disconnectListeners.add(listener),
      removeListener: (listener) => disconnectListeners.delete(listener),
    },
  };
  return {
    port,
    inFlight,
    disconnected: () => disconnected,
    get sentUnits() {
      return sentUnits;
    },
    deliver(message) {
      for (const listener of [...messageListeners]) listener(message);
    },
    runToEnd(translate) {
      for (let unit = inFlight.shift(); unit !== undefined; unit = inFlight.shift()) {
        const result = {
          type: 'job:result',
          jobId: unit.jobId,
          unitId: unit.unitId,
          ok: true,
          text: translate(unit.text),
        };
        for (const listener of [...messageListeners]) listener(result);
      }
    },
  };
}

interface Harness {
  readonly document: Document;
  readonly runner: JobRunner;
  readonly controller: ContentController;
  readonly ports: FakePort[];
  readonly port: () => FakePort;
}

function setup(body = '<p>Plain sentence here.</p><p>Second line.</p>'): Harness {
  const document = parse(body);
  const ports: FakePort[] = [];
  const runner = createJobRunner({
    root: document,
    connect: () => {
      const fake = createFakePort();
      ports.push(fake);
      return fake.port;
    },
    randomUUID: () => JOB_ID,
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (id) => clearInterval(id as Parameters<typeof clearInterval>[0]),
    // Geometria falsa: todo bloco visível, ordem de documento.
    measure: () => ({ top: 0, bottom: 20, width: 100, height: 20 }),
    viewportHeight: () => 600,
    // Sem leitura válida: o estado não leva tempos (os testes comparam com toEqual).
    clock: () => Number.NaN,
  });
  const controller = createContentController({
    runner,
    runtimeId: RUNTIME_ID,
    extensionOrigin: ORIGIN,
  });
  return {
    document,
    runner,
    controller,
    ports,
    port: () => {
      const last = ports[ports.length - 1];
      if (last === undefined) throw new Error('nenhuma porta aberta');
      return last;
    },
  };
}

/** Runner falso que só registra as chamadas. */
function fakeRunner(state: JobState): { runner: JobRunner; calls: string[] } {
  const calls: string[] = [];
  const record = (name: string) => () => {
    calls.push(name);
  };
  return {
    calls,
    runner: {
      start: record('start'),
      cancel: record('cancel'),
      showOriginal: record('showOriginal'),
      showTranslation: record('showTranslation'),
      resume: record('resume'),
      dispose: record('dispose'),
      getState: () => ({ ...state }),
    },
  };
}

const IDLE_STATE: JobState = {
  status: 'idle',
  view: 'original',
  total: 0,
  done: 0,
  failed: 0,
  skipped: 0,
  preempted: 0,
};

const upperCase = (text: string): string => text.toUpperCase();

const consoleMethods = ['log', 'info', 'warn', 'error', 'debug'] as const;
let consoleSpies: MockInstance[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  consoleSpies = consoleMethods.map((method) =>
    vi.spyOn(console, method).mockImplementation(() => undefined),
  );
});

afterEach(() => {
  for (const spy of consoleSpies) {
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  }
  vi.useRealTimers();
});

describe('createContentController — remetente', () => {
  const untrusted: [string, { id?: string; url?: string }][] = [
    ['sem id nem url', {}],
    ['outra extensão', { id: 'x'.repeat(32), url: `chrome-extension://${'x'.repeat(32)}/p.html` }],
    ['id certo, url de página (content script)', { id: RUNTIME_ID, url: 'https://example.com/' }],
    ['id certo, sem url', { id: RUNTIME_ID }],
    ['url da extensão, id errado', { id: 'outro', url: POPUP.url }],
    ['url com prefixo enganoso', { id: RUNTIME_ID, url: `chrome-extension://${RUNTIME_ID}.evil/` }],
  ];

  it.each(untrusted)('%s: ignorado, sem resposta nem efeito', (_label, sender) => {
    const { runner, calls } = fakeRunner(IDLE_STATE);
    const controller = createContentController({
      runner,
      runtimeId: RUNTIME_ID,
      extensionOrigin: ORIGIN,
    });
    expect(controller.handleMessage(command('start'), sender)).toBeUndefined();
    expect(controller.handleMessage('lixo', sender)).toBeUndefined();
    expect(calls).toEqual([]);
  });

  it('runtimeId vazio ou origem incoerente: nada é aceito', () => {
    for (const [runtimeId, extensionOrigin] of [
      ['', 'chrome-extension:///'],
      [RUNTIME_ID, 'chrome-extension://'],
      [RUNTIME_ID, `chrome-extension://${RUNTIME_ID}`],
      [RUNTIME_ID, 'https://example.com/'],
    ] as const) {
      const { runner, calls } = fakeRunner(IDLE_STATE);
      const controller = createContentController({ runner, runtimeId, extensionOrigin });
      expect(controller.handleMessage(command('start'), { id: runtimeId, url: POPUP.url })).toBe(
        undefined,
      );
      expect(calls).toEqual([]);
    }
  });
});

describe('createContentController — validação do comando', () => {
  it.each([
    ['não objeto', 'start'],
    ['nulo', null],
    ['tipo errado', { type: 'page:inject', command: 'start' }],
    ['comando desconhecido', { type: PAGE_COMMAND_MESSAGE_TYPE, command: 'destroy' }],
    ['sem comando', { type: PAGE_COMMAND_MESSAGE_TYPE }],
    ['array', [PAGE_COMMAND_MESSAGE_TYPE, 'start']],
  ])('%s → invalid_request sem efeito', (_label, message) => {
    const { runner, calls } = fakeRunner(IDLE_STATE);
    const controller = createContentController({
      runner,
      runtimeId: RUNTIME_ID,
      extensionOrigin: ORIGIN,
    });
    expect(controller.handleMessage(message, POPUP)).toEqual({
      ok: false,
      error: 'invalid_request',
    });
    expect(calls).toEqual([]);
  });

  it('campos extras não chegam ao runner nem à resposta', () => {
    const { runner, calls } = fakeRunner(IDLE_STATE);
    const controller = createContentController({
      runner,
      runtimeId: RUNTIME_ID,
      extensionOrigin: ORIGIN,
    });
    const response = controller.handleMessage(
      { type: PAGE_COMMAND_MESSAGE_TYPE, command: 'get-state', text: 'segredo' },
      POPUP,
    );
    expect(response).toEqual({ ok: true, state: IDLE_STATE });
    expect(calls).toEqual([]);
  });
});

describe('createContentController — comandos', () => {
  it.each([
    ['start', 'start'],
    ['cancel', 'cancel'],
    ['show-original', 'showOriginal'],
    ['show-translation', 'showTranslation'],
  ] as const)('%s chama runner.%s e responde o estado', (name, method) => {
    const { runner, calls } = fakeRunner(IDLE_STATE);
    const controller = createContentController({
      runner,
      runtimeId: RUNTIME_ID,
      extensionOrigin: ORIGIN,
    });
    expect(controller.handleMessage(command(name), POPUP)).toEqual({
      ok: true,
      state: IDLE_STATE,
    });
    expect(calls).toEqual([method]);
  });

  it('start com job em andamento não reinicia e responde o estado atual', () => {
    const translating: JobState = {
      ...IDLE_STATE,
      status: 'translating',
      view: 'translation',
      total: 3,
      done: 1,
    };
    const { runner, calls } = fakeRunner(translating);
    const controller = createContentController({
      runner,
      runtimeId: RUNTIME_ID,
      extensionOrigin: ORIGIN,
    });
    expect(controller.handleMessage(command('start'), POPUP)).toEqual({
      ok: true,
      state: translating,
    });
    expect(calls).toEqual([]);
  });

  it.each(['translated', 'cancelled', 'error'] as const)(
    'start com status %s reinicia o job',
    (status) => {
      const { runner, calls } = fakeRunner({ ...IDLE_STATE, status });
      const controller = createContentController({
        runner,
        runtimeId: RUNTIME_ID,
        extensionOrigin: ORIGIN,
      });
      controller.handleMessage(command('start'), POPUP);
      expect(calls).toEqual(['start']);
    },
  );

  it('runner real: segundo start durante o job mantém porta e progresso', () => {
    const { controller, ports, port } = setup();
    controller.handleMessage(command('start'), POPUP);
    expect(controller.handleMessage(command('start'), POPUP)).toMatchObject({
      ok: true,
      state: { status: 'translating', total: 2, done: 0 },
    });
    expect(ports).toHaveLength(1);
    expect(port().disconnected()).toBe(false);
    port().runToEnd(upperCase);
    expect(controller.handleMessage(command('get-state'), POPUP)).toMatchObject({
      state: { status: 'translated', done: 2 },
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('get-state não chama nenhum comando', () => {
    const { runner, calls } = fakeRunner(IDLE_STATE);
    const controller = createContentController({
      runner,
      runtimeId: RUNTIME_ID,
      extensionOrigin: ORIGIN,
    });
    expect(controller.handleMessage(command('get-state'), POPUP)).toEqual({
      ok: true,
      state: IDLE_STATE,
    });
    expect(calls).toEqual([]);
  });

  it('fluxo real: start, tradução, original, tradução, com respostas válidas', () => {
    const { document, controller, port } = setup();
    const before = serialize(document);

    const started = controller.handleMessage(command('start'), POPUP);
    expect(started).toEqual({
      ok: true,
      state: {
        status: 'translating',
        view: 'translation',
        total: 2,
        done: 0,
        failed: 0,
        skipped: 0,
        preempted: 0,
      },
    });
    expect(parsePageCommandResponse(started)).toEqual(started);

    port().runToEnd(upperCase);
    const translated = serialize(document);
    expect(controller.handleMessage(command('get-state'), POPUP)).toEqual({
      ok: true,
      state: {
        status: 'translated',
        view: 'translation',
        total: 2,
        done: 2,
        failed: 0,
        skipped: 0,
        preempted: 0,
      },
    });

    expect(controller.handleMessage(command('show-original'), POPUP)).toMatchObject({
      ok: true,
      state: { status: 'translated', view: 'original' },
    });
    expect(serialize(document)).toBe(before);

    expect(controller.handleMessage(command('show-translation'), POPUP)).toMatchObject({
      ok: true,
      state: { status: 'translated', view: 'translation' },
    });
    expect(serialize(document)).toBe(translated);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancel real durante o job fecha a porta e responde cancelled', () => {
    const { controller, port } = setup();
    controller.handleMessage(command('start'), POPUP);
    expect(controller.handleMessage(command('cancel'), POPUP)).toMatchObject({
      ok: true,
      state: { status: 'cancelled', view: 'translation' },
    });
    expect(port().disconnected()).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('get-state nunca carrega texto da página', () => {
    const { controller, port } = setup('<p>Segredo literário aqui.</p>');
    controller.handleMessage(command('start'), POPUP);
    port().runToEnd(upperCase);
    const response = controller.handleMessage(command('get-state'), POPUP);
    expect(response?.ok).toBe(true);
    const state = response?.ok === true ? response.state : null;
    expect(Object.keys(state ?? {}).sort()).toEqual([
      'done',
      'failed',
      'preempted',
      'skipped',
      'status',
      'total',
      'view',
    ]);
    expect(JSON.stringify(response)).not.toMatch(/segredo|literário|aqui/i);
  });

  it('erro do job aparece como código na resposta', () => {
    const { runner, calls } = fakeRunner({
      ...IDLE_STATE,
      status: 'error',
      view: 'translation',
      error: 'model_missing',
    });
    const controller = createContentController({
      runner,
      runtimeId: RUNTIME_ID,
      extensionOrigin: ORIGIN,
    });
    const response = controller.handleMessage(command('get-state'), POPUP);
    expect(response).toEqual({
      ok: true,
      state: { ...IDLE_STATE, status: 'error', view: 'translation', error: 'model_missing' },
    });
    expect(parsePageCommandResponse(response)).toEqual(response);
    expect(calls).toEqual([]);
  });
});

describe('createContentController — resume (ADR-020)', () => {
  const controllerFor = (status: JobState['status']) => {
    const state: JobState = { ...IDLE_STATE, status, view: 'translation', total: 3, done: 1 };
    const { runner, calls } = fakeRunner(state);
    const controller = createContentController({
      runner,
      runtimeId: RUNTIME_ID,
      extensionOrigin: ORIGIN,
    });
    return { controller, calls, state };
  };

  it.each(['cancelled', 'error'] as const)('com status %s chama runner.resume', (status) => {
    const { controller, calls, state } = controllerFor(status);
    expect(controller.handleMessage(command('resume'), POPUP)).toEqual({ ok: true, state });
    expect(calls).toEqual(['resume']);
  });

  // O JobStatus do projeto não tem "loading": os estados possíveis são estes.
  it.each(['translating', 'idle', 'translated'] as const)(
    'com status %s não faz nada e devolve o estado atual',
    (status) => {
      const { controller, calls, state } = controllerFor(status);
      expect(controller.handleMessage(command('resume'), POPUP)).toEqual({ ok: true, state });
      expect(calls).toEqual([]);
    },
  );

  it('remetente não confiável não dispara resume', () => {
    const { controller, calls } = controllerFor('cancelled');
    expect(controller.handleMessage(command('resume'), { id: RUNTIME_ID, url: 'https://x/' })).toBe(
      undefined,
    );
    expect(calls).toEqual([]);
  });

  it('runner real: cancelar no meio e continuar traduz só o que faltava, sem reabrir o que já foi feito', () => {
    const { document, controller, ports, port } = setup(
      '<p>First line here.</p><p>Second line here.</p><p>Third line here.</p>',
    );
    const before = serialize(document);
    controller.handleMessage(command('start'), POPUP);
    // Janela de uma unidade: responde só a primeira e cancela.
    const first = port();
    const unit = first.inFlight.shift();
    if (unit === undefined) throw new Error('sem unidade em voo');
    first.deliver({
      type: 'job:result',
      jobId: unit.jobId,
      unitId: unit.unitId,
      ok: true,
      text: upperCase(unit.text),
    });
    controller.handleMessage(command('cancel'), POPUP);

    const resumed = controller.handleMessage(command('resume'), POPUP);
    expect(resumed).toMatchObject({
      ok: true,
      state: { status: 'translating', view: 'translation', total: 3, done: 1, failed: 0 },
    });
    expect(ports).toHaveLength(2);
    port().runToEnd(upperCase);
    // Só duas unidades novas: a primeira não foi retraduzida.
    expect(ports[1]?.sentUnits).toBe(2);
    expect(controller.handleMessage(command('get-state'), POPUP)).toMatchObject({
      state: { status: 'translated', total: 3, done: 3 },
    });
    controller.handleMessage(command('show-original'), POPUP);
    expect(serialize(document)).toBe(before);
  });

  it('resume durante o job não abre outra porta', () => {
    const { controller, ports } = setup();
    controller.handleMessage(command('start'), POPUP);
    controller.handleMessage(command('resume'), POPUP);
    expect(ports).toHaveLength(1);
  });
});

describe('createOverlayStateListener', () => {
  it('repassa ao indicador só a visão do estado', () => {
    const update = vi.fn();
    const listener = createOverlayStateListener({ update });
    const state = { ...IDLE_STATE, status: 'translating' as const, total: 3, done: 1 };
    listener(state);
    expect(update).toHaveBeenCalledExactlyOnceWith(toPageStateView(state));
  });

  it('engole a exceção do indicador', () => {
    const update = vi.fn(() => {
      throw new Error('indicador quebrado');
    });
    const listener = createOverlayStateListener({ update });
    expect(() => listener(IDLE_STATE)).not.toThrow();
    expect(() => listener(IDLE_STATE)).not.toThrow();
    expect(update).toHaveBeenCalledTimes(2);
  });
});

describe('toPageStateView', () => {
  it('copia só os campos do contrato', () => {
    const state = { ...IDLE_STATE, extra: 'texto' } as JobState;
    expect(toPageStateView(state)).toEqual(IDLE_STATE);
    expect(toPageStateView({ ...IDLE_STATE, error: 'interrupted' })).toEqual({
      ...IDLE_STATE,
      error: 'interrupted',
    });
  });

  it('copia firstVisibleMs e durationMs quando presentes', () => {
    const timed: JobState = {
      ...IDLE_STATE,
      status: 'translated',
      view: 'translation',
      firstVisibleMs: 12.5,
      durationMs: 340,
    };
    expect(toPageStateView(timed)).toEqual(timed);
    expect(toPageStateView({ ...IDLE_STATE, durationMs: 0 })).toEqual({
      ...IDLE_STATE,
      durationMs: 0,
    });
    const view = toPageStateView(IDLE_STATE);
    expect(Object.hasOwn(view, 'firstVisibleMs')).toBe(false);
    expect(Object.hasOwn(view, 'durationMs')).toBe(false);
  });

  it('copia preempted, que atravessa o parser do popup', () => {
    const state: JobState = {
      ...IDLE_STATE,
      status: 'translated',
      view: 'translation',
      preempted: 3,
    };
    const view = toPageStateView(state);
    expect(view).toEqual(state);
    expect(parsePageCommandResponse({ ok: true, state: view })).toEqual({ ok: true, state });
    expect(toPageStateView(IDLE_STATE).preempted).toBe(0);
  });

  it('copia visibleLatency válido em objeto novo e descarta o inválido', () => {
    const visibleLatency = { count: 2, medianMs: 7.5, maxMs: 10 };
    const state: JobState = { ...IDLE_STATE, visibleLatency };
    const view = toPageStateView(state);
    expect(view).toEqual({ ...IDLE_STATE, visibleLatency });
    expect(view.visibleLatency).not.toBe(visibleLatency);
    const withExtra = {
      ...IDLE_STATE,
      visibleLatency: { ...visibleLatency, extra: 'texto' },
    } as JobState;
    expect(toPageStateView(withExtra).visibleLatency).toEqual(visibleLatency);
    for (const bad of [
      { count: 0, medianMs: 0, maxMs: 0 },
      { count: 1.5, medianMs: 1, maxMs: 1 },
      { count: 1, medianMs: Number.NaN, maxMs: 1 },
      { count: 1, medianMs: 1, maxMs: -1 },
      { count: 1, medianMs: 1, maxMs: Infinity },
    ]) {
      const result = toPageStateView({ ...IDLE_STATE, visibleLatency: bad });
      expect(Object.hasOwn(result, 'visibleLatency')).toBe(false);
    }
    expect(Object.hasOwn(toPageStateView(IDLE_STATE), 'visibleLatency')).toBe(false);
  });

  it('o estado do runner real leva os tempos à resposta do controller', () => {
    let now = 1000;
    const document = parse('<p>Only line.</p>');
    const ports: FakePort[] = [];
    const runner = createJobRunner({
      root: document,
      connect: () => {
        const fake = createFakePort();
        ports.push(fake);
        return fake.port;
      },
      randomUUID: () => JOB_ID,
      setInterval: (fn, ms) => setInterval(fn, ms),
      clearInterval: (id) => clearInterval(id as Parameters<typeof clearInterval>[0]),
      measure: () => ({ top: 0, bottom: 20, width: 100, height: 20 }),
      viewportHeight: () => 600,
      clock: () => now,
    });
    const controller = createContentController({
      runner,
      runtimeId: RUNTIME_ID,
      extensionOrigin: ORIGIN,
    });
    runner.start();
    now = 1040;
    const fake = ports[0];
    if (fake === undefined) throw new Error('sem porta');
    fake.runToEnd((text) => text.toUpperCase());
    const response = parsePageCommandResponse(
      controller.handleMessage(command('get-state'), POPUP),
    );
    expect(response).toEqual({
      ok: true,
      state: expect.objectContaining({
        status: 'translated',
        firstVisibleMs: 40,
        durationMs: 40,
        preempted: 0,
      }),
    });
  });
});

describe('createContentController — pagehide', () => {
  it('persisted=true (bfcache) só cancela', () => {
    const { runner, calls } = fakeRunner(IDLE_STATE);
    const controller = createContentController({
      runner,
      runtimeId: RUNTIME_ID,
      extensionOrigin: ORIGIN,
    });
    controller.onPageHide(true);
    expect(calls).toEqual(['cancel']);
  });

  it('persisted=false descarta o runner', () => {
    const { runner, calls } = fakeRunner(IDLE_STATE);
    const controller = createContentController({
      runner,
      runtimeId: RUNTIME_ID,
      extensionOrigin: ORIGIN,
    });
    controller.onPageHide(false);
    expect(calls).toEqual(['dispose']);
  });

  it('runner real: bfcache cancela e permite reiniciar na volta', () => {
    const { controller, ports } = setup();
    controller.handleMessage(command('start'), POPUP);
    controller.onPageHide(true);
    expect(ports[0]?.disconnected()).toBe(true);
    expect(controller.handleMessage(command('get-state'), POPUP)).toMatchObject({
      state: { status: 'cancelled' },
    });
    controller.handleMessage(command('start'), POPUP);
    expect(ports).toHaveLength(2);
    expect(vi.getTimerCount()).toBe(1);
    controller.handleMessage(command('cancel'), POPUP);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('runner real: descarregamento encerra e comandos seguintes não abrem porta', () => {
    const { controller, ports } = setup();
    controller.handleMessage(command('start'), POPUP);
    controller.onPageHide(false);
    expect(ports[0]?.disconnected()).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(controller.handleMessage(command('start'), POPUP)).toMatchObject({
      ok: true,
      state: { status: 'cancelled' },
    });
    expect(ports).toHaveLength(1);
  });
});

describe('handlePageHide', () => {
  const controllerWith = () => {
    const { runner, calls } = fakeRunner(IDLE_STATE);
    const controller = createContentController({
      runner,
      runtimeId: RUNTIME_ID,
      extensionOrigin: ORIGIN,
    });
    return { controller, calls };
  };

  it('evento sintético da página (isTrusted=false) é ignorado', () => {
    const { controller, calls } = controllerWith();
    handlePageHide({ isTrusted: false, persisted: false }, controller);
    handlePageHide({ isTrusted: false, persisted: true }, controller);
    expect(calls).toEqual([]);
  });

  it('dispatchEvent real em jsdom gera isTrusted=false e não desativa', () => {
    const { controller, calls } = controllerWith();
    const listener = (event: PageTransitionEvent): void => handlePageHide(event, controller);
    window.addEventListener('pagehide', listener);
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }));
    window.removeEventListener('pagehide', listener);
    expect(calls).toEqual([]);
  });

  it('evento confiável com persisted=false descarta o runner', () => {
    const { controller, calls } = controllerWith();
    handlePageHide({ isTrusted: true, persisted: false }, controller);
    expect(calls).toEqual(['dispose']);
  });

  it('evento confiável com persisted=true só cancela', () => {
    const { controller, calls } = controllerWith();
    handlePageHide({ isTrusted: true, persisted: true }, controller);
    expect(calls).toEqual(['cancel']);
  });
});

describe('installOnce', () => {
  it('instala uma vez só por host e chave', () => {
    const host = {};
    const key = Symbol.for('lerium.content.test');
    const install = vi.fn();
    expect(installOnce(host, key, install)).toBe(true);
    expect(installOnce(host, key, install)).toBe(false);
    expect(install).toHaveBeenCalledTimes(1);
    expect(installOnce({}, key, install)).toBe(true);
    expect(install).toHaveBeenCalledTimes(2);
  });

  it('marca antes de instalar: reentrância e falha não instalam de novo', () => {
    const host = {};
    const key = Symbol('k');
    let inner: boolean | undefined;
    const install = vi.fn(() => {
      inner = installOnce(host, key, install);
      throw new Error('falhou');
    });
    expect(() => installOnce(host, key, install)).toThrow('falhou');
    expect(inner).toBe(false);
    expect(installOnce(host, key, install)).toBe(false);
    expect(install).toHaveBeenCalledTimes(1);
  });

  it('a marca não é enumerável nem removível', () => {
    const host: Record<symbol, unknown> = {};
    const key = Symbol('k');
    installOnce(host, key, () => undefined);
    expect(Object.keys(host)).toEqual([]);
    expect(Reflect.deleteProperty(host, key)).toBe(false);
    expect(Reflect.set(host, key, false)).toBe(false);
    expect(installOnce(host, key, () => undefined)).toBe(false);
  });
});

describe('createContentController — translate-selection (ADR-005)', () => {
  const STARTED = { status: 'started' } as const;

  function withSelection(ack: SelectionAck = STARTED) {
    const harness = setup();
    const translateSelection = vi.fn<() => SelectionAck>(() => ack);
    const controller = createContentController({
      runner: harness.runner,
      runtimeId: RUNTIME_ID,
      extensionOrigin: ORIGIN,
      selection: { translateSelection },
    });
    return { ...harness, controller, translateSelection };
  }

  it('aciona a feature e devolve o estado atual junto com o ack', () => {
    const { controller, translateSelection } = withSelection();
    const response = controller.handleMessage(command('translate-selection'), POPUP);
    expect(translateSelection).toHaveBeenCalledTimes(1);
    expect(response).toMatchObject({ ok: true, state: { status: 'idle' }, selection: STARTED });
    expect(parsePageCommandResponse(response)).toEqual(response);
  });

  it('repassa a recusa com o motivo', () => {
    const { controller } = withSelection({ status: 'refused', reason: 'editable' });
    expect(controller.handleMessage(command('translate-selection'), POPUP)).toMatchObject({
      ok: true,
      selection: { status: 'refused', reason: 'editable' },
    });
  });

  it('remetente não confiável: sem resposta e sem acionar a feature', () => {
    const { controller, translateSelection } = withSelection();
    const sender = { id: RUNTIME_ID, url: 'https://example.com/' };
    expect(controller.handleMessage(command('translate-selection'), sender)).toBeUndefined();
    expect(translateSelection).not.toHaveBeenCalled();
  });

  it('sem a dependência configurada responde como comando desconhecido', () => {
    const { controller } = setup();
    expect(controller.handleMessage(command('translate-selection'), POPUP)).toEqual({
      ok: false,
      error: 'invalid_request',
    });
  });

  it('os outros comandos não acionam a feature nem trazem o campo selection', () => {
    const { controller, translateSelection } = withSelection();
    for (const name of ['get-state', 'start', 'cancel', 'show-original'] as const) {
      const response = controller.handleMessage(command(name), POPUP);
      expect(response).not.toHaveProperty('selection');
    }
    expect(translateSelection).not.toHaveBeenCalled();
  });

  it('funciona com a tradução da página em andamento, sem alterá-la', () => {
    const { controller, runner, translateSelection, ports } = withSelection();
    controller.handleMessage(command('start'), POPUP);
    expect(runner.getState().status).toBe('translating');
    const before = runner.getState();
    const response = controller.handleMessage(command('translate-selection'), POPUP);
    expect(translateSelection).toHaveBeenCalledTimes(1);
    expect(response).toMatchObject({
      ok: true,
      state: { status: 'translating' },
      selection: STARTED,
    });
    expect(runner.getState()).toEqual(before);
    expect(ports).toHaveLength(1);
  });
});

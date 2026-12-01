import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { createJobRunner, type JobRunner, type JobState } from '../../src/content/job-runner';
import { MAX_SEGMENT_CHARS } from '../../src/core/text-limits';
import { PAGE_JOB_PORT_NAME, type JobUnitMessage } from '../../src/shared/page-messages';
import type { PortLike } from '../../src/shared/port-like';

/**
 * Espiona `restore`/`clear` do applier real: o `resume` (ADR-020) nunca pode
 * chamá-los, senão jogaria fora o que já foi traduzido (o defeito que ele
 * existe para evitar). O applier segue sendo o real.
 */
const applierCalls = vi.hoisted(() => ({ names: [] as string[] }));

vi.mock('../../src/content/page-applier', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/content/page-applier')>();
  return {
    ...actual,
    createPageApplier: () => {
      const applier = actual.createPageApplier();
      const spy =
        <A extends unknown[], R>(name: string, fn: (...args: A) => R) =>
        (...args: A): R => {
          applierCalls.names.push(name);
          return fn(...args);
        };
      return {
        ...applier,
        restore: spy('restore', applier.restore),
        clear: spy('clear', applier.clear),
        reapply: spy('reapply', applier.reapply),
      };
    },
  };
});

const JOB_IDS = Array.from(
  { length: 6 },
  (_, index) => `00000000-0000-4000-8000-00000000000${index + 1}`,
);

/** Tradutor falso: maiúsculas. */
const upperCase = (text: string): string => text.toUpperCase();

function parse(body: string): Document {
  return new DOMParser().parseFromString(
    `<!doctype html><html><body>${body}</body></html>`,
    'text/html',
  );
}

const serialize = (document: Document): string => new XMLSerializer().serializeToString(document);

interface FakePort {
  readonly port: PortLike;
  /** Todo `job:unit` enviado por esta porta, em ordem (o "provider" que conta chamadas). */
  readonly sentUnits: JobUnitMessage[];
  readonly inFlight: JobUnitMessage[];
  disconnected(): boolean;
  /** Entrega a todo ouvinte já registrado, mesmo os removidos (mensagem já na fila de eventos). */
  emitQueued(message: unknown): void;
  reply(translate: (text: string) => string): JobUnitMessage;
  replyError(): JobUnitMessage;
  runToEnd(translate: (text: string) => string): void;
  fatal(error: string): void;
}

function createFakePort(): FakePort {
  const messageListeners = new Set<(message: unknown) => void>();
  const everListeners: ((message: unknown) => void)[] = [];
  const sentUnits: JobUnitMessage[] = [];
  const inFlight: JobUnitMessage[] = [];
  let disconnected = false;
  const emit = (message: unknown): void => {
    for (const listener of [...messageListeners]) listener(message);
  };
  const take = (): JobUnitMessage => {
    const unit = inFlight.shift();
    if (unit === undefined) throw new Error('nenhuma unidade em voo');
    return unit;
  };
  const fake: FakePort = {
    port: {
      name: PAGE_JOB_PORT_NAME,
      postMessage(message) {
        if (disconnected) throw new Error('Attempting to use a disconnected port object');
        if ((message as { type?: unknown }).type === 'job:unit') {
          sentUnits.push(message as JobUnitMessage);
          inFlight.push(message as JobUnitMessage);
        }
      },
      disconnect() {
        disconnected = true;
      },
      onMessage: {
        addListener: (listener) => {
          everListeners.push(listener);
          messageListeners.add(listener);
        },
        removeListener: (listener) => messageListeners.delete(listener),
      },
      onDisconnect: { addListener: () => undefined, removeListener: () => undefined },
    },
    sentUnits,
    inFlight,
    disconnected: () => disconnected,
    emitQueued(message) {
      for (const listener of [...everListeners]) listener(message);
    },
    reply(translate) {
      const unit = take();
      emit({
        type: 'job:result',
        jobId: unit.jobId,
        unitId: unit.unitId,
        ok: true,
        text: translate(unit.text),
      });
      return unit;
    },
    replyError() {
      const unit = take();
      emit({
        type: 'job:result',
        jobId: unit.jobId,
        unitId: unit.unitId,
        ok: false,
        error: 'timeout',
        retryable: false,
      });
      return unit;
    },
    runToEnd(translate) {
      while (inFlight.length > 0) fake.reply(translate);
    },
    fatal(error) {
      emit({ type: 'job:fatal', jobId: inFlight[0]?.jobId ?? JOB_IDS[0], error });
    },
  };
  return fake;
}

interface Harness {
  readonly runner: JobRunner;
  readonly ports: FakePort[];
  readonly states: JobState[];
  readonly port: () => FakePort;
}

function setup(document: Document): Harness {
  const ports: FakePort[] = [];
  const states: JobState[] = [];
  let nextId = 0;
  const runner = createJobRunner({
    root: document,
    connect: () => {
      const fake = createFakePort();
      ports.push(fake);
      return fake.port;
    },
    randomUUID: () => JOB_IDS[nextId++] as string,
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (id) => clearInterval(id as Parameters<typeof clearInterval>[0]),
    measure: () => ({ top: 0, bottom: 20, width: 100, height: 20 }),
    viewportHeight: () => 600,
    clock: () => Number.NaN,
    onState: (state) => states.push(state),
  });
  return {
    runner,
    ports,
    states,
    port: () => {
      const last = ports[ports.length - 1];
      if (last === undefined) throw new Error('nenhuma porta aberta');
      return last;
    },
  };
}

const THREE = '<p>First line here.</p><p>Second line here.</p><p>Third line here.</p>';

const textsOf = (fake: FakePort): string[] => fake.sentUnits.map((unit) => unit.text);

const consoleMethods = ['log', 'info', 'warn', 'error', 'debug'] as const;
let consoleSpies: MockInstance[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  applierCalls.names.length = 0;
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

describe('JobRunner.resume — o que ele pula e o que retraduz', () => {
  it('depois de cancelar, não retraduz o segmento já aplicado e conta done', () => {
    const document = parse(THREE);
    const { runner, ports, port } = setup(document);
    runner.start();
    port().reply(upperCase);
    runner.cancel();
    expect(runner.getState()).toMatchObject({ status: 'cancelled', done: 1, total: 3 });

    runner.resume();
    expect(ports).toHaveLength(2);
    expect(runner.getState()).toEqual({
      status: 'translating',
      view: 'translation',
      total: 3,
      done: 1,
      failed: 0,
      skipped: 0,
      preempted: 0,
    });
    port().runToEnd(upperCase);
    // O "provider" só viu o que faltava; o primeiro parágrafo não voltou a ser enviado.
    expect(textsOf(port())).toEqual(['Second line here.', 'Third line here.']);
    expect(runner.getState()).toMatchObject({ status: 'translated', total: 3, done: 3, failed: 0 });
    expect(document.body.textContent).toBe('FIRST LINE HERE.SECOND LINE HERE.THIRD LINE HERE.');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('depois de um erro fatal: retenta o que falhou e o que não chegou, zera failed', () => {
    const document = parse(THREE);
    const { runner, port } = setup(document);
    runner.start();
    port().replyError();
    port().reply(upperCase);
    port().fatal('network');
    expect(runner.getState()).toMatchObject({
      status: 'error',
      error: 'network',
      done: 1,
      failed: 1,
    });

    runner.resume();
    const state = runner.getState();
    expect(state).toMatchObject({ status: 'translating', total: 3, done: 1, failed: 0 });
    expect(state.error).toBeUndefined();
    port().runToEnd(upperCase);
    // O primeiro parágrafo falhou antes: volta a ser enviado; o segundo (já aplicado) não.
    expect(textsOf(port())).toEqual(['First line here.', 'Third line here.']);
    expect(runner.getState()).toMatchObject({ status: 'translated', done: 3, failed: 0 });
    expect(document.body.textContent).toBe('FIRST LINE HERE.SECOND LINE HERE.THIRD LINE HERE.');
  });

  it('total continua sendo o dos segmentos elegíveis e skipped é recontado', () => {
    const longText = `${'palavra '.repeat(Math.ceil(MAX_SEGMENT_CHARS / 8) + 10)}fim.`;
    const document = parse(`<p>First line here.</p><p>${longText}</p><p>Third line here.</p>`);
    const { runner, port } = setup(document);
    runner.start();
    expect(runner.getState()).toMatchObject({ total: 3, skipped: 1 });
    port().reply(upperCase);
    runner.cancel();
    runner.resume();
    expect(runner.getState()).toMatchObject({ total: 3, skipped: 1, done: 1 });
    port().runToEnd(upperCase);
    expect(runner.getState()).toMatchObject({
      status: 'translated',
      total: 3,
      done: 2,
      skipped: 1,
    });
  });

  it('nó alterado pelo site depois da aplicação é retraduzido, e o texto do site vira o original', () => {
    const document = parse(THREE);
    const { runner, port } = setup(document);
    runner.start();
    port().reply(upperCase);
    runner.cancel();
    const first = document.querySelector('p')?.firstChild as Text;
    first.data = 'Texto novo do site.';

    runner.resume();
    // Já não conta como aplicado: done não o inclui e ele volta à fila.
    expect(runner.getState()).toMatchObject({ done: 0 });
    port().runToEnd(upperCase);
    expect(textsOf(port())).toEqual([
      'Texto novo do site.',
      'Second line here.',
      'Third line here.',
    ]);
    expect(runner.getState()).toMatchObject({ status: 'translated', done: 3 });

    // O que o site escreveu é o "original": restaurar não o apaga.
    runner.showOriginal();
    expect(document.querySelector('p')?.textContent).toBe('Texto novo do site.');
  });

  it('nó removido pelo site: o segmento some da recoleta e o resto continua', () => {
    const document = parse(THREE);
    const { runner, port } = setup(document);
    runner.start();
    port().reply(upperCase);
    runner.cancel();
    document.querySelector('p')?.remove();

    runner.resume();
    expect(runner.getState()).toMatchObject({ total: 2, done: 0 });
    port().runToEnd(upperCase);
    expect(runner.getState()).toMatchObject({ status: 'translated', total: 2, done: 2 });
  });
});

describe('JobRunner.resume — original e restauração', () => {
  it('com view original, reaplica a tradução antes e não retraduz o já feito', () => {
    const document = parse(THREE);
    const before = serialize(document);
    const { runner, port } = setup(document);
    runner.start();
    port().reply(upperCase);
    runner.showOriginal();
    expect(serialize(document)).toBe(before);
    expect(runner.getState()).toMatchObject({ status: 'cancelled', view: 'original', done: 1 });

    applierCalls.names.length = 0;
    runner.resume();
    // reapply() devolve a tradução do primeiro parágrafo; restore() não é chamado.
    expect(applierCalls.names).toEqual(['reapply']);
    expect(document.querySelector('p')?.textContent).toBe('FIRST LINE HERE.');
    expect(runner.getState()).toMatchObject({
      status: 'translating',
      view: 'translation',
      done: 1,
    });
    port().runToEnd(upperCase);
    expect(textsOf(port())).toEqual(['Second line here.', 'Third line here.']);
    expect(runner.getState()).toMatchObject({ status: 'translated', done: 3 });
  });

  it('não chama restore() nem clear() do applier', () => {
    const document = parse(THREE);
    const { runner, port } = setup(document);
    runner.start();
    port().reply(upperCase);
    runner.cancel();
    applierCalls.names.length = 0;

    runner.resume();
    port().runToEnd(upperCase);
    expect(applierCalls.names).not.toContain('restore');
    expect(applierCalls.names).not.toContain('clear');
  });

  it('o original continua restaurável byte a byte depois do resume', () => {
    const document = parse(
      '<h1>Chapter <i>one</i></h1>\n<p>  Plain   sentence\n here. </p><p>Hello<!--x--> world&nbsp;!</p>',
    );
    const before = serialize(document);
    const { runner, port } = setup(document);
    runner.start();
    port().reply(upperCase);
    runner.cancel();
    runner.resume();
    port().runToEnd(upperCase);
    expect(runner.getState().status).toBe('translated');
    expect(serialize(document)).not.toBe(before);

    runner.showOriginal();
    expect(serialize(document)).toBe(before);
  });

  it('start continua recomeçando do zero (restore + clear), sem mudar de comportamento', () => {
    const document = parse(THREE);
    const { runner, port } = setup(document);
    runner.start();
    port().reply(upperCase);
    runner.cancel();
    applierCalls.names.length = 0;

    runner.start();
    expect(applierCalls.names).toEqual(['restore', 'clear']);
    expect(runner.getState()).toMatchObject({ done: 0 });
    expect(document.body.textContent).toBe('First line here.Second line here.Third line here.');
    port().runToEnd(upperCase);
    expect(textsOf(port())).toHaveLength(3);
  });
});

describe('JobRunner.resume — cancelar e estados em que não age', () => {
  it('cancelar no meio de um resume: resultado tardio não escreve nada', () => {
    const document = parse(THREE);
    const { runner, port } = setup(document);
    runner.start();
    port().reply(upperCase);
    runner.cancel();
    runner.resume();
    const resumed = port();
    const pending = resumed.inFlight[0] as JobUnitMessage;
    const afterCancel = (() => {
      runner.cancel();
      return serialize(document);
    })();

    expect(resumed.disconnected()).toBe(true);
    expect(runner.getState()).toMatchObject({ status: 'cancelled', done: 1 });
    resumed.emitQueued({
      type: 'job:result',
      jobId: pending.jobId,
      unitId: pending.unitId,
      ok: true,
      text: 'X',
    });
    expect(serialize(document)).toBe(afterCancel);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancelar e continuar de novo mantém acumulando o progresso', () => {
    const document = parse(THREE);
    const { runner, port } = setup(document);
    runner.start();
    port().reply(upperCase);
    runner.cancel();
    runner.resume();
    port().reply(upperCase);
    runner.cancel();
    expect(runner.getState()).toMatchObject({ status: 'cancelled', done: 2 });
    runner.resume();
    expect(runner.getState()).toMatchObject({ done: 2 });
    port().runToEnd(upperCase);
    expect(textsOf(port())).toEqual(['Third line here.']);
    expect(runner.getState()).toMatchObject({ status: 'translated', done: 3 });
  });

  it.each(['idle', 'translating', 'translated'] as const)(
    'com status %s o runner não age (não abre porta, não mexe no DOM)',
    (status) => {
      const document = parse(THREE);
      const { runner, ports, port, states } = setup(document);
      if (status !== 'idle') runner.start();
      if (status === 'translated') port().runToEnd(upperCase);
      expect(runner.getState().status).toBe(status);
      const html = serialize(document);
      const count = states.length;
      const portsBefore = ports.length;
      applierCalls.names.length = 0;

      runner.resume();
      expect(runner.getState().status).toBe(status);
      expect(ports).toHaveLength(portsBefore);
      expect(states).toHaveLength(count);
      expect(serialize(document)).toBe(html);
      expect(applierCalls.names).toEqual([]);
    },
  );

  it('depois do dispose, resume é no-op', () => {
    const document = parse(THREE);
    const { runner, ports, port } = setup(document);
    runner.start();
    port().reply(upperCase);
    runner.cancel();
    runner.dispose();
    runner.resume();
    expect(ports).toHaveLength(1);
    expect(runner.getState().status).toBe('cancelled');
  });

  it('porta que não abre: o resume termina em error interrupted, sem apagar o que existe', () => {
    const document = parse(THREE);
    let failConnect = false;
    const ports: FakePort[] = [];
    const runner = createJobRunner({
      root: document,
      connect: () => {
        if (failConnect) throw new Error('sem service worker');
        const fake = createFakePort();
        ports.push(fake);
        return fake.port;
      },
      randomUUID: () => JOB_IDS[ports.length] as string,
      setInterval: (fn, ms) => setInterval(fn, ms),
      clearInterval: (id) => clearInterval(id as Parameters<typeof clearInterval>[0]),
      measure: () => ({ top: 0, bottom: 20, width: 100, height: 20 }),
      viewportHeight: () => 600,
      clock: () => Number.NaN,
    });
    runner.start();
    ports[0]?.reply(upperCase);
    runner.cancel();
    failConnect = true;
    runner.resume();
    expect(runner.getState()).toMatchObject({ status: 'error', error: 'interrupted', done: 1 });
    expect(document.querySelector('p')?.textContent).toBe('FIRST LINE HERE.');
  });
});

import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import {
  createSelectionRunner,
  SELECTION_UNIT_ID,
  type SelectionLike,
  type SelectionRunner,
  type SelectionRunnerDeps,
  type SelectionState,
} from '../../src/content/selection-runner';
import { MAX_SEGMENT_CHARS } from '../../src/content/segmenter';
import { PING_INTERVAL_MS } from '../../src/content/job-runner';
import { SELECTION_JOB_PORT_NAME } from '../../src/shared/page-messages';
import type { PortLike } from '../../src/shared/port-like';

const JOB_IDS = [
  '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002',
  '00000000-0000-4000-8000-000000000003',
];

interface FakePort {
  readonly port: PortLike;
  readonly sent: Record<string, unknown>[];
  readonly disconnectCount: () => number;
  emit(message: unknown): void;
  /** A Port cai do lado do service worker. */
  drop(): void;
}

function createFakePort(name: string): FakePort {
  const messageListeners = new Set<(message: unknown) => void>();
  const disconnectListeners = new Set<() => void>();
  const sent: Record<string, unknown>[] = [];
  let disconnects = 0;
  const port: PortLike = {
    name,
    postMessage: (message) => {
      sent.push(message as Record<string, unknown>);
    },
    disconnect: () => {
      disconnects += 1;
    },
    onMessage: {
      addListener: (l) => messageListeners.add(l),
      removeListener: (l) => messageListeners.delete(l),
    },
    onDisconnect: {
      addListener: (l) => disconnectListeners.add(l),
      removeListener: (l) => disconnectListeners.delete(l),
    },
  };
  return {
    port,
    sent,
    disconnectCount: () => disconnects,
    // Entrega também a ouvintes já removidos? Não: o runner deve ter se soltado.
    emit: (message) => {
      for (const l of [...messageListeners]) l(message);
    },
    drop: () => {
      for (const l of [...disconnectListeners]) l();
    },
  };
}

/** Seleção falsa: o jsdom não modela seleção dentro de textarea/input. */
function fakeSelection(
  text: string,
  anchor: Node | null,
  focus: Node | null = anchor,
): SelectionLike {
  return {
    toString: () => text,
    anchorNode: anchor,
    focusNode: focus,
    rangeCount: anchor === null ? 0 : 1,
    // Seleção ancorada num único nó: nada entre as pontas (os testes de campo
    // no meio usam um `Range` real do jsdom).
    getRangeAt: () => ({ commonAncestorContainer: anchor as Node, intersectsNode: () => false }),
  };
}

interface Harness {
  readonly runner: SelectionRunner;
  readonly ports: FakePort[];
  readonly states: SelectionState[];
  readonly intervals: { fn: () => void; ms: number; id: number; cleared: boolean }[];
  setSelection(selection: SelectionLike | null): void;
  setActive(element: Element | null): void;
  readonly connect: ReturnType<typeof vi.fn>;
}

function setup(): Harness {
  let selection: SelectionLike | null = null;
  let active: Element | null = null;
  const ports: FakePort[] = [];
  const intervals: Harness['intervals'] = [];
  const connect = vi.fn((name: string) => {
    const fake = createFakePort(name);
    ports.push(fake);
    return fake.port;
  });
  let uuid = 0;
  const deps: SelectionRunnerDeps = {
    getSelection: () => selection,
    getActiveElement: () => active,
    connect: (name) => connect(name) as PortLike,
    randomUUID: () => JOB_IDS[uuid++] as string,
    setInterval: (fn, ms) => {
      const entry = { fn, ms, id: intervals.length, cleared: false };
      intervals.push(entry);
      return entry.id;
    },
    clearInterval: (id) => {
      const entry = intervals[id as number];
      if (entry !== undefined) entry.cleared = true;
    },
  };
  const runner = createSelectionRunner(deps);
  const states: SelectionState[] = [];
  runner.subscribe((s) => states.push(s));
  return {
    runner,
    ports,
    states,
    intervals,
    setSelection: (s) => {
      selection = s;
    },
    setActive: (e) => {
      active = e;
    },
    connect,
  };
}

function textIn(parent: Element, text: string): Text {
  const node = document.createTextNode(text);
  parent.append(node);
  return node;
}

function el(tag: string, attrs: Record<string, string> = {}): HTMLElement {
  const element = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) element.setAttribute(k, v);
  document.body.append(element);
  return element;
}

const okResult = (jobId: string, text: string, extra: object = {}) => ({
  type: 'job:result',
  jobId,
  unitId: SELECTION_UNIT_ID,
  ok: true,
  text,
  ...extra,
});

const errResult = (jobId: string, error: string) => ({
  type: 'job:result',
  jobId,
  unitId: SELECTION_UNIT_ID,
  ok: false,
  error,
  retryable: false,
});

let consoleSpies: MockInstance[] = [];

beforeEach(() => {
  document.body.replaceChildren();
  consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
    vi.spyOn(console, m).mockImplementation(() => undefined),
  );
});

afterEach(() => {
  for (const spy of consoleSpies) {
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  }
});

/** Seleciona `text` num parágrafo comum e devolve o harness. */
function selectPlain(text: string): Harness {
  const h = setup();
  const p = el('p');
  const node = textIn(p, text);
  h.setSelection(fakeSelection(text, node));
  return h;
}

describe('recusas (sem abrir Port)', () => {
  it('estado inicial é idle', () => {
    expect(setup().runner.getState()).toEqual({ status: 'idle' });
  });

  it('seleção vazia, só espaços ou ausente = empty', () => {
    for (const text of ['', '   \n\t ']) {
      const h = selectPlain(text);
      h.runner.translateSelection();
      expect(h.runner.getState()).toEqual({ status: 'refused', reason: 'empty' });
      expect(h.connect).not.toHaveBeenCalled();
    }
    const h = setup();
    h.runner.translateSelection();
    expect(h.runner.getState()).toEqual({ status: 'refused', reason: 'empty' });
    expect(h.connect).not.toHaveBeenCalled();
  });

  it('seleção sem nó (iframe/Shadow DOM) = empty', () => {
    const h = setup();
    h.setSelection(fakeSelection('texto', null));
    h.runner.translateSelection();
    expect(h.runner.getState()).toEqual({ status: 'refused', reason: 'empty' });
  });

  it.each([
    ['textarea', () => el('textarea')],
    ['input', () => el('input')],
    ['contenteditable', () => el('div', { contenteditable: 'true' })],
  ])('seleção dentro de %s (pelo nó) = editable', (_name, make) => {
    const h = setup();
    const host = make();
    const child = host.localName === 'div' ? host : el('div');
    const node = textIn(host.localName === 'div' ? child : host, 'segredo');
    h.setSelection(fakeSelection('segredo', node));
    h.runner.translateSelection();
    expect(h.runner.getState()).toEqual({ status: 'refused', reason: 'editable' });
    expect(h.connect).not.toHaveBeenCalled();
  });

  it.each([
    ['textarea', () => el('textarea')],
    ['input', () => el('input')],
    ['contenteditable', () => el('div', { contenteditable: 'true' })],
  ])('foco em %s (elemento ativo) = editable mesmo com o nó fora', (_name, make) => {
    const h = selectPlain('rascunho de senha');
    h.setActive(make());
    h.runner.translateSelection();
    expect(h.runner.getState()).toEqual({ status: 'refused', reason: 'editable' });
    expect(h.connect).not.toHaveBeenCalled();
  });

  it('foco em elemento comum (body) não recusa', () => {
    const h = selectPlain('texto normal');
    h.setActive(document.body);
    h.runner.translateSelection();
    expect(h.runner.getState()).toEqual({ status: 'translating' });
  });

  describe('campo editável no MEIO da seleção (achado de segurança da ADR-005)', () => {
    /** Seleção com `Range` real: as pontas são texto comum, e o que há entre elas conta. */
    function acrossFields(middle: () => HTMLElement): { h: Harness; field: HTMLElement } {
      const h = setup();
      const before = textIn(el('p'), 'Início do trecho.');
      const field = middle();
      const after = textIn(el('p'), 'Fim do trecho.');
      const range = document.createRange();
      range.setStart(before, 0);
      range.setEnd(after, after.length);
      h.setSelection({
        toString: () => 'Início do trecho. rascunho Fim do trecho.',
        anchorNode: before,
        focusNode: after,
        rangeCount: 1,
        getRangeAt: () => range,
      });
      return { h, field };
    }

    it.each([
      ['contenteditable', () => el('div', { contenteditable: 'true' })],
      ['contenteditable vazio', () => el('div', { contenteditable: '' })],
      ['contenteditable plaintext-only', () => el('div', { contenteditable: 'plaintext-only' })],
      ['textarea', () => el('textarea')],
      ['input', () => el('input')],
      ['input de senha', () => el('input', { type: 'password' })],
      ['select', () => el('select')],
    ])('um %s entre as pontas = editable, sem abrir Port', (_name, make) => {
      const { h } = acrossFields(make);
      h.runner.translateSelection();
      expect(h.runner.getState()).toEqual({ status: 'refused', reason: 'editable' });
      expect(h.connect).not.toHaveBeenCalled();
    });

    it('contenteditable="false" entre as pontas NÃO recusa (não é editável)', () => {
      const { h } = acrossFields(() => el('div', { contenteditable: 'false' }));
      h.runner.translateSelection();
      expect(h.runner.getState()).toEqual({ status: 'translating' });
    });

    it('campo editável FORA do intervalo selecionado não recusa', () => {
      const h = setup();
      const only = textIn(el('p'), 'Só este parágrafo.');
      el('textarea'); // depois da seleção
      const range = document.createRange();
      range.setStart(only, 0);
      range.setEnd(only, only.length);
      h.setSelection({
        toString: () => 'Só este parágrafo.',
        anchorNode: only,
        focusNode: only,
        rangeCount: 1,
        getRangeAt: () => range,
      });
      h.runner.translateSelection();
      expect(h.runner.getState()).toEqual({ status: 'translating' });
    });

    it('elemento ativo é o host de um Shadow DOM ABERTO cujo campo real está focado = editable', () => {
      const h = selectPlain('texto de uma página com componente web');
      const host = el('div');
      const shadow = host.attachShadow({ mode: 'open' });
      const field = document.createElement('input');
      shadow.append(field);
      // O navegador retargeta `document.activeElement` para o host; o campo real
      // só aparece em `shadowRoot.activeElement`.
      Object.defineProperty(shadow, 'activeElement', { value: field, configurable: true });
      h.setActive(host);
      h.runner.translateSelection();
      expect(h.runner.getState()).toEqual({ status: 'refused', reason: 'editable' });
      expect(h.connect).not.toHaveBeenCalled();
    });

    it('Ctrl+A: o próprio documento como ancestral comum, com um textarea no corpo = editable', () => {
      const h = setup();
      textIn(el('p'), 'Primeiro parágrafo.');
      el('textarea');
      textIn(el('p'), 'Último parágrafo.');
      const range = document.createRange();
      range.setStart(document, 0);
      range.setEnd(document, document.childNodes.length);
      expect(range.commonAncestorContainer.nodeType).toBe(9);
      h.setSelection({
        toString: () => 'Primeiro parágrafo. Último parágrafo.',
        anchorNode: document,
        focusNode: document,
        rangeCount: 1,
        getRangeAt: () => range,
      });
      h.runner.translateSelection();
      expect(h.runner.getState()).toEqual({ status: 'refused', reason: 'editable' });
      expect(h.connect).not.toHaveBeenCalled();
    });

    it('campo que só ENCOSTA na borda do intervalo (fica logo depois) não conta', () => {
      const h = setup();
      const first = textIn(el('p'), 'Só o primeiro parágrafo.');
      const field = el('textarea');
      const range = document.createRange();
      range.setStart(first, 0);
      // O intervalo termina EXATAMENTE antes do textarea: não o cobre.
      range.setEnd(document.body, [...document.body.childNodes].indexOf(field));
      h.setSelection({
        toString: () => 'Só o primeiro parágrafo.',
        anchorNode: first,
        focusNode: first,
        rangeCount: 1,
        getRangeAt: () => range,
      });
      h.runner.translateSelection();
      expect(h.runner.getState()).toEqual({ status: 'translating' });
    });

    describe('Shadow DOM aberto no MEIO do intervalo', () => {
      /** Seleção entre dois parágrafos, com um host (com shadow aberto) no meio. */
      function acrossHost(fill: (shadow: ShadowRoot) => void, { inside = true } = {}): Harness {
        const h = setup();
        const before = textIn(el('p'), 'Início do trecho.');
        const host = el('div');
        fill(host.attachShadow({ mode: 'open' }));
        const after = textIn(el('p'), 'Fim do trecho.');
        const range = document.createRange();
        range.setStart(before, 0);
        // `inside = false`: o intervalo acaba ANTES do host, que fica fora.
        if (inside) range.setEnd(after, after.length);
        else range.setEnd(document.body, [...document.body.childNodes].indexOf(host));
        h.setSelection({
          toString: () => 'Início do trecho. Fim do trecho.',
          anchorNode: before,
          focusNode: after,
          rangeCount: 1,
          getRangeAt: () => range,
        });
        return h;
      }

      // `Range.intersectsNode` devolve false para nós de OUTRA árvore (o shadow
      // root), então o teste é feito no HOST, que está na árvore da página.
      it.each([
        ['textarea', () => document.createElement('textarea')],
        ['input', () => document.createElement('input')],
        [
          'contenteditable',
          () => {
            const div = document.createElement('div');
            div.setAttribute('contenteditable', 'true');
            return div;
          },
        ],
      ])('um %s dentro do shadow do host no meio = editable', (_name, make) => {
        const h = acrossHost((shadow) => shadow.append(make()));
        h.runner.translateSelection();
        expect(h.runner.getState()).toEqual({ status: 'refused', reason: 'editable' });
        expect(h.connect).not.toHaveBeenCalled();
      });

      it('campo num shadow ANINHADO (shadow dentro de shadow) = editable', () => {
        const h = acrossHost((shadow) => {
          const inner = document.createElement('div');
          shadow.append(inner);
          inner.attachShadow({ mode: 'open' }).append(document.createElement('textarea'));
        });
        h.runner.translateSelection();
        expect(h.runner.getState()).toEqual({ status: 'refused', reason: 'editable' });
      });

      it('host sem nenhum campo no shadow não recusa', () => {
        const h = acrossHost((shadow) => shadow.append(document.createElement('span')));
        h.runner.translateSelection();
        expect(h.runner.getState()).toEqual({ status: 'translating' });
      });

      it('host com campo no shadow, mas FORA do intervalo, não recusa', () => {
        const h = acrossHost((shadow) => shadow.append(document.createElement('textarea')), {
          inside: false,
        });
        h.runner.translateSelection();
        expect(h.runner.getState()).toEqual({ status: 'translating' });
      });
    });

    it.each([
      ['hidden'],
      ['checkbox'],
      ['radio'],
      ['button'],
      ['submit'],
      ['reset'],
      ['image'],
      ['range'],
      ['color'],
      ['file'],
    ])('input type=%s entre as pontas NÃO recusa (não carrega texto digitado)', (type) => {
      // Um token CSRF escondido, um checkbox estilizado ou um botão entre dois
      // parágrafos não são rascunho nem senha (achado P2 do reviewer).
      const h = setup();
      const before = textIn(el('p'), 'Início do trecho.');
      el('input', { type });
      const after = textIn(el('p'), 'Fim do trecho.');
      const range = document.createRange();
      range.setStart(before, 0);
      range.setEnd(after, after.length);
      h.setSelection({
        toString: () => 'Início do trecho. Fim do trecho.',
        anchorNode: before,
        focusNode: after,
        rangeCount: 1,
        getRangeAt: () => range,
      });
      h.runner.translateSelection();
      expect(h.runner.getState()).toEqual({ status: 'translating' });
    });

    it.each([['text'], ['search'], ['email'], ['tel'], ['url'], ['number'], ['date']])(
      'input type=%s entre as pontas continua recusando (campo de digitação)',
      (type) => {
        const h = setup();
        const before = textIn(el('p'), 'Início do trecho.');
        el('input', { type });
        const after = textIn(el('p'), 'Fim do trecho.');
        const range = document.createRange();
        range.setStart(before, 0);
        range.setEnd(after, after.length);
        h.setSelection({
          toString: () => 'Início do trecho. Fim do trecho.',
          anchorNode: before,
          focusNode: after,
          rangeCount: 1,
          getRangeAt: () => range,
        });
        h.runner.translateSelection();
        expect(h.runner.getState()).toEqual({ status: 'refused', reason: 'editable' });
      },
    );

    it('host de Shadow DOM aberto sem campo focado não recusa', () => {
      const h = selectPlain('texto de uma página com componente web');
      const host = el('div');
      host.attachShadow({ mode: 'open' }).append(document.createElement('span'));
      h.setActive(host);
      h.runner.translateSelection();
      expect(h.runner.getState()).toEqual({ status: 'translating' });
    });
  });

  it('randomUUID que lança: nenhuma Port é aberta e o estado é error interrupted', () => {
    // O id é gerado ANTES de abrir a Port: se falhasse depois, ficaria uma Port
    // aberta sem job (achado P3 do reviewer).
    const connect = vi.fn((name: string) => createFakePort(name).port);
    const runner = createSelectionRunner({
      getSelection: () => {
        const node = textIn(el('p'), 'texto normal');
        return fakeSelection('texto normal', node);
      },
      getActiveElement: () => null,
      connect: (name) => connect(name) as PortLike,
      randomUUID: () => {
        throw new Error('sem contexto seguro');
      },
      setInterval: () => 0,
      clearInterval: () => undefined,
    });
    runner.translateSelection();
    expect(runner.getState()).toEqual({ status: 'error', error: 'interrupted' });
    expect(connect).not.toHaveBeenCalled();
  });

  it.each([['pre'], ['code'], ['script']])('seleção dentro de <%s> = excluded', (tag) => {
    const h = setup();
    const host = el(tag);
    const inner = document.createElement('span');
    host.append(inner);
    const node = textIn(inner, 'const x = 1');
    h.setSelection(fakeSelection('const x = 1', node));
    h.runner.translateSelection();
    expect(h.runner.getState()).toEqual({ status: 'refused', reason: 'excluded' });
    expect(h.connect).not.toHaveBeenCalled();
  });

  it('seleção dentro do host [data-lerium-ui] = excluded', () => {
    const h = setup();
    const host = el('div', { 'data-lerium-ui': '' });
    const node = textIn(host, 'texto do balão');
    h.setSelection(fakeSelection('texto do balão', node));
    h.runner.translateSelection();
    expect(h.runner.getState()).toEqual({ status: 'refused', reason: 'excluded' });
  });

  it('começar em <pre> e terminar fora também recusa (âncora ou foco)', () => {
    const h = setup();
    const pre = el('pre');
    const a = textIn(pre, 'a');
    const b = textIn(el('p'), 'b');
    h.setSelection(fakeSelection('a b', a, b));
    h.runner.translateSelection();
    expect(h.runner.getState()).toEqual({ status: 'refused', reason: 'excluded' });
    h.setSelection(fakeSelection('a b', b, a));
    h.runner.translateSelection();
    expect(h.runner.getState()).toEqual({ status: 'refused', reason: 'excluded' });
  });

  it('exatamente MAX_SEGMENT_CHARS é aceita; um a mais = too_long', () => {
    expect(MAX_SEGMENT_CHARS).toBe(6000);
    const ok = selectPlain('a'.repeat(MAX_SEGMENT_CHARS));
    ok.runner.translateSelection();
    expect(ok.runner.getState().status).toBe('translating');

    const big = selectPlain('a'.repeat(MAX_SEGMENT_CHARS + 1));
    big.runner.translateSelection();
    expect(big.runner.getState()).toEqual({ status: 'refused', reason: 'too_long' });
    expect(big.connect).not.toHaveBeenCalled();
  });

  it('o limite vale depois do trim', () => {
    const h = selectPlain(`  ${'a'.repeat(MAX_SEGMENT_CHARS)}  `);
    h.runner.translateSelection();
    expect(h.runner.getState().status).toBe('translating');
  });

  it('refused emite o estado ao ouvinte', () => {
    const h = selectPlain('');
    h.runner.translateSelection();
    expect(h.states).toEqual([{ status: 'refused', reason: 'empty' }]);
  });
});

describe('envio', () => {
  it('abre a Port da seleção e envia UMA unidade sel-0 com o texto aparado', () => {
    const h = selectPlain('  Primeira linha\n\nsegunda   linha \n');
    h.runner.translateSelection();
    expect(h.connect).toHaveBeenCalledTimes(1);
    expect(h.connect).toHaveBeenCalledWith(SELECTION_JOB_PORT_NAME);
    expect(SELECTION_UNIT_ID).toBe('sel-0');
    expect(h.ports[0]?.sent).toEqual([
      {
        type: 'job:unit',
        jobId: JOB_IDS[0],
        unitId: 'sel-0',
        text: 'Primeira linha\n\nsegunda   linha',
      },
    ]);
    expect(h.runner.getState()).toEqual({ status: 'translating' });
    expect(h.states).toEqual([{ status: 'translating' }]);
  });

  it('lê a seleção no momento da chamada', () => {
    const h = setup();
    const node = textIn(el('p'), 'primeira');
    h.setSelection(fakeSelection('primeira', node));
    const node2 = textIn(el('p'), 'segunda');
    h.setSelection(fakeSelection('segunda', node2));
    h.runner.translateSelection();
    expect(h.ports[0]?.sent[0]?.text).toBe('segunda');
  });

  it('ping a cada PING_INTERVAL_MS enquanto traduz', () => {
    const h = selectPlain('olá');
    h.runner.translateSelection();
    expect(h.intervals).toHaveLength(1);
    expect(h.intervals[0]?.ms).toBe(PING_INTERVAL_MS);
    expect(PING_INTERVAL_MS).toBe(20_000);
    h.intervals[0]?.fn();
    h.intervals[0]?.fn();
    expect(h.ports[0]?.sent.filter((m) => m.type === 'job:ping')).toEqual([
      { type: 'job:ping', jobId: JOB_IDS[0] },
      { type: 'job:ping', jobId: JOB_IDS[0] },
    ]);
  });
});

describe('resultado', () => {
  it('done com targetLanguage', () => {
    const h = selectPlain('hello world');
    h.runner.translateSelection();
    h.ports[0]?.emit(okResult(JOB_IDS[0] as string, 'olá mundo', { targetLanguage: 'pt-BR' }));
    expect(h.runner.getState()).toEqual({
      status: 'done',
      text: 'olá mundo',
      targetLanguage: 'pt-BR',
    });
  });

  it('done sem targetLanguage não tem a chave', () => {
    const h = selectPlain('hello world');
    h.runner.translateSelection();
    h.ports[0]?.emit(okResult(JOB_IDS[0] as string, 'olá mundo'));
    const state = h.runner.getState();
    expect(state).toEqual({ status: 'done', text: 'olá mundo' });
    expect('targetLanguage' in state).toBe(false);
  });

  it('job:progress é ignorado', () => {
    const h = selectPlain('hello');
    h.runner.translateSelection();
    h.ports[0]?.emit({ type: 'job:progress', jobId: JOB_IDS[0], unitId: 'sel-0', chars: 3 });
    expect(h.runner.getState()).toEqual({ status: 'translating' });
  });

  it.each([
    ['timeout', 'timeout'],
    ['network', 'network'],
    ['forbidden', 'forbidden'],
    ['model_missing', 'model_missing'],
    ['invalid_config', 'invalid_config'],
    ['busy', 'busy'],
    ['http_error', 'translation_failed'],
    ['truncated', 'translation_failed'],
    ['empty_response', 'translation_failed'],
    ['cancelled', 'translation_failed'],
    ['internal_error', 'translation_failed'],
  ])('erro da unidade %s vira o código %s', (kind, code) => {
    const h = selectPlain('hello');
    h.runner.translateSelection();
    h.ports[0]?.emit(errResult(JOB_IDS[0] as string, kind));
    expect(h.runner.getState()).toEqual({ status: 'error', error: code });
  });

  it.each(['invalid_config', 'model_missing', 'forbidden', 'network', 'settings_unavailable'])(
    'job:fatal %s vira o mesmo código',
    (error) => {
      const h = selectPlain('hello');
      h.runner.translateSelection();
      h.ports[0]?.emit({ type: 'job:fatal', jobId: JOB_IDS[0], error });
      expect(h.runner.getState()).toEqual({ status: 'error', error });
    },
  );

  it('Port que cai sem resultado = interrupted', () => {
    const h = selectPlain('hello');
    h.runner.translateSelection();
    h.ports[0]?.drop();
    expect(h.runner.getState()).toEqual({ status: 'error', error: 'interrupted' });
  });

  it('saída implausível é recusada e o texto não aparece no estado', () => {
    const source = 'palavra '.repeat(30).trim();
    const h = selectPlain(source);
    h.runner.translateSelection();
    h.ports[0]?.emit(okResult(JOB_IDS[0] as string, 'x'));
    const state = h.runner.getState();
    expect(state).toEqual({ status: 'error', error: 'implausible_output' });
    expect(JSON.stringify(state)).not.toContain('"x"');
  });

  it('saída vazia (só espaços) vira translation_failed', () => {
    const h = selectPlain('hello');
    h.runner.translateSelection();
    h.ports[0]?.emit(okResult(JOB_IDS[0] as string, '  \n '));
    expect(h.runner.getState()).toEqual({ status: 'error', error: 'translation_failed' });
  });

  it('o erro nunca carrega texto do worker', () => {
    const h = selectPlain('hello');
    h.runner.translateSelection();
    h.ports[0]?.emit({
      ...errResult(JOB_IDS[0] as string, 'timeout'),
      message: 'texto da página vazado',
    });
    expect(JSON.stringify(h.runner.getState())).not.toContain('vazado');
  });
});

describe('término e limpeza', () => {
  const finish: [string, (h: Harness) => void][] = [
    ['done', (h) => h.ports[0]?.emit(okResult(JOB_IDS[0] as string, 'olá'))],
    ['erro da unidade', (h) => h.ports[0]?.emit(errResult(JOB_IDS[0] as string, 'timeout'))],
    ['fatal', (h) => h.ports[0]?.emit({ type: 'job:fatal', jobId: JOB_IDS[0], error: 'network' })],
    ['Port caída', (h) => h.ports[0]?.drop()],
    ['cancel', (h) => h.runner.cancel()],
    ['dispose', (h) => h.runner.dispose()],
  ];

  it.each(finish)('%s limpa o intervalo e desconecta a Port', (_name, end) => {
    const h = selectPlain('hello');
    h.runner.translateSelection();
    end(h);
    expect(h.intervals[0]?.cleared).toBe(true);
    expect(h.ports[0]?.disconnectCount()).toBeGreaterThanOrEqual(1);
  });

  it('recusa nunca cria intervalo nem Port', () => {
    const h = selectPlain('');
    h.runner.translateSelection();
    expect(h.intervals).toHaveLength(0);
    expect(h.ports).toHaveLength(0);
  });

  it('depois de um término o ping não sai mais', () => {
    const h = selectPlain('hello');
    h.runner.translateSelection();
    h.ports[0]?.emit(okResult(JOB_IDS[0] as string, 'olá'));
    const before = h.ports[0]?.sent.length;
    h.intervals[0]?.fn();
    expect(h.ports[0]?.sent.length).toBe(before);
  });

  it('cancel volta a idle e ignora o resultado tardio', () => {
    const h = selectPlain('hello');
    h.runner.translateSelection();
    h.runner.cancel();
    expect(h.runner.getState()).toEqual({ status: 'idle' });
    h.ports[0]?.emit(okResult(JOB_IDS[0] as string, 'olá'));
    expect(h.runner.getState()).toEqual({ status: 'idle' });
  });

  it('cancel em idle não emite', () => {
    const h = setup();
    h.runner.cancel();
    expect(h.states).toEqual([]);
  });

  it('segunda chamada cancela a primeira; o resultado tardio dela é descartado', () => {
    const h = selectPlain('hello');
    h.runner.translateSelection();
    h.runner.translateSelection();
    expect(h.ports).toHaveLength(2);
    expect(h.ports[0]?.disconnectCount()).toBeGreaterThanOrEqual(1);
    expect(h.intervals[0]?.cleared).toBe(true);
    expect(h.ports[1]?.sent[0]?.jobId).toBe(JOB_IDS[1]);

    // Resultado do job antigo (pela Port velha e também por jobId velho na nova).
    h.ports[0]?.emit(okResult(JOB_IDS[0] as string, 'VELHO'));
    h.ports[1]?.emit(okResult(JOB_IDS[0] as string, 'VELHO'));
    expect(h.runner.getState()).toEqual({ status: 'translating' });

    h.ports[1]?.emit(okResult(JOB_IDS[1] as string, 'NOVO'));
    expect(h.runner.getState()).toEqual({ status: 'done', text: 'NOVO' });
  });

  it('a queda da Port cancelada não vira erro do job novo', () => {
    const h = selectPlain('hello');
    h.runner.translateSelection();
    h.runner.translateSelection();
    h.ports[0]?.drop();
    expect(h.runner.getState()).toEqual({ status: 'translating' });
  });

  it('unitId diferente de sel-0 é descartado', () => {
    const h = selectPlain('hello');
    h.runner.translateSelection();
    h.ports[0]?.emit({ ...okResult(JOB_IDS[0] as string, 'olá'), unitId: 'sel-1' });
    expect(h.runner.getState()).toEqual({ status: 'translating' });
  });

  it('jobId alheio é descartado', () => {
    const h = selectPlain('hello');
    h.runner.translateSelection();
    h.ports[0]?.emit(okResult(JOB_IDS[2] as string, 'olá'));
    h.ports[0]?.emit({ type: 'job:fatal', jobId: JOB_IDS[2], error: 'network' });
    expect(h.runner.getState()).toEqual({ status: 'translating' });
  });

  it('mensagem inválida é ignorada', () => {
    const h = selectPlain('hello');
    h.runner.translateSelection();
    const invalid = [
      null,
      42,
      'x',
      {},
      { type: 'job:result' },
      { type: 'job:fatal', jobId: JOB_IDS[0], error: 'zzz' },
    ];
    for (const bad of invalid) h.ports[0]?.emit(bad);
    expect(h.runner.getState()).toEqual({ status: 'translating' });
  });

  it('nova solicitação depois de done recomeça', () => {
    const h = selectPlain('hello');
    h.runner.translateSelection();
    h.ports[0]?.emit(okResult(JOB_IDS[0] as string, 'olá'));
    h.runner.translateSelection();
    expect(h.runner.getState()).toEqual({ status: 'translating' });
    expect(h.ports).toHaveLength(2);
  });

  it('dispose solta os ouvintes e vira no-op', () => {
    const h = selectPlain('hello');
    const seen: SelectionState[] = [];
    h.runner.subscribe((s) => seen.push(s));
    h.runner.translateSelection();
    h.runner.dispose();
    const count = seen.length;
    h.ports[0]?.emit(okResult(JOB_IDS[0] as string, 'olá'));
    h.runner.translateSelection();
    expect(seen).toHaveLength(count);
    expect(h.ports).toHaveLength(1);
  });

  it('unsubscribe para de notificar', () => {
    const h = selectPlain('hello');
    const seen: SelectionState[] = [];
    const off = h.runner.subscribe((s) => seen.push(s));
    off();
    h.runner.translateSelection();
    expect(seen).toEqual([]);
  });

  it('ouvinte que lança não derruba o runner nem os outros ouvintes', () => {
    const h = selectPlain('hello');
    h.runner.subscribe(() => {
      throw new Error('ouvinte ruim');
    });
    const seen: SelectionState[] = [];
    h.runner.subscribe((s) => seen.push(s));
    h.runner.translateSelection();
    h.ports[0]?.emit(okResult(JOB_IDS[0] as string, 'olá'));
    expect(h.runner.getState()).toEqual({ status: 'done', text: 'olá' });
    expect(seen.map((s) => s.status)).toEqual(['translating', 'done']);
  });

  it('connect que lança vira interrupted, sem intervalo', () => {
    const h = selectPlain('hello');
    h.connect.mockImplementationOnce(() => {
      throw new Error('contexto invalidado');
    });
    h.runner.translateSelection();
    expect(h.runner.getState()).toEqual({ status: 'error', error: 'interrupted' });
    expect(h.intervals).toHaveLength(0);
  });

  it('postMessage que lança vira interrupted e limpa tudo', () => {
    const h = selectPlain('hello');
    h.connect.mockImplementationOnce((name: string) => {
      const fake = createFakePort(name);
      h.ports.push(fake);
      return {
        ...fake.port,
        postMessage: () => {
          throw new Error('Port fechada');
        },
      };
    });
    h.runner.translateSelection();
    expect(h.runner.getState()).toEqual({ status: 'error', error: 'interrupted' });
    expect(h.intervals.every((i) => i.cleared)).toBe(true);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { collectTextNodes, LERIUM_UI_ATTRIBUTE } from '../../src/content/dom-collector';
import {
  bindSelectionBalloon,
  BALLOON_ANNOUNCE_DELAY_MS,
  BALLOON_CSS,
  createSelectionBalloon,
  type SelectionBalloon,
  type SelectionBalloonDeps,
} from '../../src/content/selection-balloon';
import type { SelectionRunner, SelectionState } from '../../src/content/selection-runner';

let roots: ShadowRoot[];
let balloons: SelectionBalloon[] = [];

beforeEach(() => {
  document.documentElement.replaceChildren(
    document.createElement('head'),
    document.createElement('body'),
  );
  document.body.append(Object.assign(document.createElement('p'), { textContent: 'Capítulo um.' }));
  roots = [];
  const original = HTMLElement.prototype.attachShadow;
  vi.spyOn(HTMLElement.prototype, 'attachShadow').mockImplementation(function (
    this: HTMLElement,
    init: ShadowRootInit,
  ) {
    const root = original.call(this, init);
    roots.push(root);
    return root;
  });
});

afterEach(() => {
  for (const balloon of balloons) balloon.dispose();
  balloons = [];
  vi.restoreAllMocks();
  Reflect.deleteProperty(HTMLElement.prototype, 'showPopover');
  Reflect.deleteProperty(HTMLElement.prototype, 'hidePopover');
});

function stubPopover(showImpl?: () => void) {
  const showPopover = vi.fn(function (this: HTMLElement) {
    showImpl?.();
  });
  const hidePopover = vi.fn();
  for (const [name, value] of [
    ['showPopover', showPopover],
    ['hidePopover', hidePopover],
  ] as const) {
    Object.defineProperty(HTMLElement.prototype, name, {
      value,
      configurable: true,
      writable: true,
    });
  }
  return { showPopover, hidePopover };
}

function setup(overrides: Partial<SelectionBalloonDeps> = {}) {
  let nextId = 1;
  const timers = new Map<number, { fn: () => void; ms: number }>();
  const frames = new Map<number, () => void>();
  const trusted = new WeakSet<Event>();
  const onClose = vi.fn();
  const deps: SelectionBalloonDeps = {
    doc: document,
    setTimeout: vi.fn((fn: () => void, ms: number) => {
      const id = nextId++;
      timers.set(id, { fn, ms });
      return id;
    }),
    clearTimeout: vi.fn((id: unknown) => {
      timers.delete(id as number);
    }),
    requestFrame: vi.fn((cb: () => void) => {
      const id = nextId++;
      frames.set(id, cb);
      return id;
    }),
    cancelFrame: vi.fn((id: unknown) => {
      frames.delete(id as number);
    }),
    onClose,
    isTrusted: (event) => trusted.has(event),
    ...overrides,
  };
  const balloon = createSelectionBalloon(deps);
  balloons.push(balloon);

  const flush = (): void => {
    for (let guard = 0; (frames.size > 0 || timers.size > 0) && guard < 10; guard += 1) {
      const pendingFrames = [...frames.values()];
      frames.clear();
      for (const cb of pendingFrames) cb();
      const pendingTimers = [...timers.values()];
      timers.clear();
      for (const { fn } of pendingTimers) fn();
    }
  };
  const hosts = (): Element[] => [...document.querySelectorAll(`[${LERIUM_UI_ATTRIBUTE}]`)];
  const q = <T extends Element>(selector: string): T => {
    const element = roots.at(-1)?.querySelector<T>(selector) ?? null;
    if (element === null) throw new Error(`sem ${selector}`);
    return element;
  };
  const trustedEvent = <E extends Event>(event: E): E => {
    trusted.add(event);
    return event;
  };
  const press = (key: string, isTrusted: boolean): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    if (isTrusted) trusted.add(event);
    document.body.dispatchEvent(event);
    return event;
  };
  return { balloon, deps, onClose, timers, frames, flush, hosts, q, trustedEvent, press };
}

const done = (text: string, targetLanguage?: 'pt-BR'): SelectionState =>
  targetLanguage === undefined
    ? { status: 'done', text }
    : { status: 'done', text, targetLanguage };

describe('createSelectionBalloon', () => {
  it('fica oculto em idle e não cria nada no DOM', () => {
    const { balloon, hosts } = setup();
    balloon.update({ status: 'idle' });
    expect(hosts()).toHaveLength(0);
  });

  it('mostra translating, done, error e refused', () => {
    const { balloon, q } = setup();
    balloon.update({ status: 'translating' });
    expect(q('.title').textContent).toBe('Traduzindo a seleção…');
    balloon.update(done('Olá, mundo.'));
    expect(q('.body').textContent).toBe('Olá, mundo.');
    balloon.update({ status: 'error', error: 'network' });
    expect(q('.body').textContent).toContain('Ollama');
    balloon.update({ status: 'refused', reason: 'empty' });
    expect(q('.body').textContent).toBe('Selecione um trecho de texto na página e tente de novo.');
  });

  it('não some sozinho: nenhum timer de ocultação', () => {
    const { balloon, timers, flush, hosts } = setup();
    balloon.update(done('Texto.'));
    flush();
    expect(timers.size).toBe(0);
    expect(hosts()).toHaveLength(1);
  });

  it('o resultado entra só como texto, sem criar elementos', () => {
    const { balloon, q } = setup();
    const hostile = '<img src=x onerror=alert(1)><script>alert(2)</script><b>negrito</b>';
    balloon.update(done(hostile));
    const body = q<HTMLElement>('.body');
    expect(body.textContent).toBe(hostile);
    expect(body.children).toHaveLength(0);
    expect(roots[0]?.querySelector('img, script, b')).toBeNull();
  });

  it('aplica lang só com código de idioma válido', () => {
    const { balloon, q } = setup();
    balloon.update(done('Olá', 'pt-BR'));
    expect(q('.body').getAttribute('lang')).toBe('pt-BR');
    // Um código inventado (fora do tipo) não pode virar atributo.
    balloon.update({ status: 'done', text: 'x', targetLanguage: '"><x' as never });
    expect(q('.body').hasAttribute('lang')).toBe(false);
    balloon.update(done('sem idioma'));
    expect(q('.body').hasAttribute('lang')).toBe(false);
  });

  it('shadow root fechado, host só com data-lerium-ui, fora da coleta de texto', () => {
    const { balloon, hosts } = setup();
    balloon.update(done('Texto traduzido'));
    const host = hosts()[0] as HTMLElement;
    expect(host.shadowRoot).toBeNull();
    expect(host.tagName).toBe('DIV');
    expect(host.getAttributeNames()).toEqual([LERIUM_UI_ATTRIBUTE]);
    const collected = collectTextNodes(document.body).map((node) => node.textContent);
    expect(collected.join(' ')).not.toContain('Texto traduzido');
  });

  it('região com nome fixo e status separado sem o texto traduzido', () => {
    const { balloon, q, flush } = setup();
    balloon.update(done('Uma tradução longa e secreta.'));
    expect(q('[role="region"]').getAttribute('aria-label')).toBe('Tradução da seleção');
    // A primeira escrita espera o atraso: nada antes dele.
    expect(q('[role="status"]').textContent).toBe('');
    flush();
    expect(q('[role="status"]').textContent).toBe('Tradução pronta.');
    expect(q('[role="status"]').textContent).not.toContain('secreta');
  });

  it('a primeira escrita do anúncio usa o atraso; as seguintes, o quadro', () => {
    const { balloon, deps, flush, q } = setup();
    balloon.update({ status: 'translating' });
    expect(deps.setTimeout).toHaveBeenCalledWith(expect.any(Function), BALLOON_ANNOUNCE_DELAY_MS);
    flush();
    expect(q('[role="status"]').textContent).toBe('Traduzindo a seleção…');
    balloon.update(done('x'));
    expect(deps.requestFrame).toHaveBeenCalled();
  });

  it('Fechar confiável chama onClose; clique não confiável é ignorado', () => {
    const { balloon, q, onClose, trustedEvent } = setup();
    balloon.update(done('x'));
    const button = q<HTMLButtonElement>('button');
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onClose).not.toHaveBeenCalled();
    button.dispatchEvent(trustedEvent(new MouseEvent('click', { bubbles: true })));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Esc confiável fecha sem preventDefault; não confiável é ignorado', () => {
    const { balloon, onClose, press } = setup();
    balloon.update(done('x'));
    expect(press('Escape', false).defaultPrevented).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
    const pageListener = vi.fn();
    document.body.addEventListener('keydown', pageListener);
    const event = press('Escape', true);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(false);
    // A página ainda recebe o Esc (nem stopPropagation nem stopImmediate).
    expect(pageListener).toHaveBeenCalledTimes(1);
    press('a', true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Esc durante composição de IME (isComposing) não fecha o balão nem cancela o job', () => {
    // O Esc de quem está compondo texto (japonês, chinês...) cancela a composição,
    // não deve fechar o balão (achado P3 do reviewer).
    const { balloon, onClose, trustedEvent } = setup();
    balloon.update(done('x'));
    const composing = new KeyboardEvent('keydown', {
      key: 'Escape',
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });
    document.body.dispatchEvent(trustedEvent(composing));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('o ouvinte de Esc só existe enquanto visível e sai no dispose', () => {
    const add = vi.spyOn(document, 'addEventListener');
    const remove = vi.spyOn(document, 'removeEventListener');
    const { balloon, onClose, press } = setup();
    expect(add.mock.calls.filter(([type]) => type === 'keydown')).toHaveLength(0);
    balloon.update(done('x'));
    balloon.update({ status: 'translating' });
    expect(add.mock.calls.filter(([type]) => type === 'keydown')).toHaveLength(1);
    balloon.update({ status: 'idle' });
    expect(remove.mock.calls.filter(([type]) => type === 'keydown')).toHaveLength(1);
    press('Escape', true);
    expect(onClose).not.toHaveBeenCalled();
    balloon.update(done('y'));
    balloon.dispose();
    expect(remove.mock.calls.filter(([type]) => type === 'keydown')).toHaveLength(2);
    press('Escape', true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('nunca rouba o foco ao aparecer', () => {
    const outside = Object.assign(document.createElement('button'), { textContent: 'página' });
    document.body.append(outside);
    outside.focus();
    const { balloon } = setup();
    balloon.update(done('x'));
    expect(document.activeElement).toBe(outside);
  });

  it('devolve o foco à página ao fechar com o foco dentro', () => {
    const outside = Object.assign(document.createElement('button'), { textContent: 'página' });
    document.body.append(outside);
    outside.focus();
    const { balloon, q } = setup();
    balloon.update(done('x'));
    const panel = q<HTMLElement>('.balloon');
    const close = q<HTMLButtonElement>('button');
    // O jsdom não move o foco para dentro de shadow DOM de forma confiável:
    // simulamos o `focusin` que o navegador emitiria.
    panel.dispatchEvent(new FocusEvent('focusin', { relatedTarget: outside }));
    outside.blur();
    const focus = vi.spyOn(outside, 'focus');
    balloon.update({ status: 'idle' });
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(close.isConnected).toBe(false);
  });

  it('não devolve o foco se ele não estava dentro', () => {
    const outside = document.createElement('button');
    document.body.append(outside);
    const { balloon } = setup();
    balloon.update(done('x'));
    const focus = vi.spyOn(outside, 'focus');
    balloon.update({ status: 'idle' });
    expect(focus).not.toHaveBeenCalled();
  });

  // Expectativa ALTERADA de propósito pelo coordenador: antes o `preventDefault`
  // cobria também o texto do resultado, e então a tradução não podia ser
  // selecionada nem copiada com o mouse. Agora o resultado fica de fora.
  it('mousedown e pointerdown: preventDefault no painel; não no botão nem no texto do resultado', () => {
    const { balloon, q } = setup();
    balloon.update(done('x'));
    for (const type of ['mousedown', 'pointerdown']) {
      const onTitle = new MouseEvent(type, { bubbles: true, cancelable: true });
      q('.title').dispatchEvent(onTitle);
      expect(onTitle.defaultPrevented).toBe(true);
      const onResult = new MouseEvent(type, { bubbles: true, cancelable: true });
      q('.body').dispatchEvent(onResult);
      expect(onResult.defaultPrevented).toBe(false);
      const onButton = new MouseEvent(type, { bubbles: true, cancelable: true });
      q('button').dispatchEvent(onButton);
      expect(onButton.defaultPrevented).toBe(false);
    }
  });

  it('mensagem fixa (sem resultado): o corpo volta a proteger a seleção da página', () => {
    const { balloon, q } = setup();
    balloon.update(done('x'));
    balloon.update({ status: 'refused', reason: 'empty' });
    for (const type of ['mousedown', 'pointerdown']) {
      const onBody = new MouseEvent(type, { bubbles: true, cancelable: true });
      q('.body').dispatchEvent(onBody);
      expect(onBody.defaultPrevented).toBe(true);
    }
  });

  it('falha de showPopover não lança e o balão continua visível', () => {
    stubPopover(() => {
      throw new DOMException('falhou', 'InvalidStateError');
    });
    const { balloon, hosts } = setup();
    expect(() => balloon.update(done('x'))).not.toThrow();
    expect(hosts()).toHaveLength(1);
  });

  it('usa a top layer quando a Popover API existe e a deixa ao ocultar', () => {
    const { showPopover, hidePopover } = stubPopover();
    const { balloon, hosts } = setup();
    balloon.update(done('x'));
    balloon.update({ status: 'translating' });
    expect(showPopover).toHaveBeenCalledTimes(1);
    expect(hosts()[0]?.getAttribute('popover')).toBe('manual');
    balloon.update({ status: 'idle' });
    expect(hidePopover).toHaveBeenCalledTimes(1);
    expect(hosts()).toHaveLength(0);
  });

  it('falha ao criar o shadow root não lança para fora', () => {
    vi.mocked(HTMLElement.prototype.attachShadow).mockImplementation(() => {
      throw new Error('sem shadow');
    });
    const { balloon, hosts } = setup();
    expect(() => balloon.update(done('x'))).not.toThrow();
    expect(hosts()).toHaveLength(0);
  });

  it('dispose remove host, timers e é idempotente; update depois dele é no-op', () => {
    const { balloon, hosts, timers, frames, deps } = setup();
    balloon.update(done('x'));
    expect(timers.size + frames.size).toBeGreaterThan(0);
    balloon.dispose();
    expect(hosts()).toHaveLength(0);
    expect(timers.size + frames.size).toBe(0);
    expect(deps.clearTimeout).toHaveBeenCalled();
    expect(() => balloon.dispose()).not.toThrow();
    balloon.update(done('y'));
    expect(hosts()).toHaveLength(0);
  });

  it('não chama console', () => {
    const spies = (['log', 'warn', 'error', 'info', 'debug'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => undefined),
    );
    const { balloon, flush } = setup();
    balloon.update({ status: 'translating' });
    balloon.update(done('x'));
    balloon.update({ status: 'error', error: 'busy' });
    flush();
    balloon.update({ status: 'idle' });
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it('o CSS fixa o canto inferior esquerdo e respeita os modos de acessibilidade', () => {
    expect(BALLOON_CSS).toContain('inset: auto auto 16px 16px');
    expect(BALLOON_CSS).toContain('forced-colors');
    expect(BALLOON_CSS).toContain('prefers-reduced-motion');
    expect(BALLOON_CSS).toContain('white-space: pre-wrap');
    expect(BALLOON_CSS).toContain('color-scheme: light dark');
    expect(BALLOON_CSS).toContain('min-height: 24px');
  });

  it('o texto do resultado declara user-select: text (uma página com user-select: none não o impede)', () => {
    // `all: initial` no :host deixa `user-select: auto`, e o valor usado de `auto`
    // herda `none` se a página o puser em html/body. Sem isso a tradução poderia
    // ficar impossível de copiar (achado do reviewer).
    expect(BALLOON_CSS).toMatch(/\.body\[data-result="yes"\]\s*\{[^}]*user-select:\s*text/);
  });
});

/** Runner falso mínimo: só o contrato de `subscribe`/`cancel`/`getState`. */
function fakeRunner(): SelectionRunner & { emit(state: SelectionState): void } {
  let state: SelectionState = { status: 'idle' };
  const listeners = new Set<(state: SelectionState) => void>();
  const emit = (next: SelectionState): void => {
    state = next;
    for (const listener of [...listeners]) listener(next);
  };
  return {
    translateSelection: vi.fn(),
    cancel: vi.fn(() => {
      if (state.status !== 'idle') emit({ status: 'idle' });
    }),
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose: vi.fn(),
    emit,
  };
}

describe('bindSelectionBalloon', () => {
  function bind(runner: SelectionRunner) {
    const { deps, hosts, q, trustedEvent, press } = setup();
    const { onClose: _unused, ...rest } = deps;
    void _unused;
    const bound = bindSelectionBalloon(runner, rest);
    balloons.push(bound);
    return { bound, hosts, q, trustedEvent, press };
  }

  it('lê o estado atual ao montar', () => {
    const runner = fakeRunner();
    runner.emit({ status: 'translating' });
    const { hosts } = bind(runner);
    // `setup()` também cria um balão solto (oculto); só o ligado tem host.
    expect(hosts()).toHaveLength(1);
  });

  it('acompanha o runner e Fechar chama runner.cancel, voltando a ocultar', () => {
    const runner = fakeRunner();
    const { hosts, q, trustedEvent } = bind(runner);
    expect(hosts()).toHaveLength(0);
    runner.emit({ status: 'translating' });
    expect(hosts()).toHaveLength(1);
    runner.emit(done('Pronto.'));
    expect(q('.body').textContent).toBe('Pronto.');
    q<HTMLButtonElement>('button').dispatchEvent(trustedEvent(new MouseEvent('click')));
    expect(runner.cancel).toHaveBeenCalledTimes(1);
    expect(hosts()).toHaveLength(0);
  });

  it('Esc cancela o runner; dispose solta a assinatura sem tocar no runner', () => {
    const runner = fakeRunner();
    const { bound, hosts, press } = bind(runner);
    runner.emit(done('x'));
    press('Escape', true);
    expect(runner.cancel).toHaveBeenCalledTimes(1);
    expect(hosts()).toHaveLength(0);
    bound.dispose();
    runner.emit({ status: 'translating' });
    expect(hosts()).toHaveLength(0);
    expect(runner.dispose).not.toHaveBeenCalled();
  });
});

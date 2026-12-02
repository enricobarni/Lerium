import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LERIUM_UI_ATTRIBUTE } from '../../src/content/dom-collector';
import { createSelectionFeature } from '../../src/content/selection-wiring';
import {
  SELECTION_TITLE_REFUSED,
  SELECTION_TRANSLATING_MESSAGE,
} from '../../src/shared/page-status-text';
import type { PortLike } from '../../src/shared/port-like';

/**
 * Shadow roots criados no teste: o balão usa shadow root FECHADO, então a única
 * forma de olhar dentro dele é guardar o que `attachShadow` devolve.
 */
let roots: ShadowRoot[] = [];

/** Título hoje na tela do balão (o último shadow root criado). */
const balloonTitle = (): string | null =>
  roots.at(-1)?.querySelector('.title')?.textContent ?? null;

beforeEach(() => {
  roots = [];
  const attach = Element.prototype.attachShadow;
  vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (
    this: Element,
    init: ShadowRootInit,
  ) {
    const root = attach.call(this, init);
    roots.push(root);
    return root;
  });
});

/**
 * Feature da seleção (runner + balão reais, Port falsa) montada como em
 * `src/content/index.ts`. Tempo e quadros são manuais; nada de `chrome`.
 */

function fakePort(name: string): PortLike {
  return {
    name,
    postMessage() {},
    disconnect() {},
    onMessage: { addListener() {}, removeListener() {} },
    onDisconnect: { addListener() {}, removeListener() {} },
  };
}

interface Options {
  selectedText?: string;
  /** `doc` do balão que lança ao montar (falha de montagem). */
  brokenDoc?: boolean;
}

function setup(options: Options = {}) {
  document.body.innerHTML = '<p id="p">Texto da página para traduzir.</p>';
  const paragraph = document.getElementById('p') as HTMLElement;
  const text = options.selectedText ?? 'Texto da página';
  const connect = vi.fn((name: string) => fakePort(name));
  const clearInterval = vi.fn();
  const doc: Document = options.brokenDoc
    ? new Proxy(document, {
        get(target, prop) {
          if (prop === 'createElement') {
            return () => {
              throw new Error('falha ao montar');
            };
          }
          const value = Reflect.get(target, prop, target) as unknown;
          return typeof value === 'function' ? (value as () => unknown).bind(target) : value;
        },
      })
    : document;
  const selection = {
    toString: () => text,
    anchorNode: paragraph.firstChild,
    focusNode: paragraph.firstChild,
    rangeCount: text === '' ? 0 : 1,
    getRangeAt: () => ({
      commonAncestorContainer: paragraph.firstChild as Node,
      intersectsNode: () => false,
    }),
  };
  const feature = createSelectionFeature({
    doc,
    getSelection: () => selection,
    getActiveElement: () => null,
    connect,
    randomUUID: () => '00000000-0000-4000-8000-000000000002',
    setInterval: () => 1,
    clearInterval,
    setTimeout: () => 1,
    clearTimeout: () => undefined,
    requestFrame: () => 1,
    cancelFrame: () => undefined,
  });
  return { feature, connect, clearInterval };
}

const hosts = (): Element[] => [...document.querySelectorAll(`[${LERIUM_UI_ATTRIBUTE}]`)];

afterEach(() => {
  document.body.innerHTML = '';
  // O balão fica em documentElement, fora do body: limpa para não vazar entre testes.
  for (const host of hosts()) host.remove();
  vi.restoreAllMocks();
});

describe('createSelectionFeature', () => {
  it('cria o runner e o balão uma única vez, mesmo com vários comandos', () => {
    const { feature, connect } = setup();
    expect(hosts()).toHaveLength(0); // balão só aparece ao traduzir
    feature.translateSelection();
    // O balão está LIGADO ao runner: apareceu, com o texto de "traduzindo".
    // (Antes isto só exigia `<= 1`, e passava com zero balões.)
    expect(hosts()).toHaveLength(1);
    expect(balloonTitle()).toBe(SELECTION_TRANSLATING_MESSAGE);
    feature.translateSelection();
    // Uma só feature: mesmo repetindo o comando, continua UM balão no documento.
    expect(hosts()).toHaveLength(1);
    expect(roots).toHaveLength(1);
    expect(connect).toHaveBeenCalled();
    feature.dispose();
  });

  it('seleção traduzível vira ack started e abre a Port da seleção', () => {
    const { feature, connect } = setup();
    expect(feature.translateSelection()).toEqual({ status: 'started' });
    expect(connect).toHaveBeenCalledTimes(1);
    feature.dispose();
  });

  it('seleção vazia vira recusa com o motivo, sem abrir Port', () => {
    const { feature, connect } = setup({ selectedText: '' });
    expect(feature.translateSelection()).toEqual({ status: 'refused', reason: 'empty' });
    expect(connect).not.toHaveBeenCalled();
    // A recusa também aparece no balão (o popup pode estar fechado).
    expect(hosts()).toHaveLength(1);
    expect(balloonTitle()).toBe(SELECTION_TITLE_REFUSED);
    feature.dispose();
  });

  it('dispose é idempotente, solta o runner e remove o balão', () => {
    const { feature, clearInterval } = setup();
    feature.translateSelection();
    expect(hosts()).toHaveLength(1); // havia um balão para remover
    feature.dispose();
    expect(clearInterval).toHaveBeenCalled(); // runner descartado cancelou o relógio do job
    expect(hosts()).toHaveLength(0);
    expect(() => feature.dispose()).not.toThrow();
  });

  it('depois do dispose o comando não traduz nem lança', () => {
    const { feature, connect } = setup();
    feature.dispose();
    expect(() => feature.translateSelection()).not.toThrow();
    expect(connect).not.toHaveBeenCalled();
  });

  it('falha ao montar o balão não impede a seleção de ser traduzida', () => {
    const { feature, connect } = setup({ brokenDoc: true });
    expect(feature.translateSelection()).toEqual({ status: 'started' });
    expect(connect).toHaveBeenCalledTimes(1);
    expect(() => feature.dispose()).not.toThrow();
  });

  it('não escreve no console', () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => undefined),
    );
    const { feature } = setup({ brokenDoc: true });
    feature.translateSelection();
    feature.dispose();
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});

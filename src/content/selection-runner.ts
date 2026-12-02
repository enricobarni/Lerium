/**
 * Executor da tradução de SELEÇÃO no content script (ADR-005).
 *
 * Lê o que o usuário selecionou, decide se pode traduzir e, se puder, manda UMA
 * unidade ao service worker por uma Port própria (`SELECTION_JOB_PORT_NAME`),
 * atendida pelo mesmo handler do job de página. O resultado vira um estado
 * observável (`subscribe`/`getState`) que o balão da tarefa seguinte mostra.
 *
 * Por que um módulo separado do `job-runner`: aquele executor planeja, prioriza
 * e aplica no DOM da página inteira. Aqui há uma única unidade e nada é
 * escrito na página (o balão mostra o texto com `textContent`), então reusar
 * o `job-runner` traria complexidade sem benefício. Só o estilo (dependências
 * injetadas, `PING_INTERVAL_MS`, tratamento de Port que cai) é compartilhado.
 *
 * Privacidade (AGENTS regra 10): o texto selecionado é dado NÃO confiável e
 * possivelmente sensível. Ele só existe em duas variáveis locais e na mensagem
 * `job:unit`; nunca vai a `console`, a armazenamento ou ao estado de erro. Os
 * erros são códigos fechados: nem texto da página nem mensagem do worker.
 *
 * Sem `chrome` e sem `window`: seleção, elemento ativo, Port, UUID e timers
 * são injetados, para testar em jsdom.
 *
 * Regras:
 * - Só a ÚLTIMA solicitação vale: `translateSelection()` durante `translating`
 *   cancela a anterior (desconecta a Port) e começa outra.
 * - Cada job tem um `jobId` próprio. Toda mensagem passa por
 *   `parseWorkerToContent` e é descartada se o `jobId` ou o `unitId` não são
 *   os do job atual, o que também barra resultado tardio de job cancelado.
 * - Todo término (done, error, refused, cancel, dispose) limpa o intervalo do
 *   ping e desconecta a Port.
 */

import { checkLetterRatio } from '../core/letter-ratio';
import type { LanguageCode } from '../core/types';
import {
  parseWorkerToContent,
  SELECTION_JOB_PORT_NAME,
  type JobFatalErrorKind,
  type JobUnitErrorKind,
} from '../shared/page-messages';
import type { PortLike } from '../shared/port-like';
import { isExcludedElement, isInEditableContext } from './dom-collector';
import { PING_INTERVAL_MS } from './job-runner';
// O limite mora em `core/text-limits`; o `segmenter` só o reexporta.
import { MAX_SEGMENT_CHARS } from '../core/text-limits';

/** Id da única unidade do job de seleção; casa com o padrão de `isUnitId`. */
export const SELECTION_UNIT_ID = 'sel-0';

/** Por que a seleção não foi enviada (conjunto fechado). */
export type SelectionRefusalReason = 'empty' | 'editable' | 'excluded' | 'too_long';

/**
 * Código do erro: nunca texto. Os cinco primeiros são os fatais do worker;
 * `busy`/`timeout` vêm do erro da unidade; `translation_failed` agrupa as
 * demais falhas da unidade; `interrupted` é a Port que caiu (ou não abriu);
 * `implausible_output` é a saída que falhou na razão de letras.
 */
export type SelectionErrorCode =
  | JobFatalErrorKind
  | 'busy'
  | 'timeout'
  | 'translation_failed'
  | 'interrupted'
  | 'implausible_output';

export type SelectionState =
  | { readonly status: 'idle' }
  | { readonly status: 'translating' }
  | { readonly status: 'done'; readonly text: string; readonly targetLanguage?: LanguageCode }
  | { readonly status: 'error'; readonly error: SelectionErrorCode }
  | { readonly status: 'refused'; readonly reason: SelectionRefusalReason };

/** Subconjunto de `Range` usado aqui; o `Range` real do DOM o satisfaz. */
export interface RangeLike {
  readonly commonAncestorContainer: Node;
  /**
   * É ele que permite ver o que há ENTRE as pontas da seleção. OBRIGATÓRIO de
   * propósito: se fosse opcional, um dublê sem o método faria a checagem
   * "falhar aberta" em silêncio e deixaria passar um campo editável. O `Range`
   * real do DOM sempre o tem.
   */
  intersectsNode(node: Node): boolean;
}

/**
 * Subconjunto de `Selection` usado aqui. Os nós extremos, o ancestral comum e
 * o que o intervalo atravessa decidem se a seleção toca área editável ou
 * excluída.
 */
export interface SelectionLike {
  toString(): string;
  readonly anchorNode: Node | null;
  readonly focusNode: Node | null;
  readonly rangeCount: number;
  getRangeAt(index: number): RangeLike;
}

export interface SelectionRunnerDeps {
  /** No content real: `() => document.getSelection()`. */
  getSelection(): SelectionLike | null;
  /** No content real: `() => document.activeElement`. */
  getActiveElement(): Element | null;
  /** Abre a Port com o nome dado (no content real: `chrome.runtime.connect({ name })`). */
  connect(name: string): PortLike;
  randomUUID(): string;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (id: unknown) => void;
}

export interface SelectionRunner {
  /** Lê a seleção agora e a traduz, ou recusa com um motivo. */
  translateSelection(): void;
  /** Desiste do job (se houver), desconecta e volta a `idle`; resultado tardio é ignorado. */
  cancel(): void;
  getState(): SelectionState;
  /** Devolve a função que remove o ouvinte. Não é chamado no ato do registro. */
  subscribe(listener: (state: SelectionState) => void): () => void;
  /** Como `cancel`, sem emitir, e solta os ouvintes; comandos seguintes viram no-op. */
  dispose(): void;
}

interface ActiveJob {
  readonly jobId: string;
  /** O texto enviado: só para a checagem de plausibilidade, nunca exposto. */
  readonly source: string;
  readonly port: PortLike;
  timer: unknown;
  readonly onMessage: (message: unknown) => void;
  readonly onDisconnect: () => void;
}

const IDLE: SelectionState = { status: 'idle' };

/** Controles de formulário: o texto digitado neles não aparece como nó de texto da página. */
const FORM_CONTROLS = new Set(['input', 'textarea', 'select']);

const isFormControl = (element: Element): boolean =>
  FORM_CONTROLS.has(element.localName.toLowerCase());

/**
 * O elemento do nó: ele mesmo se for elemento, o `<html>` se for o documento
 * (um Ctrl+A pode ancorar no próprio documento; sem isto a seleção parecia
 * "vazia" e a recusa mostrava a mensagem errada), senão o pai (nó de texto).
 */
const elementOf = (node: Node): Element | null => {
  if (node.nodeType === 1) return node as Element;
  if (node.nodeType === 9) return (node as Document).documentElement;
  return node.parentElement;
};

/** O próprio elemento é `contenteditable` (o `isInEditableContext` só olha os ancestrais). */
function isSelfEditable(element: Element): boolean {
  const value = element.getAttribute('contenteditable');
  if (value !== null && ['', 'true', 'plaintext-only'].includes(value.trim().toLowerCase())) {
    return true;
  }
  return 'isContentEditable' in element && element.isContentEditable === true;
}

/** Editável: o elemento, um ancestral ou o documento (`designMode`). */
function isEditableElementOrAncestor(element: Element): boolean {
  if (isInEditableContext(element) || isSelfEditable(element)) return true;
  for (let current: Element | null = element; current !== null; current = current.parentElement) {
    if (isFormControl(current) || isSelfEditable(current)) return true;
  }
  return false;
}

const TYPED_FIELD_SELECTOR = 'input, textarea, select, [contenteditable]';

/**
 * `<input>` que NÃO carrega texto digitado: um token CSRF escondido, um checkbox
 * estilizado ou um botão entre dois parágrafos não são rascunho nem senha, e
 * recusar por eles só faria a recusa virar ruído. Os demais (text, search,
 * email, tel, url, number, password, data...) continuam recusando.
 */
const NON_TEXT_INPUT_TYPES = new Set([
  'hidden',
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'image',
  'range',
  'color',
  'file',
]);

/** Campo em que o usuário digita (ou escolhe): editável, `textarea`, `select` ou `input` de texto. */
function carriesTypedText(element: Element): boolean {
  if (element.localName.toLowerCase() === 'input') {
    const type = (element.getAttribute('type') ?? 'text').trim().toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  return isFormControl(element) || isSelfEditable(element);
}

/**
 * Há campo digitável dentro deste shadow root aberto (inclusive em shadow
 * aninhado)? Acima de 10 níveis recusa por cautela.
 */
function shadowHasTypedField(shadow: ShadowRoot, depth: number): boolean {
  if (depth > 10) return true;
  for (const candidate of shadow.querySelectorAll(TYPED_FIELD_SELECTOR)) {
    if (carriesTypedText(candidate)) return true;
  }
  for (const element of shadow.querySelectorAll('*')) {
    const inner = element.shadowRoot;
    if (inner !== null && shadowHasTypedField(inner, depth + 1)) return true;
  }
  return false;
}

/**
 * O intervalo selecionado ATRAVESSA algum campo editável ou de formulário?
 *
 * Âncora, foco e ancestral comum não bastam: num Ctrl+A, ou ao arrastar de um
 * parágrafo até outro, as pontas são texto comum e um `<div contenteditable>`
 * (rascunho de e-mail ou de comentário) no meio entra no texto selecionado.
 * `intersectsNode` olha tudo o que o intervalo cobre. Escolha conservadora: na
 * dúvida, recusa. Um campo fora do intervalo não conta.
 */
function rangeCrossesEditable(range: RangeLike): boolean {
  // Ctrl+A pode dar o próprio documento como ancestral comum.
  const root = elementOf(range.commonAncestorContainer);
  if (root === null) return false;
  for (const candidate of root.querySelectorAll(TYPED_FIELD_SELECTOR)) {
    if (carriesTypedText(candidate) && range.intersectsNode(candidate)) return true;
  }
  // Shadow DOM ABERTO: `querySelectorAll` não entra nele, e `intersectsNode`
  // devolve `false` para nós de OUTRA árvore (o shadow root). Por isso o teste
  // é feito no HOST, que está na árvore da página: se o intervalo o cobre e há
  // campo digitável lá dentro, recusa.
  for (const host of [root, ...root.querySelectorAll('*')]) {
    const shadow = host.shadowRoot;
    if (shadow !== null && range.intersectsNode(host) && shadowHasTypedField(shadow, 1)) {
      return true;
    }
  }
  return false;
}

/**
 * O elemento que de fato tem o foco. Dentro de um Shadow DOM ABERTO o navegador
 * mostra o host em `document.activeElement`, e o campo real só aparece em
 * `shadowRoot.activeElement`. Shadow DOM FECHADO não dá para inspecionar
 * (risco residual aceito, registrado na ADR-005).
 */
function deepActiveElement(element: Element | null): Element | null {
  let current = element;
  for (let depth = 0; current !== null && depth < 20; depth += 1) {
    const inner = current.shadowRoot?.activeElement ?? null;
    if (inner === null) break;
    current = inner;
  }
  return current;
}

/** O elemento ou algum ancestral é excluído da coleta (code, pre, script, host do Lerium...). */
function isInExcludedArea(element: Element): boolean {
  for (let current: Element | null = element; current !== null; current = current.parentElement) {
    if (isExcludedElement(current)) return true;
  }
  return false;
}

/** Mapeia o erro da unidade para um código fechado (o que não tem código próprio vira genérico). */
function unitErrorCode(kind: JobUnitErrorKind): SelectionErrorCode {
  switch (kind) {
    case 'network':
    case 'forbidden':
    case 'model_missing':
    case 'invalid_config':
    case 'busy':
    case 'timeout':
      return kind;
    default:
      return 'translation_failed';
  }
}

export function createSelectionRunner(deps: SelectionRunnerDeps): SelectionRunner {
  let state: SelectionState = IDLE;
  let active: ActiveJob | null = null;
  let disposed = false;
  const listeners = new Set<(state: SelectionState) => void>();

  const emit = (next: SelectionState): void => {
    state = next;
    // Cópia: um ouvinte pode se remover durante a notificação.
    for (const listener of [...listeners]) {
      try {
        listener(state);
      } catch {
        // Ouvinte (a UI) com defeito não derruba o runner nem os outros ouvintes.
        // Sem log: o estado pode carregar o texto traduzido.
      }
    }
  };

  /** Encerra o job: intervalo, ouvintes e Port. Idempotente. */
  const teardown = (job: ActiveJob): void => {
    if (active === job) active = null;
    if (job.timer !== undefined) deps.clearInterval(job.timer);
    job.timer = undefined;
    job.port.onMessage.removeListener(job.onMessage);
    job.port.onDisconnect.removeListener(job.onDisconnect);
    try {
      job.port.disconnect();
    } catch {
      // Port já desconectada: nada a fazer.
    }
  };

  const finish = (job: ActiveJob, next: SelectionState): void => {
    teardown(job);
    emit(next);
  };

  const handleMessage = (job: ActiveJob, raw: unknown): void => {
    if (active !== job) return;
    const message = parseWorkerToContent(raw);
    if (message === null || message.jobId !== job.jobId) return;
    if (message.type === 'job:fatal') {
      finish(job, { status: 'error', error: message.error });
      return;
    }
    if (message.type !== 'job:result' || message.unitId !== SELECTION_UNIT_ID) return;
    if (!message.ok) {
      finish(job, { status: 'error', error: unitErrorCode(message.error) });
      return;
    }
    if (message.text.trim() === '') {
      finish(job, { status: 'error', error: 'translation_failed' });
      return;
    }
    // Mesma defesa do aplicador de página: saída com letras demais ou de menos
    // costuma ser lixo ou resposta do modelo ao texto em vez de tradução, e não
    // deve ser mostrada.
    if (!checkLetterRatio(job.source, message.text)) {
      finish(job, { status: 'error', error: 'implausible_output' });
      return;
    }
    finish(
      job,
      message.targetLanguage === undefined
        ? { status: 'done', text: message.text }
        : { status: 'done', text: message.text, targetLanguage: message.targetLanguage },
    );
  };

  /** Texto aparado da seleção, ou o motivo de recusa. */
  const readSelection = (): { text: string } | { reason: SelectionRefusalReason } => {
    const selection = deps.getSelection();
    // Seleção em iframe ou Shadow DOM não chega aqui (só o frame principal): vazia.
    const raw = selection?.toString() ?? '';
    // `trim()` só nas pontas: as quebras de linha internas são parte do texto.
    const text = raw.trim();
    if (selection === null || text === '') return { reason: 'empty' };

    const nodes: Node[] = [];
    if (selection.anchorNode !== null) nodes.push(selection.anchorNode);
    if (selection.focusNode !== null) nodes.push(selection.focusNode);
    if (selection.rangeCount > 0) nodes.push(selection.getRangeAt(0).commonAncestorContainer);
    const elements = nodes.map(elementOf).filter((e): e is Element => e !== null);
    if (elements.length === 0) return { reason: 'empty' };

    // O elemento ativo também conta: o texto de um <input>/<textarea> não é nó
    // da página, e pode ser senha ou rascunho. Editável vem antes de excluído,
    // porque `isExcludedElement` também é verdadeiro para editáveis.
    const activeElement = deepActiveElement(deps.getActiveElement());
    if (
      elements.some(isEditableElementOrAncestor) ||
      (activeElement !== null && isEditableElementOrAncestor(activeElement)) ||
      // O que há ENTRE as pontas também conta (ver `rangeCrossesEditable`).
      (selection.rangeCount > 0 && rangeCrossesEditable(selection.getRangeAt(0)))
    ) {
      return { reason: 'editable' };
    }
    if (elements.some(isInExcludedArea)) return { reason: 'excluded' };

    // Sem truncar em silêncio (AGENTS regra 7): acima do limite, recusa.
    if (text.length > MAX_SEGMENT_CHARS) return { reason: 'too_long' };
    return { text };
  };

  const stopActive = (): void => {
    if (active !== null) teardown(active);
  };

  const start = (text: string): void => {
    let port: PortLike;
    let jobId: string;
    try {
      // O id sai ANTES de abrir a Port: `crypto.randomUUID` exige contexto
      // seguro e pode lançar; se isso acontecesse depois do `connect`, ficaria
      // uma Port aberta sem job.
      jobId = deps.randomUUID();
      port = deps.connect(SELECTION_JOB_PORT_NAME);
    } catch {
      emit({ status: 'error', error: 'interrupted' });
      return;
    }
    const job: ActiveJob = {
      jobId,
      source: text,
      port,
      timer: undefined,
      onMessage: (message) => handleMessage(job, message),
      onDisconnect: () => {
        // Port que cai sem resultado: o job só termina por aqui se ainda é o atual.
        if (active === job) finish(job, { status: 'error', error: 'interrupted' });
      },
    };
    active = job;
    port.onMessage.addListener(job.onMessage);
    port.onDisconnect.addListener(job.onDisconnect);
    // A unidade fica em voo durante todo o `translating`: o ping mantém vivo o
    // service worker MV3 enquanto o modelo gera (ADR-010).
    job.timer = deps.setInterval(() => {
      if (active !== job) return;
      try {
        job.port.postMessage({ type: 'job:ping', jobId: job.jobId });
      } catch {
        if (active === job) finish(job, { status: 'error', error: 'interrupted' });
      }
    }, PING_INTERVAL_MS);
    emit({ status: 'translating' });
    try {
      port.postMessage({ type: 'job:unit', jobId: job.jobId, unitId: SELECTION_UNIT_ID, text });
    } catch {
      if (active === job) finish(job, { status: 'error', error: 'interrupted' });
    }
  };

  return {
    translateSelection() {
      if (disposed) return;
      // A solicitação nova substitui a anterior, sem emitir `idle` no meio.
      stopActive();
      const read = readSelection();
      if ('reason' in read) {
        emit({ status: 'refused', reason: read.reason });
        return;
      }
      start(read.text);
    },

    cancel() {
      if (disposed) return;
      stopActive();
      // Fechar o balão depois de done/error/refused também volta a idle.
      if (state.status !== 'idle') emit(IDLE);
    },

    getState: () => state,

    subscribe(listener) {
      if (disposed) return () => undefined;
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      stopActive();
      state = IDLE;
      listeners.clear();
    },
  };
}

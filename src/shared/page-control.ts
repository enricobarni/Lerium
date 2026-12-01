import type { JobFatalErrorKind } from './page-messages';

/**
 * Contrato do controle da página pelo popup. Módulo puro, sem `chrome` nem DOM.
 *
 * - popup → service worker (`chrome.runtime.sendMessage`): injeção do content
 *   script na aba (`page:inject`).
 * - popup → content script (`chrome.tabs.sendMessage`): comandos sobre o job
 *   da página (`page:command`), respondidos com o estado atual.
 *
 * Os parsers validam em tempo de execução tudo que atravessa as mensagens:
 * formas inesperadas viram `null`, e campos extras são descartados (o
 * resultado é sempre um objeto novo). O estado nunca carrega texto da página,
 * só contagens e códigos.
 */

export const PAGE_INJECT_MESSAGE_TYPE = 'page:inject';
export const PAGE_COMMAND_MESSAGE_TYPE = 'page:command';

/** Comprimento máximo de um `documentId` do Chrome. */
export const MAX_DOCUMENT_ID_CHARS = 128;

// ---------------------------------------------------------------------------
// popup → service worker

/**
 * Pedido de injeção do content script na aba `tabId`.
 *
 * Contrato com o popup: o popup envia `page:inject` imediatamente antes de
 * todo `start` (ver `PageCommand`), e não só na primeira vez. O registro de
 * documentos injetados do service worker vive em memória e some se o worker
 * reiniciar; sem a reinjeção, a port do job seria recusada. A reinjeção é
 * idempotente (`installOnce` no content script: não instala ouvintes nem
 * runner de novo) e devolve o mesmo `documentId` enquanto o documento for o
 * mesmo.
 */
export interface PageInjectRequest {
  type: typeof PAGE_INJECT_MESSAGE_TYPE;
  tabId: number;
}

/**
 * `permission_required`: falta permissão de host para a aba.
 * `page_unsupported`: página em que a extensão não pode injetar.
 * `settings_unavailable`: configurações ilegíveis ou inválidas.
 * `injection_failed`: `chrome.scripting` falhou.
 * `invalid_request`: mensagem recusada pelo service worker.
 */
export type PageInjectErrorKind =
  | 'permission_required'
  | 'page_unsupported'
  | 'settings_unavailable'
  | 'injection_failed'
  | 'invalid_request';

export type PageInjectResponse =
  { ok: true; documentId: string } | { ok: false; error: PageInjectErrorKind };

// ---------------------------------------------------------------------------
// popup → content script

export type PageCommandName =
  | 'get-state'
  | 'start'
  | 'resume'
  | 'cancel'
  | 'show-original'
  | 'show-translation'
  | 'translate-selection';

/**
 * Comando do popup ao content script. `start` deve ser precedido de
 * `page:inject` (ver `PageInjectRequest`), para que o service worker conheça
 * o documento mesmo após reiniciar. `start` com o job em andamento
 * (`translating`) não reinicia: só devolve o estado atual.
 *
 * `resume` (ADR-020) continua de onde parou: só age em `cancelled` e `error`;
 * nos outros estados só devolve o estado atual. Também deve ser precedido de
 * `page:inject`, pois abre uma porta nova com o service worker, como `start`.
 * É um comando novo: um content script antigo (página não recarregada depois de
 * atualizar a extensão) o recusa como comando desconhecido (`invalid_request`).
 *
 * `translate-selection` (ADR-005) traduz a seleção atual do usuário, num job
 * independente do da página (Port própria). Não leva texto: o content script
 * lê a seleção ele mesmo. A resposta traz o estado atual da página, inalterado,
 * mais o `selection` (`SelectionAck`). Content antigo o trata como desconhecido.
 */
export interface PageCommand {
  type: typeof PAGE_COMMAND_MESSAGE_TYPE;
  command: PageCommandName;
}

export type PageStatus = 'idle' | 'translating' | 'translated' | 'cancelled' | 'error';

export type PageView = 'original' | 'translation';

/** Erro do job: falha fatal do service worker ou porta perdida. */
export type PageStateError = JobFatalErrorKind | 'interrupted';

export interface PageStateView {
  status: PageStatus;
  view: PageView;
  total: number;
  done: number;
  failed: number;
  skipped: number;
  /**
   * Unidades fora da tela interrompidas para dar a vez a um trecho visível
   * (inteiro >= 0). Opcional no contrato: ausente vale como desconhecido.
   */
  preempted?: number;
  error?: PageStateError;
  /**
   * Ms do início do job ao primeiro segmento visível aplicado (número finito
   * >= 0); ausente se ainda não aconteceu.
   */
  firstVisibleMs?: number;
  /** Ms do início ao fim do job (número finito >= 0); ausente se não terminou. */
  durationMs?: number;
  /**
   * Latência dos trechos que entraram na tela durante o job: da entrada na
   * tela até a aplicação. Ausente se nenhum foi medido.
   */
  visibleLatency?: VisibleLatencyView;
}

/** `count` inteiro >= 1; `medianMs` e `maxMs` números finitos >= 0. */
export interface VisibleLatencyView {
  count: number;
  medianMs: number;
  maxMs: number;
}

/** Por que a seleção não foi enviada (conjunto fechado; espelha o runner da seleção). */
export type SelectionAckRefusalReason = 'empty' | 'editable' | 'excluded' | 'too_long';

/**
 * Confirmação síncrona do comando `translate-selection` (ADR-005). Só diz se a
 * tradução da seleção COMEÇOU ou por que foi recusada; o resultado em si
 * aparece no balão da página. Nunca carrega texto: o texto selecionado só
 * trafega do content para o service worker pela Port própria da seleção.
 */
export type SelectionAck =
  { status: 'started' } | { status: 'refused'; reason: SelectionAckRefusalReason };

/**
 * `selection` só vem na resposta de `translate-selection`; nas dos outros
 * comandos o campo é ausente. É opcional e aditivo: um popup antigo o ignora.
 */
export type PageCommandResponse =
  | { ok: true; state: PageStateView; selection?: SelectionAck }
  | { ok: false; error: 'invalid_request' };

// ---------------------------------------------------------------------------
// Validação

// Record obriga, em tempo de compilação, listar todo valor da união.
const INJECT_ERROR_KINDS: Readonly<Record<PageInjectErrorKind, true>> = Object.freeze({
  permission_required: true,
  page_unsupported: true,
  settings_unavailable: true,
  injection_failed: true,
  invalid_request: true,
});

const COMMANDS: Readonly<Record<PageCommandName, true>> = Object.freeze({
  'get-state': true,
  start: true,
  resume: true,
  cancel: true,
  'show-original': true,
  'show-translation': true,
  'translate-selection': true,
});

const REFUSAL_REASONS: Readonly<Record<SelectionAckRefusalReason, true>> = Object.freeze({
  empty: true,
  editable: true,
  excluded: true,
  too_long: true,
});

const STATUSES: Readonly<Record<PageStatus, true>> = Object.freeze({
  idle: true,
  translating: true,
  translated: true,
  cancelled: true,
  error: true,
});

const VIEWS: Readonly<Record<PageView, true>> = Object.freeze({
  original: true,
  translation: true,
});

const STATE_ERRORS: Readonly<Record<PageStateError, true>> = Object.freeze({
  invalid_config: true,
  model_missing: true,
  forbidden: true,
  network: true,
  settings_unavailable: true,
  interrupted: true,
});

/** ASCII imprimível sem espaço (0x21–0x7E). */
const DOCUMENT_ID_PATTERN = /^[\x21-\x7e]+$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isOneOf = <T extends string>(
  allowlist: Readonly<Record<T, true>>,
  value: unknown,
): value is T => typeof value === 'string' && Object.hasOwn(allowlist, value);

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/** Tempo em ms: número finito >= 0 (não precisa ser inteiro). */
const isDuration = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

export const isDocumentId = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length <= MAX_DOCUMENT_ID_CHARS &&
  DOCUMENT_ID_PATTERN.test(value);

export function parsePageInjectRequest(input: unknown): PageInjectRequest | null {
  if (!isRecord(input) || input.type !== PAGE_INJECT_MESSAGE_TYPE) return null;
  const { tabId } = input;
  if (!isCount(tabId)) return null;
  return { type: PAGE_INJECT_MESSAGE_TYPE, tabId };
}

export function parsePageInjectResponse(input: unknown): PageInjectResponse | null {
  if (!isRecord(input)) return null;
  if (input.ok === true) {
    const { documentId } = input;
    if (!isDocumentId(documentId)) return null;
    return { ok: true, documentId };
  }
  if (input.ok === false) {
    const { error } = input;
    if (!isOneOf(INJECT_ERROR_KINDS, error)) return null;
    return { ok: false, error };
  }
  return null;
}

export function parsePageCommand(input: unknown): PageCommand | null {
  if (!isRecord(input) || input.type !== PAGE_COMMAND_MESSAGE_TYPE) return null;
  const { command } = input;
  if (!isOneOf(COMMANDS, command)) return null;
  return { type: PAGE_COMMAND_MESSAGE_TYPE, command };
}

/**
 * Valida o resumo de latência (só os três números, em objeto novo) ou `null`.
 * `count` 0 não é aceito: sem medida o campo fica ausente.
 */
export function parseVisibleLatency(input: unknown): VisibleLatencyView | null {
  if (!isRecord(input)) return null;
  const { count, medianMs, maxMs } = input;
  if (!isCount(count) || count === 0 || !isDuration(medianMs) || !isDuration(maxMs)) return null;
  return { count, medianMs, maxMs };
}

function parseStateView(input: unknown): PageStateView | null {
  if (!isRecord(input)) return null;
  const {
    status,
    view,
    total,
    done,
    failed,
    skipped,
    preempted,
    error,
    firstVisibleMs,
    durationMs,
    visibleLatency,
  } = input;
  if (!isOneOf(STATUSES, status) || !isOneOf(VIEWS, view)) return null;
  if (!isCount(total) || !isCount(done) || !isCount(failed) || !isCount(skipped)) return null;
  const state: PageStateView = { status, view, total, done, failed, skipped };
  if (preempted !== undefined) {
    if (!isCount(preempted)) return null;
    state.preempted = preempted;
  }
  if (error !== undefined) {
    if (!isOneOf(STATE_ERRORS, error)) return null;
    state.error = error;
  }
  if (firstVisibleMs !== undefined) {
    if (!isDuration(firstVisibleMs)) return null;
    state.firstVisibleMs = firstVisibleMs;
  }
  if (durationMs !== undefined) {
    if (!isDuration(durationMs)) return null;
    state.durationMs = durationMs;
  }
  if (visibleLatency !== undefined) {
    const latency = parseVisibleLatency(visibleLatency);
    if (latency === null) return null;
    state.visibleLatency = latency;
  }
  return state;
}

/** Valida o ack (objeto novo, sem campos extras) ou `null`. */
export function parseSelectionAck(input: unknown): SelectionAck | null {
  if (!isRecord(input)) return null;
  if (input.status === 'started') return { status: 'started' };
  if (input.status === 'refused') {
    const { reason } = input;
    if (!isOneOf(REFUSAL_REASONS, reason)) return null;
    return { status: 'refused', reason };
  }
  return null;
}

export function parsePageCommandResponse(input: unknown): PageCommandResponse | null {
  if (!isRecord(input)) return null;
  if (input.ok === true) {
    const state = parseStateView(input.state);
    if (state === null) return null;
    if (input.selection === undefined) return { ok: true, state };
    const selection = parseSelectionAck(input.selection);
    // Ack presente mas fora da lista fechada: a resposta inteira é rejeitada.
    if (selection === null) return null;
    return { ok: true, state, selection };
  }
  if (input.ok === false) {
    if (input.error !== 'invalid_request') return null;
    return { ok: false, error: 'invalid_request' };
  }
  return null;
}

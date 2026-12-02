import {
  parsePageCommandResponse,
  parsePageInjectResponse,
  type PageCommandName,
  type PageCommandResponse,
  type SelectionAckRefusalReason,
} from '../shared/page-control';
import { describePage, type PageViewInput, type PageViewModel } from './page-view';

/**
 * Controlador do popup: consulta e comanda o job da aba ativa. Módulo sem
 * `chrome` nem DOM; tudo entra por `PopupDeps` e só `index.ts` liga a API.
 * Respostas são sempre validadas pelos parsers do contrato; nada do que volta
 * vai para log.
 */

export const POLL_INTERVAL_MS = 1000;

/**
 * Prazo para o service worker ou o content script responderem. Sem ele, uma
 * mensagem que nunca volta deixaria o popup preso em "Preparando a página…".
 */
export const RESPONSE_TIMEOUT_MS = 10_000;

/** Resultado de uma espera que estourou o prazo. */
const TIMED_OUT: unique symbol = Symbol('timed-out');

/** O envio foi rejeitado: não há content script na aba. */
const NO_RECEIVER: unique symbol = Symbol('no-receiver');

/** A injeção deu certo, mas o content script não respondeu: a preparação falhou. */
const PREPARE_FAILED = { kind: 'inject_error', error: 'injection_failed' } as const;

export interface ActiveTab {
  id: number;
  url?: string;
}

export interface PopupDeps {
  /** Aba ativa da janela atual; `null` se não houver. */
  getActiveTab(): Promise<ActiveTab | null>;
  /** `page:inject` ao service worker; devolve a resposta crua. */
  sendInject(tabId: number): Promise<unknown>;
  /** `page:command` ao frame principal; rejeita quando não há content script. */
  sendCommand(tabId: number, command: PageCommandName): Promise<unknown>;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(id: unknown): void;
  /** Prazo das respostas (`RESPONSE_TIMEOUT_MS`); injetado para os testes. */
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  render(view: PageViewModel): void;
  /**
   * O content script aceitou a seleção (`started`): o resultado aparece no
   * balão da página, então o popup se fecha. `window.close()` fica em
   * `index.ts` para este módulo continuar sem DOM nem `chrome`.
   */
  onSelectionStarted(): void;
}

export interface PopupController {
  open(): Promise<void>;
  translate(): Promise<void>;
  /** "Continuar"/"Tentar de novo": retoma sem refazer o que já foi aplicado. */
  resume(): Promise<void>;
  cancel(): Promise<void>;
  showOriginal(): Promise<void>;
  showTranslation(): Promise<void>;
  /** "Traduzir seleção": injeta e envia `translate-selection`; fecha o popup se `started`. */
  translateSelection(): Promise<void>;
  /** Popup fechando: para o polling e ignora respostas pendentes. */
  dispose(): void;
}

/**
 * Só `http:`/`https:` podem ser traduzidas. URL ausente não decide nada: o
 * service worker revalida na injeção e responde `page_unsupported`.
 */
function isUnsupportedUrl(url: string | undefined): boolean {
  if (url === undefined) return false;
  try {
    const { protocol } = new URL(url);
    return protocol !== 'http:' && protocol !== 'https:';
  } catch {
    return true;
  }
}

export function createPopupController(deps: PopupDeps): PopupController {
  let tabId: number | null = null;
  let disposed = false;
  /** Ação do usuário em andamento: novas ações e o polling esperam. */
  let acting = false;
  let polling: unknown = null;
  let pollInFlight = false;
  /** Cada ação invalida consultas anteriores ainda pendentes. */
  let generation = 0;
  /** Motivo da última recusa de "Traduzir seleção", enquanto o aviso vale. */
  let refusal: SelectionAckRefusalReason | null = null;
  /** Prazos em andamento; o `dispose` limpa os que sobrarem. */
  const deadlines = new Set<unknown>();

  function stopPolling(): void {
    if (polling === null) return;
    deps.clearInterval(polling);
    polling = null;
  }

  /**
   * Espera `request` por até `RESPONSE_TIMEOUT_MS`. Estourado o prazo, resolve
   * com `TIMED_OUT`; a resposta tardia é ignorada. O timer é limpo em todo
   * caminho (resposta, rejeição, exceção síncrona ou prazo).
   */
  function withDeadline<T>(request: () => Promise<T>): Promise<T | typeof TIMED_OUT> {
    return new Promise((resolve, reject) => {
      const timer = deps.setTimeout(() => {
        deadlines.delete(timer);
        resolve(TIMED_OUT);
      }, RESPONSE_TIMEOUT_MS);
      deadlines.add(timer);
      const release = (): void => {
        if (deadlines.delete(timer)) deps.clearTimeout(timer);
      };
      let pending: Promise<T>;
      try {
        pending = request();
      } catch (error) {
        release();
        reject(error);
        return;
      }
      pending.then(
        (value) => {
          release();
          resolve(value);
        },
        (error: unknown) => {
          release();
          reject(error);
        },
      );
    });
  }

  function show(input: PageViewInput): void {
    if (disposed) return;
    // O aviso de recusa acompanha o estado enquanto vale: o polling não o
    // apaga (a mensagem seguiria trocando e o leitor de tela releria o aviso).
    const shown: PageViewInput =
      input.kind === 'state' && refusal !== null ? { ...input, selectionRefusal: refusal } : input;
    deps.render(describePage(shown));
    const translating = input.kind === 'state' && input.state.status === 'translating';
    if (!translating) stopPolling();
    else if (polling === null) polling = deps.setInterval(poll, POLL_INTERVAL_MS);
  }

  /**
   * Envia o comando e valida a resposta com o parser do contrato. Devolve a
   * resposta OK, `NO_RECEIVER` (rejeição: não há content script) ou `null`
   * (há quem responda, mas a resposta não serve ou não veio no prazo).
   */
  async function exchange(
    id: number,
    command: PageCommandName,
  ): Promise<Extract<PageCommandResponse, { ok: true }> | typeof NO_RECEIVER | null> {
    let raw: unknown;
    try {
      raw = await withDeadline(() => deps.sendCommand(id, command));
    } catch {
      // Sem content script: página nova, recarregada ou nunca injetada.
      return NO_RECEIVER;
    }
    if (raw === TIMED_OUT) return null;
    const response = parsePageCommandResponse(raw);
    return response !== null && response.ok ? response : null;
  }

  /** Envia o comando e converte a resposta (ou a falta dela) em entrada da view. */
  async function runCommand(id: number, command: PageCommandName): Promise<PageViewInput> {
    const response = await exchange(id, command);
    if (response === NO_RECEIVER) return { kind: 'not_injected' };
    // Há quem responda, mas a resposta não serve (ou não veio): falha de
    // comando, não de preparo da página.
    if (response === null) return { kind: 'command_error' };
    return { kind: 'state', state: response.state };
  }

  function poll(): void {
    if (disposed || acting || pollInFlight || tabId === null) return;
    const id = tabId;
    const ticket = generation;
    pollInFlight = true;
    void runCommand(id, 'get-state').then((input) => {
      pollInFlight = false;
      if (ticket !== generation) return;
      // A tradução da página acabou (ou falhou): o aviso da seleção já não
      // deve tapar o status novo da página.
      if (!(input.kind === 'state' && input.state.status === 'translating')) refusal = null;
      show(input);
    });
  }

  /** Executa uma ação exclusiva; resultados de consultas anteriores são descartados. */
  async function act(work: (id: number) => Promise<PageViewInput>): Promise<void> {
    if (disposed || acting || tabId === null) return;
    const id = tabId;
    acting = true;
    generation += 1;
    // Qualquer ação nova apaga o aviso de recusa anterior.
    refusal = null;
    try {
      show(await work(id));
    } finally {
      acting = false;
    }
  }

  async function inject(id: number): Promise<PageViewInput | null> {
    let raw: unknown;
    try {
      raw = await withDeadline(() => deps.sendInject(id));
    } catch {
      return { kind: 'inject_error', error: 'injection_failed' };
    }
    if (raw === TIMED_OUT) return { kind: 'inject_error', error: 'injection_failed' };
    const response = parsePageInjectResponse(raw);
    if (response === null) return { kind: 'inject_error', error: 'invalid_request' };
    if (!response.ok) return { kind: 'inject_error', error: response.error };
    return null;
  }

  /**
   * Comandos que (re)iniciam trabalho (`start`, `resume`) seguem o contrato de
   * page-control.ts: `page:inject` imediatamente antes, pois o registro do
   * service worker pode ter sumido. `act` já barra o duplo clique (um inject,
   * um comando) e só estes dois comandos passam por aqui, nunca `cancel`.
   */
  function injectThenCommand(command: 'start' | 'resume'): Promise<void> {
    return act((id) =>
      injectFirst(id, async () => {
        const input = await runCommand(id, command);
        // Injeção acabou de dar certo: sem resposta aqui, a preparação falhou.
        return input.kind === 'not_injected' ? PREPARE_FAILED : input;
      }),
    );
  }

  /**
   * Mostra "preparando", injeta e só então roda `send`.
   *
   * De propósito NÃO confere `disposed` entre a injeção e o envio: o CLIQUE do
   * usuário já foi o comando. Se o popup perder o foco e fechar durante a
   * injeção, o pedido que ele fez ainda sai (como sempre foi com `start` e
   * `resume`). "Fechar o popup não comanda nada" (ADR-020) quer dizer que o
   * fechamento em si não cancela nem inicia nada, e não que desfaz um pedido
   * já feito. Depois do fechamento `show` não desenha mais (ele confere
   * `disposed`), então o que sobra é só o comando chegar à página.
   */
  async function injectFirst(
    id: number,
    send: () => Promise<PageViewInput>,
  ): Promise<PageViewInput> {
    show({ kind: 'busy' });
    const failure = await inject(id);
    if (failure !== null) return failure;
    return send();
  }

  /**
   * "Traduzir seleção". Mesmo contrato dos comandos que iniciam trabalho:
   * `page:inject` antes (o content pode nem existir ainda), depois só
   * `translate-selection`. O comando não mexe no job da página (a seleção tem
   * Port própria), por isso o estado devolvido é só exibido.
   */
  async function translateSelection(): Promise<void> {
    let started = false;
    await act((id) =>
      injectFirst(id, async () => {
        const response = await exchange(id, 'translate-selection');
        // Mesmo tratamento do resume: sem receptor logo após injetar = preparo falhou.
        if (response === NO_RECEIVER) return PREPARE_FAILED;
        // Resposta OK sem `selection` é content script sem a feature: não é
        // sucesso, e fechar o popup esconderia que nada foi traduzido.
        if (response === null || response.selection === undefined) {
          return { kind: 'command_error' };
        }
        if (response.selection.status === 'refused') refusal = response.selection.reason;
        else started = true;
        return { kind: 'state', state: response.state };
      }),
    );
    // `started` só é verdadeiro se o comando foi enviado; o popup fecha depois
    // de exibir o estado, e não se ele já estiver sendo fechado.
    if (started && !disposed) deps.onSelectionStarted();
  }

  return {
    async open() {
      let tab: ActiveTab | null;
      try {
        tab = await deps.getActiveTab();
      } catch {
        tab = null;
      }
      if (tab === null || isUnsupportedUrl(tab.url)) {
        show({ kind: 'unsupported' });
        return;
      }
      tabId = tab.id;
      await act((id) => runCommand(id, 'get-state'));
    },

    translate: () => injectThenCommand('start'),
    // "Continuar" e "Tentar de novo": mesmo caminho do start, com outro comando.
    resume: () => injectThenCommand('resume'),

    cancel: () => act((id) => runCommand(id, 'cancel')),
    showOriginal: () => act((id) => runCommand(id, 'show-original')),
    showTranslation: () => act((id) => runCommand(id, 'show-translation')),
    translateSelection,

    dispose() {
      disposed = true;
      stopPolling();
      for (const timer of deadlines) deps.clearTimeout(timer);
      deadlines.clear();
    },
  };
}

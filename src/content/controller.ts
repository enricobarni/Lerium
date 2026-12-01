/**
 * Controlador do content script: recebe os comandos do popup
 * (`chrome.tabs.sendMessage`) e os traduz em chamadas ao `JobRunner`.
 * Sem `chrome`: a entrada (`index.ts`) faz só a ligação.
 *
 * Regras:
 * - Só aceita remetente da própria extensão: `sender.id === runtimeId` e
 *   `sender.url` dentro de `extensionOrigin` (`chrome-extension://<id>/`).
 *   Isso exclui content scripts (cuja `url` é a da página) e outras
 *   extensões. Remetente não confiável não recebe resposta (`undefined`).
 * - Mensagem de remetente confiável passa por `parsePageCommand`; inválida →
 *   `{ ok: false, error: 'invalid_request' }`.
 * - `start` com o job em andamento (`translating`) não reinicia; só responde
 *   o estado atual.
 * - Todo comando responde de forma síncrona com o estado atual, mapeado
 *   campo a campo para `PageStateView` (só contagens e códigos, sem texto).
 * - `onPageHide(persisted)`: página indo para o bfcache (`persisted`) só
 *   cancela o job (a porta não sobrevive ao cache e o usuário pode reiniciar
 *   na volta); descarregamento definitivo descarta o runner (`dispose`).
 * - Eventos DOM são compartilhados com a página: `handlePageHide` só repassa
 *   `pagehide` confiável (`isTrusted`), gerado pelo navegador. Um evento
 *   sintético (`dispatchEvent`) da página é ignorado e não desativa o Lerium.
 * - `translate-selection` (ADR-005): só com a feature de seleção configurada;
 *   passa pela mesma checagem de remetente e não mexe no job da página.
 * - `createOverlayStateListener`: liga o estado do job ao indicador de
 *   progresso; uma falha no indicador nunca interrompe o job.
 */

import {
  parsePageCommand,
  parseVisibleLatency,
  type PageCommandResponse,
  type PageStateView,
  type SelectionAck,
} from '../shared/page-control';
import type { JobRunner, JobState } from './job-runner';
import type { ProgressOverlay } from './progress-overlay';

export interface ContentControllerDeps {
  runner: JobRunner;
  /** `chrome.runtime.id`. */
  runtimeId: string;
  /** `chrome.runtime.getURL('')`, isto é, `chrome-extension://<id>/`. */
  extensionOrigin: string;
  /**
   * Tradução da seleção (ADR-005), opcional. Sem ela, `translate-selection` é
   * tratado como comando desconhecido. Tem Port própria: não toca no job da
   * página nem no `PageStateView`.
   */
  selection?: { translateSelection(): SelectionAck };
}

export interface MessageSenderLike {
  readonly id?: string;
  readonly url?: string;
}

export interface ContentController {
  handleMessage(message: unknown, sender: MessageSenderLike): PageCommandResponse | undefined;
  onPageHide(persisted: boolean): void;
}

/** Cópia explícita: nenhum campo além do contrato atravessa a mensagem. */
export function toPageStateView(state: JobState): PageStateView {
  const view: PageStateView = {
    status: state.status,
    view: state.view,
    total: state.total,
    done: state.done,
    failed: state.failed,
    skipped: state.skipped,
    preempted: state.preempted,
  };
  if (state.error !== undefined) view.error = state.error;
  if (state.firstVisibleMs !== undefined) view.firstVisibleMs = state.firstVisibleMs;
  if (state.durationMs !== undefined) view.durationMs = state.durationMs;
  if (state.visibleLatency !== undefined) {
    // Mesma validação do parser do popup: resumo inválido não atravessa.
    const latency = parseVisibleLatency(state.visibleLatency);
    if (latency !== null) view.visibleLatency = latency;
  }
  return view;
}

/**
 * Ouvinte `onState` do executor que repassa o estado ao indicador. O
 * indicador é acessório: uma exceção nele é engolida e o job segue.
 */
export function createOverlayStateListener(
  overlay: Pick<ProgressOverlay, 'update'>,
): (state: JobState) => void {
  return (state) => {
    try {
      overlay.update(toPageStateView(state));
    } catch {
      // O indicador é acessório: uma falha nele nunca interrompe o job.
    }
  };
}

export function createContentController(deps: ContentControllerDeps): ContentController {
  const { runner, runtimeId, extensionOrigin, selection } = deps;
  const originValid = runtimeId !== '' && extensionOrigin === `chrome-extension://${runtimeId}/`;

  const isTrusted = (sender: MessageSenderLike): boolean =>
    originValid &&
    sender.id === runtimeId &&
    typeof sender.url === 'string' &&
    sender.url.startsWith(extensionOrigin);

  return {
    handleMessage(message, sender) {
      if (!isTrusted(sender)) return undefined;
      const command = parsePageCommand(message);
      if (command === null) return { ok: false, error: 'invalid_request' };
      if (command.command === 'translate-selection') {
        // Já passou pela checagem de remetente acima. Sem a feature, é tão
        // inválido quanto um comando desconhecido. O estado devolvido é o da
        // página, intocado; só o ack da seleção vai no campo novo.
        if (selection === undefined) return { ok: false, error: 'invalid_request' };
        const ack = selection.translateSelection();
        return { ok: true, state: toPageStateView(runner.getState()), selection: ack };
      }
      switch (command.command) {
        case 'start':
          // Um job em andamento não é reiniciado: o popup reenvia `start`
          // (precedido de `page:inject`) e não deve perder o progresso.
          if (runner.getState().status !== 'translating') runner.start();
          break;
        case 'resume': {
          // Só `cancelled` e `error` retomam (ADR-020). Nos demais estados é
          // no-op que devolve o estado: o clique pode chegar atrasado (job já
          // retomado pelo outro popup, ou já concluído) e não deve reiniciar nada.
          const { status } = runner.getState();
          if (status === 'cancelled' || status === 'error') runner.resume();
          break;
        }
        case 'cancel':
          runner.cancel();
          break;
        case 'show-original':
          runner.showOriginal();
          break;
        case 'show-translation':
          runner.showTranslation();
          break;
        case 'get-state':
          break;
      }
      return { ok: true, state: toPageStateView(runner.getState()) };
    },

    onPageHide(persisted) {
      if (persisted) runner.cancel();
      else runner.dispose();
    },
  };
}

/** Subconjunto de `PageTransitionEvent` usado por `handlePageHide`. */
export interface PageHideEventLike {
  readonly isTrusted: boolean;
  readonly persisted: boolean;
}

/**
 * Ouvinte de `pagehide`: ignora eventos sintéticos da página
 * (`isTrusted === false`) e repassa os do navegador a `onPageHide`.
 */
export function handlePageHide(
  event: PageHideEventLike,
  controller: Pick<ContentController, 'onPageHide'>,
): void {
  if (!event.isTrusted) return;
  controller.onPageHide(event.persisted);
}

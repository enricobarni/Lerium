import type { LanguageCode } from '../core/types';
import {
  SELECTION_BUSY_MESSAGE,
  SELECTION_EDITABLE_MESSAGE,
  SELECTION_EMPTY_MESSAGE,
  SELECTION_EXCLUDED_MESSAGE,
  SELECTION_FAILED_MESSAGE,
  SELECTION_IMPLAUSIBLE_MESSAGE,
  SELECTION_TIMEOUT_MESSAGE,
  SELECTION_TITLE_DONE,
  SELECTION_TITLE_ERROR,
  SELECTION_TITLE_REFUSED,
  SELECTION_TOO_LONG_MESSAGE,
  SELECTION_TRANSLATING_MESSAGE,
  SELECTION_WAIT_MESSAGE,
  STATE_ERROR_MESSAGES,
} from '../shared/page-status-text';
import type { JobFatalErrorKind } from '../shared/page-messages';

/**
 * Modelo de visão do balão da seleção: função pura, sem DOM nem `chrome`.
 * Separar "o que mostrar" de "como desenhar" deixa o texto testável sem jsdom
 * e impede que um estado novo chegue à tela sem passar por aqui.
 *
 * Segurança: todo texto é FIXO (nunca texto da página nem mensagem do worker).
 * A única exceção é `result.text`, a tradução, que o balão só escreve com
 * `textContent`.
 */

/**
 * Espelho dos tipos do runner (`SelectionState` & cia.), declarado aqui de
 * propósito: importar `selection-runner` traria os tipos de DOM para o
 * typecheck dos testes unitários (que rodam sem a lib DOM). A compatibilidade
 * é checada pelo compilador onde o balão passa o `SelectionState` do runner
 * para `describeSelection`: se o runner ganhar um código novo, a build quebra
 * ali em vez de o balão aparecer sem texto.
 */
export type SelectionViewErrorCode =
  | JobFatalErrorKind
  | 'busy'
  | 'timeout'
  | 'translation_failed'
  | 'interrupted'
  | 'implausible_output';
export type SelectionViewRefusalReason = 'empty' | 'editable' | 'excluded' | 'too_long';
export type SelectionViewState =
  | { readonly status: 'idle' }
  | { readonly status: 'translating' }
  | { readonly status: 'done'; readonly text: string; readonly targetLanguage?: LanguageCode }
  | { readonly status: 'error'; readonly error: SelectionViewErrorCode }
  | { readonly status: 'refused'; readonly reason: SelectionViewRefusalReason };

export type SelectionTone = 'info' | 'success' | 'error' | 'warning';

export interface SelectionViewModel {
  readonly tone: SelectionTone;
  readonly title: string;
  /** Texto fixo, ou a própria tradução quando há `result`. */
  readonly body: string;
  readonly result?: { readonly text: string; readonly lang?: LanguageCode };
  /** Anúncio do ESTADO para leitor de tela; nunca repete a tradução. */
  readonly announce: string;
  /** Ainda trabalhando (para `aria-busy`). */
  readonly busy: boolean;
}

/**
 * `Record` completo de propósito: se alguém acrescentar um código ao runner, o
 * compilador acusa a falta de texto aqui em vez de o balão aparecer vazio.
 */
export const SELECTION_ERROR_MESSAGES: Readonly<Record<SelectionViewErrorCode, string>> =
  Object.freeze({
    network: STATE_ERROR_MESSAGES.network,
    forbidden: STATE_ERROR_MESSAGES.forbidden,
    model_missing: STATE_ERROR_MESSAGES.model_missing,
    invalid_config: STATE_ERROR_MESSAGES.invalid_config,
    settings_unavailable: STATE_ERROR_MESSAGES.settings_unavailable,
    interrupted: STATE_ERROR_MESSAGES.interrupted,
    timeout: SELECTION_TIMEOUT_MESSAGE,
    busy: SELECTION_BUSY_MESSAGE,
    translation_failed: SELECTION_FAILED_MESSAGE,
    implausible_output: SELECTION_IMPLAUSIBLE_MESSAGE,
  });

export const SELECTION_REFUSAL_MESSAGES: Readonly<Record<SelectionViewRefusalReason, string>> =
  Object.freeze({
    empty: SELECTION_EMPTY_MESSAGE,
    editable: SELECTION_EDITABLE_MESSAGE,
    excluded: SELECTION_EXCLUDED_MESSAGE,
    too_long: SELECTION_TOO_LONG_MESSAGE,
  });

/** `null` = balão oculto (`idle`). */
export function describeSelection(state: SelectionViewState): SelectionViewModel | null {
  switch (state.status) {
    case 'idle':
      return null;
    case 'translating':
      return {
        tone: 'info',
        title: SELECTION_TRANSLATING_MESSAGE,
        body: SELECTION_WAIT_MESSAGE,
        announce: SELECTION_TRANSLATING_MESSAGE,
        busy: true,
      };
    case 'done':
      return {
        tone: 'success',
        title: SELECTION_TITLE_DONE,
        body: state.text,
        result:
          state.targetLanguage === undefined
            ? { text: state.text }
            : { text: state.text, lang: state.targetLanguage },
        announce: 'Tradução pronta.',
        busy: false,
      };
    case 'error': {
      const body = SELECTION_ERROR_MESSAGES[state.error];
      return {
        tone: 'error',
        title: SELECTION_TITLE_ERROR,
        body,
        announce: `${SELECTION_TITLE_ERROR}. ${body}`,
        busy: false,
      };
    }
    case 'refused': {
      const body = SELECTION_REFUSAL_MESSAGES[state.reason];
      return {
        tone: 'warning',
        title: SELECTION_TITLE_REFUSED,
        body,
        announce: `${SELECTION_TITLE_REFUSED}. ${body}`,
        busy: false,
      };
    }
  }
}

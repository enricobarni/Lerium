import type {
  PageInjectErrorKind,
  PageStateError,
  PageStateView,
  SelectionAckRefusalReason,
} from '../shared/page-control';
import {
  BUSY_MESSAGE,
  CANCELLED_MESSAGE,
  COMMAND_FAILED_MESSAGE,
  INVALID_CONFIG_MESSAGE,
  NO_TEXT_MESSAGE,
  NOTHING_TRANSLATED_MESSAGE,
  partialMessage,
  PREPARE_FAILED_MESSAGE,
  READY_MESSAGE,
  RESUME_LABEL,
  RETRY_LABEL,
  SELECTION_BUTTON_LABEL,
  SELECTION_EDITABLE_MESSAGE,
  SELECTION_EMPTY_MESSAGE,
  SELECTION_EXCLUDED_MESSAGE,
  SELECTION_TOO_LONG_MESSAGE,
  SHOWING_ORIGINAL_MESSAGE,
  STATE_ERROR_MESSAGES,
  TRANSLATED_MESSAGE,
  TRANSLATING_ANNOUNCE,
  translatingMessage,
  UNSUPPORTED_MESSAGE,
} from '../shared/page-status-text';

/**
 * Traduz o estado da página em mensagens e botões do popup. Módulo puro, sem
 * `chrome` nem DOM. As mensagens são fixas: do estado só entram contagens,
 * nunca texto da página.
 */

export type PageViewInput =
  | { kind: 'unsupported' }
  | { kind: 'not_injected' }
  | { kind: 'inject_error'; error: PageInjectErrorKind }
  /** O content script existe, mas respondeu mal ou não respondeu a tempo. */
  | { kind: 'command_error' }
  | {
      kind: 'state';
      state: PageStateView;
      /**
       * O content script recusou "Traduzir seleção". O estado da página segue
       * valendo (botões, progresso); só a mensagem vira o aviso do motivo.
       */
      selectionRefusal?: SelectionAckRefusalReason;
    }
  | { kind: 'busy' };

// Os textos vivem em `shared` (também usados pelo indicador na página); o
// popup os reexporta para quem já os importava daqui.
export {
  BUSY_MESSAGE,
  CANCELLED_MESSAGE,
  COMMAND_FAILED_MESSAGE,
  INVALID_CONFIG_MESSAGE,
  NO_TEXT_MESSAGE,
  NOTHING_TRANSLATED_MESSAGE,
  partialMessage,
  PREPARE_FAILED_MESSAGE,
  READY_MESSAGE,
  RESUME_LABEL,
  RETRY_LABEL,
  SELECTION_BUTTON_LABEL,
  SHOWING_ORIGINAL_MESSAGE,
  TRANSLATED_MESSAGE,
  TRANSLATING_ANNOUNCE,
  translatingMessage,
  UNSUPPORTED_MESSAGE,
};

/** Texto fixo de cada motivo de recusa (o content script só manda o código). */
const SELECTION_REFUSAL_MESSAGES: Readonly<Record<SelectionAckRefusalReason, string>> =
  Object.freeze({
    empty: SELECTION_EMPTY_MESSAGE,
    editable: SELECTION_EDITABLE_MESSAGE,
    excluded: SELECTION_EXCLUDED_MESSAGE,
    too_long: SELECTION_TOO_LONG_MESSAGE,
  });

export type PageTone = 'info' | 'success' | 'warning' | 'error';

export interface PageButtons {
  translate: boolean;
  cancel: boolean;
  showOriginal: boolean;
  showTranslation: boolean;
  /** "Continuar" (cancelado) ou "Tentar de novo" (erro): retoma sem refazer o que já foi aplicado. */
  resume: boolean;
  /**
   * "Traduzir seleção" (rótulo fixo `SELECTION_BUTTON_LABEL`). Regra: visível
   * sempre que o popup oferece ações da página, inclusive com a tradução da
   * página em andamento (a seleção tem Port própria no content script, então
   * não atrapalha o job). Oculto só em "preparando" (há uma ação em curso) e em
   * página não suportada. Nunca é o botão principal.
   */
  translateSelection: boolean;
  openOptions: boolean;
}

export type PageButton = keyof PageButtons;

export interface PageViewModel {
  message: string;
  tone: PageTone;
  progress?: { value: number; max: number };
  buttons: PageButtons;
  /**
   * Rótulo do botão de retomar. Sempre um texto fixo daqui, nunca derivado do
   * estado da página; ausente quando `buttons.resume` é falso.
   */
  resumeLabel?: string;
  /** Destaca "Abrir configurações": a correção está lá. */
  highlightOptions: boolean;
  /**
   * Texto da região de status. Não carrega contagens que mudam a cada
   * consulta, para o leitor de tela só anunciar quando o status muda.
   */
  announce: string;
}

/** Erros do job cuja correção está nas configurações. */
const STATE_ERRORS_FIXED_IN_OPTIONS: Readonly<Record<PageStateError, boolean>> = Object.freeze({
  network: false,
  forbidden: true,
  model_missing: true,
  invalid_config: true,
  settings_unavailable: true,
  interrupted: false,
});

const INJECT_ERROR_MESSAGES: Readonly<Record<PageInjectErrorKind, string>> = Object.freeze({
  permission_required:
    'Falta permissão para a porta configurada do Ollama. Abra as configurações e salve o ' +
    'endereço.',
  page_unsupported: UNSUPPORTED_MESSAGE,
  settings_unavailable: INVALID_CONFIG_MESSAGE,
  injection_failed: PREPARE_FAILED_MESSAGE,
  invalid_request: PREPARE_FAILED_MESSAGE,
});

const INJECT_ERRORS_FIXED_IN_OPTIONS: Readonly<Record<PageInjectErrorKind, boolean>> =
  Object.freeze({
    permission_required: true,
    page_unsupported: false,
    settings_unavailable: true,
    injection_failed: false,
    invalid_request: false,
  });

const NO_BUTTONS: PageButtons = Object.freeze({
  translate: false,
  cancel: false,
  showOriginal: false,
  showTranslation: false,
  resume: false,
  translateSelection: false,
  openOptions: true,
});

function view(
  message: string,
  tone: PageTone,
  buttons: Partial<PageButtons>,
  options: { highlightOptions?: boolean; announce?: string; resumeLabel?: string } = {},
): PageViewModel {
  const model: PageViewModel = {
    message,
    tone,
    buttons: { ...NO_BUTTONS, ...buttons },
    highlightOptions: options.highlightOptions ?? false,
    announce: options.announce ?? message,
  };
  // A chave só existe quando há botão de retomar (testes comparam com toEqual).
  if (options.resumeLabel !== undefined) model.resumeLabel = options.resumeLabel;
  return model;
}

function describeState(state: PageStateView): PageViewModel {
  const { status, total, done, failed, skipped } = state;

  if (status === 'translating') {
    const processed = Math.min(done + failed + skipped, total);
    const translating = view(
      translatingMessage(processed, total),
      'info',
      { cancel: true },
      {
        announce: TRANSLATING_ANNOUNCE,
      },
    );
    // `<progress>` exige `max` positivo; sem total, a barra fica oculta.
    return total > 0 ? { ...translating, progress: { value: processed, max: total } } : translating;
  }

  // Fora de `translating`, sempre é possível traduzir de novo e alternar a
  // tradução já aplicada.
  const hasTranslation = done > 0;
  const toggles: Partial<PageButtons> = {
    translate: true,
    showOriginal: hasTranslation && state.view === 'translation',
    showTranslation: hasTranslation && state.view === 'original',
  };

  if (status === 'error') {
    const error = state.error ?? 'interrupted';
    // Também no erro de configuração: o destaque fica em "Abrir configurações",
    // mas quem já corrigiu lá pode tentar de novo sem recomeçar do zero.
    return view(
      STATE_ERROR_MESSAGES[error],
      'error',
      { ...toggles, resume: true },
      { highlightOptions: STATE_ERRORS_FIXED_IN_OPTIONS[error], resumeLabel: RETRY_LABEL },
    );
  }

  // "Continuar" vale também mostrando o original: o que já foi aplicado é mantido.
  const resumable = status === 'cancelled';
  const buttons: Partial<PageButtons> = resumable ? { ...toggles, resume: true } : toggles;
  const options = resumable ? { resumeLabel: RESUME_LABEL } : {};

  if (hasTranslation && state.view === 'original') {
    return view(SHOWING_ORIGINAL_MESSAGE, 'info', buttons, options);
  }

  if (resumable) return view(CANCELLED_MESSAGE, 'info', buttons, options);

  if (status === 'translated') {
    if (total === 0) return view(NO_TEXT_MESSAGE, 'warning', toggles);
    if (!hasTranslation) return view(NOTHING_TRANSLATED_MESSAGE, 'warning', toggles);
    const untranslated = failed + skipped;
    if (untranslated > 0) return view(partialMessage(untranslated), 'warning', toggles);
    return view(TRANSLATED_MESSAGE, 'success', toggles);
  }

  return view(READY_MESSAGE, 'info', toggles);
}

/** Estados sem nenhuma ação de página: nada a traduzir, então "Traduzir seleção" também some. */
function offersPageActions(input: PageViewInput): boolean {
  switch (input.kind) {
    case 'unsupported':
    case 'busy':
      return false;
    case 'inject_error':
      return input.error !== 'page_unsupported';
    default:
      return true;
  }
}

/**
 * "Traduzir seleção" é decidido aqui, num ponto só, e não em cada `view(...)`:
 * assim um estado novo não esquece o botão, e a regra fica legível de uma vez.
 */
export function describePage(input: PageViewInput): PageViewModel {
  const model = describeInput(input);
  const withSelection: PageViewModel = {
    ...model,
    buttons: { ...model.buttons, translateSelection: offersPageActions(input) },
  };
  if (input.kind !== 'state' || input.selectionRefusal === undefined) return withSelection;
  // Recusa: só o texto (e o tom) mudam; botões e progresso vêm do estado real.
  const message = SELECTION_REFUSAL_MESSAGES[input.selectionRefusal];
  return { ...withSelection, message, tone: 'warning', announce: message };
}

function describeInput(input: PageViewInput): PageViewModel {
  switch (input.kind) {
    case 'unsupported':
      return view(UNSUPPORTED_MESSAGE, 'warning', {});
    case 'not_injected':
      return view(READY_MESSAGE, 'info', { translate: true });
    case 'busy':
      return view(BUSY_MESSAGE, 'info', {});
    case 'command_error':
      // Traduzir injeta de novo antes do `start`: é a única saída sem recarregar.
      return view(COMMAND_FAILED_MESSAGE, 'error', { translate: true });
    case 'inject_error': {
      const { error } = input;
      return view(
        INJECT_ERROR_MESSAGES[error],
        error === 'page_unsupported' ? 'warning' : 'error',
        { translate: error !== 'page_unsupported' },
        { highlightOptions: INJECT_ERRORS_FIXED_IN_OPTIONS[error] },
      );
    }
    case 'state':
      return describeState(input.state);
  }
}

/** Ordem dos botões de ação equivalentes, para onde o foco vai quando o focado some. */
const FOCUS_FALLBACK: Readonly<Record<PageButton, readonly PageButton[]>> = Object.freeze({
  translate: ['cancel', 'resume', 'showOriginal', 'showTranslation'],
  cancel: ['resume', 'showOriginal', 'translate', 'showTranslation'],
  resume: ['cancel', 'showOriginal', 'showTranslation', 'translate'],
  showOriginal: ['showTranslation', 'resume', 'translate', 'cancel'],
  showTranslation: ['showOriginal', 'resume', 'translate', 'cancel'],
  // Some ao "preparar": o foco vai à ação principal da página, nunca a outro botão secundário.
  translateSelection: ['translate', 'resume', 'cancel', 'showOriginal', 'showTranslation'],
  openOptions: [],
});

/**
 * Botão que deve receber o foco quando `hidden` (que estava focado) some.
 * `null`: nenhum equivalente visível.
 */
export function focusFallback(hidden: PageButton, buttons: PageButtons): PageButton | null {
  return FOCUS_FALLBACK[hidden].find((button) => buttons[button]) ?? null;
}

/** Primeiro botão de ação visível, na ordem da tela. */
export function firstActionButton(buttons: PageButtons): PageButton | null {
  const order: readonly PageButton[] = [
    'resume',
    'translate',
    'cancel',
    'showOriginal',
    'showTranslation',
  ];
  return order.find((button) => buttons[button]) ?? null;
}

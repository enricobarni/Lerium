import {
  parsePageCommandResponse,
  parsePageInjectResponse,
  type PageCommandName,
  type PageInjectErrorKind,
  type PageInjectResponse,
} from '../shared/page-control';
import {
  COMMAND_FAILED_MESSAGE,
  INVALID_CONFIG_MESSAGE,
  PERMISSION_REQUIRED_MESSAGE,
  PREPARE_FAILED_MESSAGE,
  SELECTION_FRAME_MESSAGE,
  UNSUPPORTED_MESSAGE,
} from '../shared/page-status-text';

/**
 * Menus de contexto (ADR-021). Módulo puro: `chrome` entra por injeção e só
 * `index.ts` toca a API. O menu não carrega texto nenhum: o item da seleção só
 * pede ao content script que leia a seleção (ADR-005). O clique concede
 * `activeTab` à aba, então o injetor funciona sem o popup.
 */

/** Mesmo valor de `action.default_title` do manifesto; restaura o tooltip ao limpar o aviso. */
export const ACTION_DEFAULT_TITLE = 'Lerium';

export const MENU_ID_SELECTION = 'lerium-translate-selection';
export const MENU_ID_PAGE = 'lerium-translate-page';

export interface ContextMenuItem {
  id: string;
  /** Texto fixo. Sem `%s`: o texto selecionado não deve aparecer no menu. */
  title: string;
  contexts: ['selection'] | ['page'];
}

export const CONTEXT_MENU_ITEMS: readonly ContextMenuItem[] = Object.freeze([
  { id: MENU_ID_SELECTION, title: 'Traduzir seleção', contexts: ['selection'] },
  { id: MENU_ID_PAGE, title: 'Traduzir página', contexts: ['page'] },
]);

export interface InstallMenuDeps {
  removeAll(): Promise<void>;
  create(item: ContextMenuItem): void;
}

/**
 * Recria os itens (chamada em `runtime.onInstalled`). `removeAll` antes de criar
 * torna a operação idempotente: reinstalar ou atualizar não duplica itens nem
 * falha por id repetido. Falha ao remover não impede a criação.
 */
export async function installContextMenus(deps: InstallMenuDeps): Promise<void> {
  try {
    await deps.removeAll();
  } catch {
    // Sem itens antigos para remover, ou a API falhou: tenta criar mesmo assim.
  }
  for (const item of CONTEXT_MENU_ITEMS) deps.create(item);
}

export interface ContextMenuClickDeps {
  /** `page:inject` (mesmo injetor do popup: confere URL, configurações e permissão). */
  inject(tabId: number): Promise<PageInjectResponse>;
  /** `page:command` ao frame principal. Rejeita se não houver content script. */
  sendCommand(tabId: number, command: PageCommandName): Promise<unknown>;
  /** Aviso sem popup: distintivo e título da ação da aba. Texto fixo, nunca da página. */
  showFeedback(tabId: number, message: string): void;
  clearFeedback(tabId: number): void;
}

/** Subconjunto de `chrome.contextMenus.OnClickData`. */
export interface MenuClickInfo {
  menuItemId: string | number;
  frameId?: number;
}

export interface MenuClickTab {
  id?: number;
}

const INJECT_ERROR_MESSAGES: Readonly<Record<PageInjectErrorKind, string>> = Object.freeze({
  permission_required: PERMISSION_REQUIRED_MESSAGE,
  page_unsupported: UNSUPPORTED_MESSAGE,
  settings_unavailable: INVALID_CONFIG_MESSAGE,
  injection_failed: PREPARE_FAILED_MESSAGE,
  invalid_request: PREPARE_FAILED_MESSAGE,
});

const isTabId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

export function createContextMenuClickHandler(
  deps: ContextMenuClickDeps,
): (info: MenuClickInfo, tab: MenuClickTab | undefined) => Promise<void> {
  /** Envia um comando e devolve a resposta validada, ou `null` se algo falhou. */
  async function exchange(tabId: number, command: PageCommandName) {
    try {
      return parsePageCommandResponse(await deps.sendCommand(tabId, command));
    } catch {
      return null;
    }
  }

  /** Injeta; em falha, avisa e devolve `false`. */
  async function prepare(tabId: number): Promise<boolean> {
    let response: ReturnType<typeof parsePageInjectResponse>;
    try {
      response = parsePageInjectResponse(await deps.inject(tabId));
    } catch {
      response = null;
    }
    if (response === null) {
      deps.showFeedback(tabId, PREPARE_FAILED_MESSAGE);
      return false;
    }
    if (!response.ok) {
      deps.showFeedback(tabId, INJECT_ERROR_MESSAGES[response.error]);
      return false;
    }
    return true;
  }

  async function translateSelection(tabId: number, frameId: number | undefined): Promise<void> {
    // O content script só existe no frame principal e lê a seleção de lá.
    if (frameId !== undefined && frameId !== 0) {
      deps.showFeedback(tabId, SELECTION_FRAME_MESSAGE);
      return;
    }
    if (!(await prepare(tabId))) return;
    const response = await exchange(tabId, 'translate-selection');
    // Recusa (vazia, editável...) o content já mostra no balão da página.
    if (response === null || !response.ok) deps.showFeedback(tabId, COMMAND_FAILED_MESSAGE);
  }

  async function translatePage(tabId: number): Promise<void> {
    if (!(await prepare(tabId))) return;
    const current = await exchange(tabId, 'get-state');
    if (current === null || !current.ok) {
      deps.showFeedback(tabId, COMMAND_FAILED_MESSAGE);
      return;
    }
    // Só age onde o popup também agiria: parada começa, interrompida retoma.
    // Traduzindo ou já traduzida: não refaz o trabalho por um clique no menu.
    const { status } = current.state;
    const command =
      status === 'idle' ? 'start' : status === 'cancelled' || status === 'error' ? 'resume' : null;
    if (command === null) return;
    const response = await exchange(tabId, command);
    if (response === null || !response.ok) deps.showFeedback(tabId, COMMAND_FAILED_MESSAGE);
  }

  return async (info, tab) => {
    const tabId = tab?.id;
    if (!isTabId(tabId)) return;
    if (info.menuItemId !== MENU_ID_SELECTION && info.menuItemId !== MENU_ID_PAGE) return;
    deps.clearFeedback(tabId);
    try {
      if (info.menuItemId === MENU_ID_SELECTION) await translateSelection(tabId, info.frameId);
      else await translatePage(tabId);
    } catch {
      deps.showFeedback(tabId, COMMAND_FAILED_MESSAGE);
    }
  };
}

import { createOllamaTranslationProvider } from '../core/ollama-translation-provider';
import { createSettingsRepository } from '../storage/settings-repository';
import { restrictToTrustedContexts } from '../storage/storage-access';
import { PAGE_COMMAND_MESSAGE_TYPE, PAGE_INJECT_MESSAGE_TYPE } from '../shared/page-control';
import {
  ACTION_DEFAULT_TITLE,
  createContextMenuClickHandler,
  installContextMenus,
} from './context-menu';
import { createInjectHandler, createInjectionRegistry } from './injection';
import { createMessageHandler, isHandledMessage } from './message-router';
import { createPageJobHandler } from './page-job';
import { createTranslationGate } from './translation-gate';
import { MAX_UNITS_IN_FLIGHT } from '../shared/page-messages';

/**
 * Service worker do Lerium (ADR-009): único cliente HTTP do Ollama. O
 * listener é registrado de forma síncrona no topo do módulo, como exige o
 * MV3 para acordar o worker. O único estado global é o registro de injeção
 * (ids de documento, sem conteúdo); nada de dados vai para log.
 */
// Content scripts acessam `storage.local` por padrão; o Lerium não precisa
// disso (o worker repassa o necessário pela port). Restringe a páginas da
// extensão e ao worker. Melhor esforço, repetido a cada despertar do worker,
// que sempre roda antes de qualquer injeção. Confirmar no smoke que um
// content script recebe erro ao ler `chrome.storage.local`.
void restrictToTrustedContexts(chrome.storage.local);

const settingsRepository = createSettingsRepository(chrome.storage.local);
const permissionsContains = (originPattern: string): Promise<boolean> =>
  chrome.permissions.contains({ origins: [originPattern] });

// Documentos em que o Lerium injetou o content script (ADR-010).
const injectionRegistry = createInjectionRegistry();
chrome.tabs.onRemoved.addListener((tabId) => injectionRegistry.forget(tabId));
// Prerender/instant: a aba `removed` foi trocada por `added` sem `onRemoved`.
chrome.tabs.onReplaced.addListener((_addedTabId, removedTabId) =>
  injectionRegistry.forget(removedTabId),
);

const injectPage = createInjectHandler({
  // `url` só vem preenchida com acesso à aba: o grant de `activeTab` (clique
  // no ícone) vale para a extensão inteira, inclusive o service worker.
  getTabUrl: async (tabId) => (await chrome.tabs.get(tabId)).url ?? null,
  loadSettings: () => settingsRepository.load().catch(() => null),
  hasOriginPermission: permissionsContains,
  executeScript: async (tabId) => {
    const results = await chrome.scripting.executeScript({
      target: { tabId, frameIds: [0] },
      files: ['content.js'],
    });
    return results[0] ?? null;
  },
  registry: injectionRegistry,
});

// Menus de contexto (ADR-021). Itens criados na instalação/atualização; o clique
// reaproveita o injetor do popup e concede `activeTab` à aba. Sem popup, a falha
// aparece no distintivo e no título da ação (texto fixo, nunca da página).
chrome.runtime.onInstalled.addListener(() => {
  void installContextMenus({
    removeAll: () => chrome.contextMenus.removeAll(),
    create: (item) =>
      chrome.contextMenus.create(
        { id: item.id, title: item.title, contexts: item.contexts },
        // Lê `lastError` para o Chrome não registrar "unchecked runtime.lastError".
        () => void chrome.runtime.lastError,
      ),
  });
});

const clearFeedback = (tabId: number): void => {
  void chrome.action.setBadgeText({ tabId, text: '' }).catch(() => undefined);
  // Valor explícito (o `default_title` do manifesto): '' pode deixar o tooltip vazio.
  void chrome.action.setTitle({ tabId, title: ACTION_DEFAULT_TITLE }).catch(() => undefined);
};
const handleMenuClick = createContextMenuClickHandler({
  inject: (tabId) => injectPage({ type: PAGE_INJECT_MESSAGE_TYPE, tabId }),
  sendCommand: (tabId, command) =>
    chrome.tabs.sendMessage(
      tabId,
      { type: PAGE_COMMAND_MESSAGE_TYPE, command },
      // Só o frame principal tem o content script (ADR-010).
      { frameId: 0 },
    ),
  showFeedback: (tabId, message) => {
    void chrome.action.setBadgeText({ tabId, text: '!' }).catch(() => undefined);
    void chrome.action
      .setTitle({ tabId, title: `${ACTION_DEFAULT_TITLE}: ${message}` })
      .catch(() => undefined);
  },
  clearFeedback,
});
chrome.contextMenus.onClicked.addListener((info, tab) => {
  void handleMenuClick(info, tab);
});
// Navegação ou recarga encerra o assunto do aviso.
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading') clearFeedback(tabId);
});

const handleMessage = createMessageHandler({
  runtimeId: chrome.runtime.id,
  permissionsContains,
  fetchFn: (input, init) => fetch(input, init),
  injectPage,
});

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !isHandledMessage(message)) return false;
  handleMessage(message, sender).then(
    (response) => sendResponse(response),
    () => sendResponse({ ok: false, error: 'invalid_request' }),
  );
  // Mantém o canal aberto até `sendResponse`.
  return true;
});

// Semáforo único do worker (ADR-015): limita as traduções simultâneas somando
// todas as abas. Guarda só contadores, nenhum conteúdo.
const translationGate = createTranslationGate(MAX_UNITS_IN_FLIGHT);

// Job de página: uma port por job, aberta pelo content script da aba.
chrome.runtime.onConnect.addListener(
  createPageJobHandler({
    runtimeId: chrome.runtime.id,
    gate: translationGate,
    isInjectedDocument: (tabId, documentId) => injectionRegistry.isInjected(tabId, documentId),
    loadSettings: () => settingsRepository.load().catch(() => null),
    createProvider: (settings) =>
      createOllamaTranslationProvider({
        endpoint: settings.endpoint,
        model: settings.model,
        fetchFn: (input, init) => fetch(input, init),
      }),
  }),
);

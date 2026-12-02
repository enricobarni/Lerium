import type { PageStateError } from './page-control';

/**
 * Textos de estado da página, usados pelo popup e pelo indicador de progresso
 * na página. Módulo puro, sem `chrome` nem DOM. As mensagens são fixas: do
 * estado só entram contagens, nunca texto da página.
 */

export const READY_MESSAGE = 'Pronto para traduzir esta página.';
export const BUSY_MESSAGE = 'Preparando a página…';
/** Anúncio de "traduzindo": sem contagens, para não repetir a cada progresso. */
export const TRANSLATING_ANNOUNCE = 'Traduzindo a página.';
export const TRANSLATED_MESSAGE = 'Página traduzida.';
export const NOTHING_TRANSLATED_MESSAGE = 'Nenhum trecho foi traduzido.';
export const NO_TEXT_MESSAGE = 'Não há texto para traduzir nesta página.';
export const SHOWING_ORIGINAL_MESSAGE = 'Mostrando o texto original.';
export const CANCELLED_MESSAGE = 'Tradução cancelada.';
export const UNSUPPORTED_MESSAGE =
  'Esta página não pode ser traduzida. Páginas do Chrome, da Chrome Web Store, PDFs e ' +
  'outras extensões não são suportados.';
export const PREPARE_FAILED_MESSAGE =
  'Não foi possível preparar a página. Recarregue e tente de novo.';
export const COMMAND_FAILED_MESSAGE =
  'Não foi possível falar com a página. Recarregue a página e tente de novo.';
export const INVALID_CONFIG_MESSAGE = 'Configuração inválida. Revise as configurações.';
export const PERMISSION_REQUIRED_MESSAGE =
  'Falta permissão para a porta configurada do Ollama. Abra as configurações e salve o ' +
  'endereço.';
/** Menu de contexto sobre uma seleção dentro de um iframe: o Lerium só lê o quadro principal. */
export const SELECTION_FRAME_MESSAGE =
  'A seleção está dentro de um quadro da página, que o Lerium ainda não traduz.';

/**
 * Rótulos do botão de retomar (ADR-020). Fixos de propósito: o rótulo nunca
 * vem do estado da página, que é dado não confiável.
 */
export const RESUME_LABEL = 'Continuar';
export const RETRY_LABEL = 'Tentar de novo';

/** Mensagem de cada erro do job. */
export const STATE_ERROR_MESSAGES: Readonly<Record<PageStateError, string>> = Object.freeze({
  network: 'O Ollama não respondeu. Verifique se ele está aberto e tente de novo.',
  forbidden:
    'O Ollama recusou o Lerium. Libere a origem do Lerium em OLLAMA_ORIGINS ' +
    '(veja as configurações).',
  model_missing: 'O modelo configurado não está instalado no Ollama.',
  invalid_config: INVALID_CONFIG_MESSAGE,
  settings_unavailable: INVALID_CONFIG_MESSAGE,
  interrupted: 'A tradução foi interrompida. Tente de novo.',
});

const trechos = (count: number): string => (count === 1 ? 'trecho' : 'trechos');

export const translatingMessage = (processed: number, total: number): string =>
  total === 0 ? 'Traduzindo…' : `Traduzindo… ${processed} de ${total} ${trechos(total)}.`;

export const partialMessage = (untranslated: number): string =>
  untranslated === 1
    ? `${TRANSLATED_MESSAGE} 1 trecho continua no original.`
    : `${TRANSLATED_MESSAGE} ${untranslated} trechos continuam no original.`;

/**
 * Textos do balão de tradução da seleção. Fixos, como os acima: nunca vêm do
 * estado da página nem do worker. Os erros de rede, permissão, modelo e
 * configuração reaproveitam `STATE_ERROR_MESSAGES`; só os códigos que o job de
 * página não tem ficam aqui.
 */
/** Rótulo do botão do popup. Texto fixo: nunca vem do estado da página. */
export const SELECTION_BUTTON_LABEL = 'Traduzir seleção';
export const SELECTION_TRANSLATING_MESSAGE = 'Traduzindo a seleção…';
export const SELECTION_REGION_LABEL = 'Tradução da seleção';
export const SELECTION_TITLE_DONE = 'Tradução';
export const SELECTION_TITLE_ERROR = 'Não foi possível traduzir';
export const SELECTION_TITLE_REFUSED = 'Seleção não traduzida';
export const SELECTION_WAIT_MESSAGE = 'Isso pode levar alguns instantes.';
export const SELECTION_CLOSE_LABEL = 'Fechar';

export const SELECTION_EMPTY_MESSAGE = 'Selecione um trecho de texto na página e tente de novo.';
export const SELECTION_EDITABLE_MESSAGE =
  'O Lerium não traduz campos editáveis. Selecione um trecho de texto fora deles.';
export const SELECTION_EXCLUDED_MESSAGE =
  'Este trecho não é traduzido, pois é código ou outro conteúdo excluído da tradução.';
export const SELECTION_TOO_LONG_MESSAGE =
  'A seleção tem mais de 6000 caracteres. Selecione um trecho menor e tente de novo.';

export const SELECTION_BUSY_MESSAGE =
  'O Ollama está ocupado com outra tradução. Aguarde um pouco e tente de novo.';
export const SELECTION_TIMEOUT_MESSAGE =
  'A tradução demorou demais e foi interrompida. Tente de novo com um trecho menor.';
export const SELECTION_FAILED_MESSAGE = 'Não foi possível traduzir a seleção. Tente de novo.';
export const SELECTION_IMPLAUSIBLE_MESSAGE =
  'O modelo devolveu um texto que não parece uma tradução. Tente de novo.';

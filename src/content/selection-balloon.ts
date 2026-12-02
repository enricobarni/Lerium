import { isLanguageCode } from '../shared/validation';
import { SELECTION_CLOSE_LABEL, SELECTION_REGION_LABEL } from '../shared/page-status-text';
import { LERIUM_UI_ATTRIBUTE } from './dom-collector';
import { describeSelection, type SelectionViewModel } from './selection-view';
import type { SelectionRunner, SelectionState } from './selection-runner';

/**
 * Balão com o resultado da tradução da seleção (ADR-005): um painel fixo no
 * canto inferior ESQUERDO, dentro de um shadow root fechado. É só a VISÃO do
 * `SelectionRunner`: não cria o runner nem fala com o worker.
 *
 * A mecânica (host com `data-lerium-ui`, shadow fechado, `adoptedStyleSheets`
 * com `<style>` de reserva, top layer por `popover="manual"`, região
 * `role=status` com primeira escrita atrasada, foco devolvido) é a do
 * indicador de progresso (`progress-overlay.ts`), duplicada de propósito para
 * não mexer nele agora. Se uma terceira peça precisar dela, vale extrair um
 * módulo comum.
 *
 * - Canto esquerdo porque a pílula do indicador ocupa o direito: assim os dois
 *   podem aparecer juntos sem se sobrepor (D4: canto fixo, não ancorado).
 * - Sem auto-ocultar: quem lê uma tradução longa não pode ser apressado.
 *   Fecha por "Fechar" ou Esc, ambos via `onClose` (no uso real, `runner.cancel`,
 *   que volta a `idle` e então o balão some).
 * - Esc: ouvido no documento SÓ enquanto o balão está visível, só se confiável,
 *   e sem `preventDefault`/`stopPropagation`: a página também recebe o Esc.
 *   Fase de captura reduz a chance de a página engolir o Esc, mas NÃO a impede:
 *   um ouvinte da página em `window` na captura que chame
 *   `stopImmediatePropagation` corre antes deste. Só `isTrusted` impede que a
 *   página FECHE o balão por evento sintético; não que a página o BLOQUEIE
 *   (sem perda de dado: recarregar resolve). Esc de composição de IME é ignorado.
 * - `mousedown`/`pointerdown` no painel chamam `preventDefault()` para o
 *   navegador não limpar a seleção da página ao clicar no balão, exceto no
 *   botão e no texto de um RESULTADO (que fica selecionável, para copiar a
 *   tradução). O efeito real de preservar a seleção só se prova no Chrome real.
 * - O resultado entra só por `textContent`; `lang` só com código aprovado por
 *   `isLanguageCode`, para a página não ditar atributo.
 * - Falha ao montar o balão nunca sai daqui: a tradução e a página seguem.
 */

/** Atraso da primeira escrita na região viva depois de o host entrar no DOM. */
export const BALLOON_ANNOUNCE_DELAY_MS = 150;

export interface SelectionBalloonDeps {
  doc: Document;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  requestFrame(cb: () => void): unknown;
  cancelFrame(id: unknown): void;
  /** "Fechar" ou Esc. No uso real: `runner.cancel()`. */
  onClose(): void;
  /** Folha construída vazia, ou `null` sem suporte (cai num `<style>`). */
  createSheet?: () => CSSStyleSheet | null;
  /** Só para teste: o jsdom não gera eventos confiáveis. Padrão `event.isTrusted`. */
  isTrusted?: (event: Event) => boolean;
}

export interface SelectionBalloon {
  update(state: SelectionState): void;
  dispose(): void;
}

export const BALLOON_CSS = `
:host {
  all: initial !important;
  display: block !important;
  position: fixed !important;
  inset: auto auto 16px 16px !important;
  z-index: 2147483647 !important;
  margin: 0 !important;
  padding: 0 !important;
  border: 0 !important;
  background: transparent !important;
  color: inherit !important;
  overflow: visible !important;
  pointer-events: auto !important;
}
:host::backdrop { display: none !important; }
.balloon {
  --bg: #ffffff;
  --fg: #1f2328;
  --border: #8c959f;
  --hover: #eaeef2;
  --accent: #0969da;
  box-sizing: border-box;
  color-scheme: light dark;
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: max-content;
  min-width: 200px;
  /* A pílula do progresso (até 320 px + 16 px de margem) fica à direita: em
     telas estreitas o balão encolhe para não encostar nela. */
  max-width: min(420px, max(200px, calc(100vw - 368px)));
  max-height: min(60vh, 480px);
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-left: 4px solid var(--accent);
  border-radius: 12px;
  background: var(--bg);
  color: var(--fg);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.2);
  font: 400 14px/20px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  text-align: start;
  transition: opacity 160ms ease-out, transform 160ms ease-out;
}
@starting-style {
  .balloon {
    opacity: 0;
    transform: translateY(4px);
  }
}
.balloon[data-tone="success"] { --accent: #1a7f37; }
.balloon[data-tone="warning"] { --accent: #9a6700; }
.balloon[data-tone="error"] { --accent: #cf222e; }
.header {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}
.title {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.body {
  flex: 1 1 auto;
  min-height: 0;
  margin: 0;
  overflow-y: auto;
  overflow-wrap: anywhere;
  word-break: break-word;
  white-space: pre-wrap;
}
/* O :host usa \`all: initial\`, que deixa user-select em \`auto\`; e o valor usado
   de \`auto\` herda \`none\` se a página o puser em html ou body. Sem isto a
   tradução poderia ficar impossível de selecionar e copiar. */
.body[data-result="yes"] {
  user-select: text;
  -webkit-user-select: text;
}
.close {
  flex: none;
  box-sizing: border-box;
  min-width: 24px;
  min-height: 24px;
  margin: 0;
  padding: 2px 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: transparent;
  color: var(--fg);
  font: 500 13px/18px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  cursor: pointer;
}
.close:hover { background: var(--hover); }
.close:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  border: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  clip-path: inset(50%);
  white-space: nowrap;
}
@media (prefers-color-scheme: dark) {
  .balloon {
    --bg: #161b22;
    --fg: #f0f6fc;
    --border: #6e7681;
    --hover: #30363d;
    --accent: #4493f8;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.5);
  }
  .balloon[data-tone="success"] { --accent: #3fb950; }
  .balloon[data-tone="warning"] { --accent: #d29922; }
  .balloon[data-tone="error"] { --accent: #f85149; }
}
@media (forced-colors: active) {
  .balloon {
    background: Canvas;
    color: CanvasText;
    border-color: CanvasText;
    box-shadow: none;
  }
  .close {
    background: ButtonFace;
    color: ButtonText;
    border-color: ButtonText;
  }
  .close:focus-visible { outline-color: Highlight; }
}
@media (prefers-reduced-motion: reduce) {
  .balloon { transition: none; }
}
@media print {
  :host { display: none !important; }
}
`;

interface BalloonElements {
  host: HTMLElement;
  panel: HTMLElement;
  title: HTMLElement;
  body: HTMLElement;
  status: HTMLElement;
}

/** Popover API (top layer); ausente em navegadores antigos e no jsdom. */
function supportsPopover(host: HTMLElement): boolean {
  return typeof (host as { showPopover?: unknown }).showPopover === 'function';
}

function defaultCreateSheet(doc: Document): CSSStyleSheet | null {
  const Sheet = doc.defaultView?.CSSStyleSheet;
  if (Sheet === undefined) return null;
  try {
    return new Sheet();
  } catch {
    return null;
  }
}

export function createSelectionBalloon(deps: SelectionBalloonDeps): SelectionBalloon {
  const { doc } = deps;
  const isTrusted = deps.isTrusted ?? ((event: Event) => event.isTrusted);
  const createSheet = deps.createSheet ?? (() => defaultCreateSheet(doc));

  let elements: BalloonElements | null = null;
  let announced: string | null = null;
  let announceFrame: unknown = null;
  let announceTimer: unknown = null;
  /** O host acabou de entrar no DOM: a próxima escrita na região viva espera. */
  let freshInDom = false;
  /** Elemento da página que tinha o foco antes de ele entrar no balão. */
  let focusOrigin: HTMLElement | null = null;
  let focusInside = false;
  let inTopLayer = false;
  let keydownBound = false;
  let disposed = false;

  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !isTrusted(event)) return;
    // O Esc de quem está COMPONDO texto (IME: japonês, chinês...) cancela a
    // composição; não é um pedido para fechar o balão nem para cancelar o job.
    if (event.isComposing) return;
    // Sem preventDefault/stopPropagation: a página continua recebendo o Esc.
    deps.onClose();
  }

  function bindKeydown(): void {
    if (keydownBound) return;
    keydownBound = true;
    doc.addEventListener('keydown', onKeydown, true);
  }

  function unbindKeydown(): void {
    if (!keydownBound) return;
    keydownBound = false;
    doc.removeEventListener('keydown', onKeydown, true);
  }

  function cancelAnnounce(): void {
    if (announceFrame !== null) deps.cancelFrame(announceFrame);
    if (announceTimer !== null) deps.clearTimeout(announceTimer);
    announceFrame = null;
    announceTimer = null;
  }

  function removeHost(): void {
    cancelAnnounce();
    unbindKeydown();
    // Nunca roubar o foco; devolver é permitido: só se ele está dentro do
    // balão, que vai sumir, e para o elemento da página de onde veio.
    const restore = focusInside ? focusOrigin : null;
    if (elements !== null) {
      const { host } = elements;
      if (inTopLayer) {
        try {
          host.hidePopover();
        } catch {
          // A remoção abaixo já o tira da top layer.
        }
      }
      host.remove();
    }
    inTopLayer = false;
    elements = null;
    announced = null;
    focusInside = false;
    focusOrigin = null;
    if (restore?.isConnected === true) {
      try {
        restore.focus({ preventScroll: true });
      } catch {
        // Foco é acessório: sem devolução, segue.
      }
    }
  }

  function applyStyles(root: ShadowRoot): void {
    const sheet = createSheet();
    if (sheet !== null && 'adoptedStyleSheets' in root) {
      try {
        sheet.replaceSync(BALLOON_CSS);
        root.adoptedStyleSheets = [sheet];
        return;
      } catch {
        // Cai no `<style>` abaixo.
      }
    }
    const style = doc.createElement('style');
    style.textContent = BALLOON_CSS;
    root.append(style);
  }

  function build(): BalloonElements {
    const host = doc.createElement('div');
    host.setAttribute(LERIUM_UI_ATTRIBUTE, '');
    if (supportsPopover(host)) host.setAttribute('popover', 'manual');
    // Referência ao shadow root só nesta closure: a página não o alcança.
    const root = host.attachShadow({ mode: 'closed' });
    applyStyles(root);

    const panel = doc.createElement('div');
    panel.className = 'balloon';
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', SELECTION_REGION_LABEL);

    const header = doc.createElement('div');
    header.className = 'header';
    const title = doc.createElement('p');
    title.className = 'title';
    title.lang = 'pt-BR';
    const close = doc.createElement('button');
    close.type = 'button';
    close.className = 'close';
    close.lang = 'pt-BR';
    close.textContent = SELECTION_CLOSE_LABEL;
    header.append(title, close);

    const body = doc.createElement('div');
    body.className = 'body';

    const status = doc.createElement('div');
    status.className = 'sr-only';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');

    panel.append(header, body, status);
    root.append(panel);

    close.addEventListener('click', (event) => {
      if (!isTrusted(event)) return;
      deps.onClose();
    });
    // Clicar no balão não deve limpar a seleção da página; o botão fica de
    // fora para continuar clicável e focável. O texto do RESULTADO também fica
    // de fora: sem isso não haveria como selecionar e copiar a tradução
    // (o botão "Copiar" é P1, D11). A seleção da página já foi lida quando a
    // tradução começou, então perdê-la ao selecionar o resultado é aceitável.
    const keepSelection = (event: Event): void => {
      const target = event.target as Element | null;
      if (target !== null && typeof target.closest === 'function') {
        if (target.closest('button')) return;
        if (target.closest('.body[data-result="yes"]')) return;
      }
      event.preventDefault();
    };
    panel.addEventListener('mousedown', keepSelection);
    panel.addEventListener('pointerdown', keepSelection);
    panel.addEventListener('focusin', (event) => {
      // Sem `instanceof`: o alvo pode vir de outro realm.
      const from = event.relatedTarget as HTMLElement | null;
      const fromPage =
        from !== null &&
        'nodeType' in from &&
        from.nodeType === 1 &&
        from !== host &&
        !panel.contains(from) &&
        typeof from.focus === 'function';
      if (!focusInside || fromPage) focusOrigin = fromPage ? from : null;
      focusInside = true;
    });
    panel.addEventListener('focusout', (event) => {
      const next = event.relatedTarget as Node | null;
      focusInside = next !== null && 'nodeType' in next && panel.contains(next);
    });

    return { host, panel, title, body, status };
  }

  /** Põe o host no fim do documento e na top layer (se já não estiver). */
  function place(host: HTMLElement): void {
    // A página pode ter tirado o host do DOM (o que também o tira da top layer).
    if (!host.isConnected) {
      inTopLayer = false;
      freshInDom = true;
      doc.documentElement.append(host);
    }
    if (inTopLayer || !supportsPopover(host)) return;
    try {
      host.showPopover();
      inTopLayer = true;
    } catch {
      // Fica como `position: fixed` comum.
    }
  }

  function writeAnnouncement(): void {
    announceFrame = null;
    announceTimer = null;
    if (elements !== null && announced !== null) elements.status.textContent = announced;
  }

  function announce(status: HTMLElement, text: string): void {
    if (text === announced) return;
    announced = text;
    status.textContent = '';
    if (announceTimer !== null) return;
    if (announceFrame !== null) deps.cancelFrame(announceFrame);
    announceFrame = null;
    if (freshInDom) {
      // Região recém-inserida: escrever na hora costuma não ser anunciado.
      freshInDom = false;
      announceTimer = deps.setTimeout(writeAnnouncement, BALLOON_ANNOUNCE_DELAY_MS);
    } else {
      announceFrame = deps.requestFrame(writeAnnouncement);
    }
  }

  function show(view: SelectionViewModel): void {
    if (elements === null) elements = build();
    place(elements.host);
    const { panel, title, body, status } = elements;
    panel.dataset.tone = view.tone;
    panel.setAttribute('aria-busy', view.busy ? 'true' : 'false');
    title.textContent = view.title;
    // Só `textContent`: a tradução é saída de modelo, nunca HTML.
    body.textContent = view.body;
    // Só o texto de um RESULTADO pode ser selecionado com o mouse (para
    // copiar a tradução); mensagens fixas continuam protegendo a seleção.
    body.dataset.result = view.result === undefined ? 'no' : 'yes';
    if (view.result === undefined) {
      body.lang = 'pt-BR';
    } else if (isLanguageCode(view.result.lang)) {
      // O `lang` da tradução só vale se for um código conhecido.
      body.lang = view.result.lang;
    } else {
      body.removeAttribute('lang');
    }
    bindKeydown();
    announce(status, view.announce);
  }

  return {
    update(state) {
      if (disposed) return;
      try {
        const view = describeSelection(state);
        if (view === null) removeHost();
        else show(view);
      } catch {
        // O balão é acessório: falhar aqui não pode derrubar o runner nem a página.
        try {
          removeHost();
        } catch {
          // Nada mais a fazer.
        }
      }
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      removeHost();
    },
  };
}

/**
 * Liga o balão ao runner: lê `getState()` ao montar (o `subscribe` não chama o
 * ouvinte no registro) e acompanha as mudanças. "Fechar" e Esc chamam
 * `runner.cancel()`. O `dispose` solta só o que é do balão; o runner continua
 * do chamador.
 */
export function bindSelectionBalloon(
  runner: SelectionRunner,
  deps: Omit<SelectionBalloonDeps, 'onClose'>,
): SelectionBalloon {
  const balloon = createSelectionBalloon({ ...deps, onClose: () => runner.cancel() });
  balloon.update(runner.getState());
  const unsubscribe = runner.subscribe((state) => balloon.update(state));
  return {
    update: (state) => balloon.update(state),
    dispose() {
      unsubscribe();
      balloon.dispose();
    },
  };
}

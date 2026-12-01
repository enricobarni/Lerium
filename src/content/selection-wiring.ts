import type { SelectionAck } from '../shared/page-control';
import type { PortLike } from '../shared/port-like';
import { bindSelectionBalloon, type SelectionBalloon } from './selection-balloon';
import {
  createSelectionRunner,
  type SelectionLike,
  type SelectionRunner,
} from './selection-runner';

/**
 * Liga o leitor/executor da seleção (`selection-runner.ts`) ao balão
 * (`selection-balloon.ts`) e expõe só o que o controlador precisa: o comando
 * `translate-selection` e o descarte (ADR-005).
 *
 * - Runner e balão são criados UMA vez, aqui, e não a cada comando: o balão é
 *   uma visão persistente do estado, e o runner guarda a Port e o relógio do
 *   job. Recriar a cada clique deixaria balões e Ports órfãos.
 * - Todas as dependências do mundo real chegam por injeção (a entrada
 *   `index.ts` passa `chrome`, `window` e afins), para testar em jsdom sem
 *   nenhum global. Por isso aqui não há `chrome` nem `window`.
 * - O ack nasce do ESTADO do runner depois do comando, não do retorno dele
 *   (`translateSelection()` é `void`): `refused` carrega o motivo; qualquer
 *   outro estado significa que a tradução começou (ou já estava em curso).
 * - O balão é acessório: se montá-lo falhar, a seleção continua sendo
 *   traduzida (sem balão a mostrá-la) e a tradução da página não é afetada.
 *   O erro é engolido de propósito e nada é logado (sem texto em log).
 */

export interface SelectionFeatureDeps {
  doc: Document;
  getSelection(): SelectionLike | null;
  getActiveElement(): Element | null;
  connect(name: string): PortLike;
  randomUUID(): string;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (id: unknown) => void;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
  requestFrame: (cb: () => void) => unknown;
  cancelFrame: (id: unknown) => void;
}

export interface SelectionFeature {
  /** Traduz a seleção atual e diz se começou ou por que foi recusada. */
  translateSelection(): SelectionAck;
  /** Solta balão e runner. Idempotente. */
  dispose(): void;
}

export function createSelectionFeature(deps: SelectionFeatureDeps): SelectionFeature {
  const runner: SelectionRunner = createSelectionRunner({
    getSelection: deps.getSelection,
    getActiveElement: deps.getActiveElement,
    // A Port da seleção é própria (o runner passa `SELECTION_JOB_PORT_NAME`),
    // independente da Port do job de página.
    connect: deps.connect,
    randomUUID: deps.randomUUID,
    setInterval: deps.setInterval,
    clearInterval: deps.clearInterval,
  });

  let balloon: SelectionBalloon | null = null;
  try {
    balloon = bindSelectionBalloon(runner, {
      doc: deps.doc,
      setTimeout: deps.setTimeout,
      clearTimeout: deps.clearTimeout,
      requestFrame: deps.requestFrame,
      cancelFrame: deps.cancelFrame,
    });
  } catch {
    // Balão é acessório: sem ele a seleção ainda é traduzida.
    balloon = null;
  }

  let disposed = false;

  return {
    translateSelection() {
      runner.translateSelection();
      const state = runner.getState();
      if (state.status === 'refused') return { status: 'refused', reason: state.reason };
      return { status: 'started' };
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      // Balão primeiro: solta o ouvinte antes de o runner parar de emitir.
      try {
        balloon?.dispose();
      } catch {
        // Falha ao soltar o balão não pode impedir soltar o runner.
      }
      balloon = null;
      runner.dispose();
    },
  };
}

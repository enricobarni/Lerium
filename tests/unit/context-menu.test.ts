import { describe, expect, it, vi } from 'vitest';
import {
  ACTION_DEFAULT_TITLE,
  CONTEXT_MENU_ITEMS,
  MENU_ID_PAGE,
  MENU_ID_SELECTION,
  createContextMenuClickHandler,
  installContextMenus,
  type ContextMenuClickDeps,
} from '../../src/background/context-menu';
import type { PageCommandName, PageInjectResponse } from '../../src/shared/page-control';
import {
  COMMAND_FAILED_MESSAGE,
  INVALID_CONFIG_MESSAGE,
  PERMISSION_REQUIRED_MESSAGE,
  PREPARE_FAILED_MESSAGE,
  SELECTION_FRAME_MESSAGE,
  UNSUPPORTED_MESSAGE,
} from '../../src/shared/page-status-text';

const TAB = { id: 7 };
const INJECTED: PageInjectResponse = { ok: true, documentId: 'DOC-1' };

/** Resposta de `page:command` no formato real (estado mínimo válido). */
const stateResponse = (status: string) => ({
  ok: true,
  state: {
    status,
    view: 'original',
    total: 0,
    done: 0,
    failed: 0,
    skipped: 0,
  },
});

interface Options {
  inject?: () => Promise<PageInjectResponse>;
  /** Resposta por comando; padrão: `get-state` idle e `ok` genérico. */
  respond?: (command: PageCommandName) => unknown;
}

function setup(options: Options = {}) {
  const calls: PageCommandName[] = [];
  const deps = {
    inject: vi.fn(options.inject ?? (async () => INJECTED)),
    sendCommand: vi.fn(async (_tabId: number, command: PageCommandName) => {
      calls.push(command);
      if (options.respond) return options.respond(command);
      return command === 'get-state'
        ? stateResponse('idle')
        : { ...stateResponse('translating'), selection: { status: 'started' } };
    }),
    showFeedback: vi.fn(),
    clearFeedback: vi.fn(),
  } satisfies ContextMenuClickDeps;
  return { deps, calls, click: createContextMenuClickHandler(deps) };
}

describe('CONTEXT_MENU_ITEMS', () => {
  it('são exatamente dois, com texto fixo e sem %s (o texto selecionado não vai ao menu)', () => {
    expect(CONTEXT_MENU_ITEMS.map((item) => item.id)).toEqual([MENU_ID_SELECTION, MENU_ID_PAGE]);
    expect(CONTEXT_MENU_ITEMS[0]).toMatchObject({
      title: 'Traduzir seleção',
      contexts: ['selection'],
    });
    expect(CONTEXT_MENU_ITEMS[1]).toMatchObject({ title: 'Traduzir página', contexts: ['page'] });
    for (const item of CONTEXT_MENU_ITEMS) expect(item.title).not.toContain('%s');
  });

  it('não restringem por documentUrlPatterns (o filtro de URL é do injetor)', () => {
    for (const item of CONTEXT_MENU_ITEMS) expect(item).not.toHaveProperty('documentUrlPatterns');
  });
});

describe('ACTION_DEFAULT_TITLE', () => {
  it('é igual ao default_title do manifesto', async () => {
    const { readFileSync } = await import('node:fs');
    const manifest = JSON.parse(readFileSync('public/manifest.json', 'utf8')) as {
      action: { default_title: string };
    };
    expect(ACTION_DEFAULT_TITLE).toBe(manifest.action.default_title);
  });
});

describe('installContextMenus', () => {
  it('remove tudo antes de criar, para ser idempotente', async () => {
    const order: string[] = [];
    await installContextMenus({
      removeAll: async () => {
        order.push('removeAll');
      },
      create: (item) => {
        order.push(`create:${item.id}`);
      },
    });
    expect(order).toEqual(['removeAll', `create:${MENU_ID_SELECTION}`, `create:${MENU_ID_PAGE}`]);
  });

  it('não lança se a remoção falhar, e ainda assim cria os itens', async () => {
    const create = vi.fn();
    await expect(
      installContextMenus({
        removeAll: async () => {
          throw new Error('x');
        },
        create,
      }),
    ).resolves.toBeUndefined();
    expect(create).toHaveBeenCalledTimes(2);
  });
});

describe('clique em "Traduzir seleção"', () => {
  it('injeta e envia translate-selection; não mexe na página nem mostra erro', async () => {
    const { deps, calls, click } = setup();
    await click({ menuItemId: MENU_ID_SELECTION, frameId: 0 }, TAB);
    expect(deps.inject).toHaveBeenCalledWith(7);
    expect(calls).toEqual(['translate-selection']);
    expect(deps.showFeedback).not.toHaveBeenCalled();
  });

  it('limpa o aviso anterior da aba antes de agir', async () => {
    const { deps, click } = setup();
    await click({ menuItemId: MENU_ID_SELECTION, frameId: 0 }, TAB);
    expect(deps.clearFeedback).toHaveBeenCalledWith(7);
  });

  it('seleção dentro de um iframe é recusada com aviso, sem injetar', async () => {
    const { deps, calls, click } = setup();
    await click({ menuItemId: MENU_ID_SELECTION, frameId: 3 }, TAB);
    expect(deps.inject).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
    expect(deps.showFeedback).toHaveBeenCalledWith(7, SELECTION_FRAME_MESSAGE);
  });

  it('falha de injeção vira aviso com o texto do erro', async () => {
    const cases: Array<[PageInjectResponse, string]> = [
      [{ ok: false, error: 'page_unsupported' }, UNSUPPORTED_MESSAGE],
      [{ ok: false, error: 'permission_required' }, PERMISSION_REQUIRED_MESSAGE],
      [{ ok: false, error: 'settings_unavailable' }, INVALID_CONFIG_MESSAGE],
      [{ ok: false, error: 'injection_failed' }, PREPARE_FAILED_MESSAGE],
      [{ ok: false, error: 'invalid_request' }, PREPARE_FAILED_MESSAGE],
    ];
    for (const [response, message] of cases) {
      const { deps, calls, click } = setup({ inject: async () => response });
      await click({ menuItemId: MENU_ID_SELECTION, frameId: 0 }, TAB);
      expect(calls).toEqual([]);
      expect(deps.showFeedback).toHaveBeenCalledWith(7, message);
    }
  });

  it('injeção que rejeita ou devolve lixo vira aviso de preparo', async () => {
    for (const inject of [
      async () => {
        throw new Error('x');
      },
      async () => ({ nope: true }) as unknown as PageInjectResponse,
    ]) {
      const { deps, click } = setup({ inject });
      await expect(
        click({ menuItemId: MENU_ID_SELECTION, frameId: 0 }, TAB),
      ).resolves.toBeUndefined();
      expect(deps.showFeedback).toHaveBeenCalledWith(7, PREPARE_FAILED_MESSAGE);
    }
  });

  it('content script ausente ou antigo (comando rejeitado) vira aviso de recarregar', async () => {
    const rejecting = setup({
      respond: () => {
        throw new Error('Could not establish connection');
      },
    });
    await rejecting.click({ menuItemId: MENU_ID_SELECTION, frameId: 0 }, TAB);
    expect(rejecting.deps.showFeedback).toHaveBeenCalledWith(7, COMMAND_FAILED_MESSAGE);

    const old = setup({ respond: () => ({ ok: false, error: 'invalid_request' }) });
    await old.click({ menuItemId: MENU_ID_SELECTION, frameId: 0 }, TAB);
    expect(old.deps.showFeedback).toHaveBeenCalledWith(7, COMMAND_FAILED_MESSAGE);

    const garbage = setup({ respond: () => 'oi' });
    await garbage.click({ menuItemId: MENU_ID_SELECTION, frameId: 0 }, TAB);
    expect(garbage.deps.showFeedback).toHaveBeenCalledWith(7, COMMAND_FAILED_MESSAGE);
  });

  it('seleção recusada pelo content (balão já avisa) não gera aviso na ação', async () => {
    const { deps, click } = setup({
      respond: () => ({
        ...stateResponse('idle'),
        selection: { status: 'refused', reason: 'empty' },
      }),
    });
    await click({ menuItemId: MENU_ID_SELECTION, frameId: 0 }, TAB);
    expect(deps.showFeedback).not.toHaveBeenCalled();
  });
});

describe('clique em "Traduzir página"', () => {
  it('página parada: consulta o estado e então inicia', async () => {
    const { deps, calls, click } = setup();
    await click({ menuItemId: MENU_ID_PAGE, frameId: 0 }, TAB);
    expect(calls).toEqual(['get-state', 'start']);
    expect(deps.showFeedback).not.toHaveBeenCalled();
  });

  it('cancelada ou com erro: retoma em vez de refazer do zero', async () => {
    for (const status of ['cancelled', 'error']) {
      const { calls, click } = setup({ respond: () => stateResponse(status) });
      await click({ menuItemId: MENU_ID_PAGE, frameId: 0 }, TAB);
      expect(calls).toEqual(['get-state', 'resume']);
    }
  });

  it('traduzindo ou já traduzida: não reinicia nada', async () => {
    for (const status of ['translating', 'translated']) {
      const { calls, deps, click } = setup({ respond: () => stateResponse(status) });
      await click({ menuItemId: MENU_ID_PAGE, frameId: 0 }, TAB);
      expect(calls).toEqual(['get-state']);
      expect(deps.showFeedback).not.toHaveBeenCalled();
    }
  });

  it('o clique no menu de um iframe ainda traduz a página principal', async () => {
    const { calls, click } = setup();
    await click({ menuItemId: MENU_ID_PAGE, frameId: 5 }, TAB);
    expect(calls).toEqual(['get-state', 'start']);
  });

  it('falha ao consultar o estado vira aviso e não envia start', async () => {
    const { calls, deps, click } = setup({
      respond: () => ({ ok: false, error: 'invalid_request' }),
    });
    await click({ menuItemId: MENU_ID_PAGE, frameId: 0 }, TAB);
    expect(calls).toEqual(['get-state']);
    expect(deps.showFeedback).toHaveBeenCalledWith(7, COMMAND_FAILED_MESSAGE);
  });
});

describe('cliques inválidos', () => {
  it('item desconhecido, aba ausente ou id inválido não fazem nada', async () => {
    const { deps, calls, click } = setup();
    await click({ menuItemId: 'outro' }, TAB);
    await click({ menuItemId: MENU_ID_PAGE }, undefined);
    await click({ menuItemId: MENU_ID_PAGE }, {});
    await click({ menuItemId: MENU_ID_PAGE }, { id: -1 });
    await click({ menuItemId: MENU_ID_PAGE }, { id: 1.5 });
    await click({ menuItemId: 5 }, TAB);
    expect(deps.inject).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
    expect(deps.showFeedback).not.toHaveBeenCalled();
  });

  it('não escreve no console', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => undefined),
    );
    const { click } = setup({
      respond: () => {
        throw new Error('x');
      },
    });
    await click({ menuItemId: MENU_ID_PAGE, frameId: 0 }, TAB);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});

import { describe, expect, it } from 'vitest';
import {
  describeSelection,
  type SelectionViewErrorCode as SelectionErrorCode,
  type SelectionViewRefusalReason as SelectionRefusalReason,
  SELECTION_ERROR_MESSAGES,
  SELECTION_REFUSAL_MESSAGES,
} from '../../src/content/selection-view';
import { STATE_ERROR_MESSAGES } from '../../src/shared/page-status-text';

const ERROR_CODES: SelectionErrorCode[] = [
  'invalid_config',
  'model_missing',
  'forbidden',
  'network',
  'settings_unavailable',
  'busy',
  'timeout',
  'translation_failed',
  'interrupted',
  'implausible_output',
];
const REASONS: SelectionRefusalReason[] = ['empty', 'editable', 'excluded', 'too_long'];

describe('describeSelection', () => {
  it('idle fica oculto (null)', () => {
    expect(describeSelection({ status: 'idle' })).toBeNull();
  });

  it('translating mostra o texto fixo e fica ocupado', () => {
    const view = describeSelection({ status: 'translating' });
    expect(view?.title).toBe('Traduzindo a seleção…');
    expect(view?.busy).toBe(true);
    expect(view?.tone).toBe('info');
    expect(view?.result).toBeUndefined();
  });

  it('done leva o texto como resultado e anuncia sem repeti-lo', () => {
    const text = 'Era uma vez um reino distante.';
    const view = describeSelection({ status: 'done', text, targetLanguage: 'pt-BR' });
    expect(view?.body).toBe(text);
    expect(view?.result).toEqual({ text, lang: 'pt-BR' });
    expect(view?.announce).not.toContain(text);
    expect(view?.busy).toBe(false);
    expect(view?.tone).toBe('success');
  });

  it('done sem idioma não traz a chave lang', () => {
    const view = describeSelection({ status: 'done', text: 'x' });
    expect(view?.result).toEqual({ text: 'x' });
    expect(view?.result && 'lang' in view.result).toBe(false);
  });

  it.each(ERROR_CODES)('erro %s tem texto fixo não vazio', (error) => {
    const view = describeSelection({ status: 'error', error });
    expect(view?.tone).toBe('error');
    expect(view?.body.length).toBeGreaterThan(0);
    expect(view?.body).toBe(SELECTION_ERROR_MESSAGES[error]);
    expect(view?.result).toBeUndefined();
    expect(view?.announce).toContain(view?.body);
  });

  it('reaproveita os textos do job de página quando existem', () => {
    for (const code of ['network', 'forbidden', 'model_missing', 'invalid_config'] as const) {
      expect(SELECTION_ERROR_MESSAGES[code]).toBe(STATE_ERROR_MESSAGES[code]);
    }
  });

  it.each(REASONS)('recusa %s tem texto fixo não vazio', (reason) => {
    const view = describeSelection({ status: 'refused', reason });
    expect(view?.tone).toBe('warning');
    expect(view?.body).toBe(SELECTION_REFUSAL_MESSAGES[reason]);
    expect(view?.body.length).toBeGreaterThan(0);
  });

  it('textos de recusa pedidos', () => {
    expect(SELECTION_REFUSAL_MESSAGES.empty).toBe(
      'Selecione um trecho de texto na página e tente de novo.',
    );
    expect(SELECTION_REFUSAL_MESSAGES.too_long).toContain('6000');
  });

  it('os textos de erro e recusa cobrem exatamente os códigos conhecidos', () => {
    expect(Object.keys(SELECTION_ERROR_MESSAGES).sort()).toEqual([...ERROR_CODES].sort());
    expect(Object.keys(SELECTION_REFUSAL_MESSAGES).sort()).toEqual([...REASONS].sort());
  });

  it('textos fixos nunca contêm texto vindo do estado', () => {
    const hostile = '<img src=x onerror=alert(1)> SEGREDO-DA-PAGINA';
    const views = [
      describeSelection({ status: 'translating' }),
      // Um código fora do conjunto (dado corrompido) não pode vazar nada.
      ...ERROR_CODES.map((error) => describeSelection({ status: 'error', error })),
      ...REASONS.map((reason) => describeSelection({ status: 'refused', reason })),
    ];
    for (const view of views) {
      expect(view?.body).not.toContain('SEGREDO');
      expect(view?.announce).not.toContain('SEGREDO');
    }
    const done = describeSelection({ status: 'done', text: hostile });
    expect(done?.announce).not.toContain('SEGREDO');
    expect(done?.title).not.toContain('SEGREDO');
  });
});

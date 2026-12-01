import { describe, expect, it } from 'vitest';
import {
  PAGE_JOB_PORT_NAME,
  SELECTION_JOB_PORT_NAME,
  parseWorkerToContent,
} from '../../src/shared/page-messages';

const JOB = '3f2b8c1e-9a4d-4e7f-8b21-0c5d6e7f8a9b';
const UNIT = 'seg-0#text@7';
const ok = { type: 'job:result', jobId: JOB, unitId: UNIT, ok: true, text: 'Oi' };

describe('mensagens da seleção', () => {
  it('a Port de seleção tem nome próprio, distinto do da página', () => {
    expect(SELECTION_JOB_PORT_NAME).toBe('lerium:selection-job');
    expect(SELECTION_JOB_PORT_NAME).not.toBe(PAGE_JOB_PORT_NAME);
  });

  it('aceita targetLanguage de idioma suportado no resultado ok', () => {
    expect(parseWorkerToContent({ ...ok, targetLanguage: 'pt-BR' })).toEqual({
      ...ok,
      targetLanguage: 'pt-BR',
    });
  });

  it('resultado ok sem targetLanguage continua válido e sem o campo', () => {
    const parsed = parseWorkerToContent(ok);
    expect(parsed).toEqual(ok);
    expect(parsed).not.toHaveProperty('targetLanguage');
  });

  it.each(['xx-YY', '', 'PT-BR', 42, null, {}])(
    'targetLanguage inválido (%j) rejeita a mensagem inteira',
    (targetLanguage) => {
      expect(parseWorkerToContent({ ...ok, targetLanguage })).toBeNull();
    },
  );

  it('resultado de erro ignora targetLanguage (campo só existe no ok)', () => {
    const failed = {
      type: 'job:result',
      jobId: JOB,
      unitId: UNIT,
      ok: false,
      error: 'timeout',
      retryable: true,
    };
    expect(parseWorkerToContent({ ...failed, targetLanguage: 'pt-BR' })).toEqual(failed);
  });
});

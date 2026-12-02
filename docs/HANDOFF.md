# Passagem de contexto — Lerium

> **Leia este arquivo primeiro ao abrir uma sessão nova.** Ele resume onde o
> projeto está, como o trabalho é conduzido e o que fazer em seguida. Os
> detalhes ficam nos documentos de referência; aqui há os ponteiros.
>
> Atualizado em 01/12/2026, com `main` em `803a743` (merge do PR #31, release 0.3.0).

## 1. Onde paramos (resumo de 30 segundos)

- **Fases 0 a 5 concluídas.** Versões `0.1.0` (tag em `ab06507`), `0.2.0`
  (tag em `1ed9d20`) e `0.3.0` (tag em `803a743`, release publicado)
  publicadas pelo responsável.
- **Fase 5** (PRs #24–#28): fila com prioridade, prioridade por viewport ao
  rolar, interrupção de tradução fora da tela, prioridade por trecho em
  capítulos com `<br>` e indicador de progresso na página. **Gate medido em
  01/12/2026 e registrado com ressalvas** (seção 4.1 e
  [PROGRESS.md](PROGRESS.md#fase-5--gate-docsphase-5-gate)); PRs #30 e #31.
- **Fase 6 planejada, com decisões aceitas e parte do código pronto**
  (01/12/2026): ver a seção 4.3 e
  [PROGRESS.md](PROGRESS.md#fase-6--planejamento-docsphase-6-decisions).
  **Mesclados** (PRs #32 a #34): ADR-005 aceita (balão na página), ADR-020
  aceita, o indicador que reabre no erro e o `resume` (Continuar e Tentar de
  novo). **Pronta localmente:** `feat/selection-translation` (Traduzir
  seleção pelo popup, com balão), revisada por verifier, reviewer e security.
  A seleção foi mesclada (PR #35). **Menu de contexto** pronto em
  `feat/context-menus` (ADR-021 aceita, permissão `contextMenus`). Falta o
  Gate da Fase 6.
- **Estado do repositório:** `main` em `27cf8fb`; sem worktrees de agentes;
  na branch do menu: 2420 testes (56 arquivos), lint, typecheck e build
  com código 0; E2E só no CI.
- **Combinado na sessão de 01/12/2026:** medir o Gate, publicar a `0.3.0`
  (merge, tag e release feitos pelo responsável), planejar a Fase 6 e
  implementá-la até a seleção. Push e PR de cada branch da Fase 6 estão
  autorizados; o merge é do responsável. A próxima sessão começa pelo item 4
  da seção 4.3.

## 2. O produto

Extensão Chrome MV3 que traduz páginas com um modelo local no Ollama
(`translategemma:4b`), interface em PT-BR, sem servidor, sem nuvem, sem
coletar texto. Hoje: clique no ícone → **Traduzir página** → o texto visível
é traduzido primeiro, com indicador na página; **Mostrar original** restaura
o HTML byte a byte.

Documentos de referência (o plano prevalece em conflito):

| Documento                          | Para quê                                                                 |
| ---------------------------------- | ------------------------------------------------------------------------ |
| [PLAN.md](PLAN.md)                 | Contrato: requisitos RF01–RF07, roadmap por fases, regras de Git         |
| [SCOPE.md](SCOPE.md)               | Escopo do MVP, licença da referência (não confirmada)                    |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Camadas e fluxo MV3                                                      |
| [DECISIONS.md](DECISIONS.md)       | ADR-001 a ADR-021 (004 parcial e 021 ainda propostas)                    |
| [TEST_PLAN.md](TEST_PLAN.md)       | Estratégia, smoke manual, roteiros de medição                            |
| [PROGRESS.md](PROGRESS.md)         | Histórico real de cada branch, com hashes e validações                   |
| [../CHANGELOG.md](../CHANGELOG.md) | Mudanças por versão (`[0.3.0]` tem a Fase 5; `[Não lançado]` está vazio) |
| [../AGENTS.md](../AGENTS.md)       | Regras para agentes (resumo do plano)                                    |

## 3. Arquitetura em uma página

```text
popup (src/popup) ──page:inject──▶ service worker (src/background)
     │                               │ injeta content.js (activeTab + scripting)
     │                               │ único cliente HTTP do Ollama (ADR-009)
     └──page:command──▶ content script (src/content)
                             │ Port por job "lerium:page-job" (ADR-010)
                             ▼
  coleta (ADR-012) → segmenta (ADR-013) → fila com prioridade (ADR-015/016/018)
  → unidade enviada ao SW → resposta aplicada via node.data (ADR-014)
  → estado do job → popup e indicador na página (ADR-019)
```

- **`src/core`**: lógica pura (parser NDJSON, cliente Ollama, prompt
  versionado, provider, fila `translation-scheduler`, limites de texto).
- **`src/background`**: roteador de mensagens, injeção, job por Port,
  semáforo global FIFO entre abas (`translation-gate`).
- **`src/content`**: coletor, segmentador, aplicador, executor do job
  (`job-runner`), observadores de visibilidade (`visibility-watcher`,
  `segment-zone-tracker`, `zone-rect`), indicador (`progress-overlay`,
  `progress-view`), ligação (`controller`, `index`).
- **`src/popup`, `src/options`, `src/storage`, `src/shared`**: interface,
  configurações (`chrome.storage`), mensagens e textos compartilhados.
- **Manifesto**: `activeTab`, `scripting`, `storage`; host só loopback
  `:11434`; Chrome mínimo 114 (ADR-002). O build (`scripts/verify-dist.mjs`)
  barra permissões fora da lista, sourcemaps, APIs perigosas e shadow root
  aberto.

Números que regem o comportamento:

| Constante                     | Valor | Onde                                  | Por quê                                                                  |
| ----------------------------- | ----- | ------------------------------------- | ------------------------------------------------------------------------ |
| `MAX_UNITS_IN_FLIGHT`         | 1     | `src/shared/page-messages.ts`         | 4 simultâneas só ganharam 4,3% no CPU do responsável (ADR-015)           |
| `PREEMPT_DEBOUNCE_MS`         | 500   | `src/content/job-runner.ts`           | Interrompe a unidade fora da tela se o visível espera ≥ 500 ms (ADR-017) |
| `MAX_ZONE_MEASURES_PER_FRAME` | 64    | `src/content/segment-zone-tracker.ts` | Teto de medições por quadro em blocos com `<br>` (ADR-018)               |
| `AUTO_HIDE_MS`                | 5000  | `src/content/progress-overlay.ts`     | Indicador some 5 s depois do sucesso (ADR-019)                           |
| `MAX_SEGMENT_CHARS`           | 6000  | `src/core/text-limits.ts`             | Teto por segmento                                                        |

Medido no hardware do responsável (i5-13420H, só CPU): 3–8 s por parágrafo;
`firstVisibleMs` 2–4 s e `visibleLatency` 3–5 s no Chrome real.

## 4. Próximos passos, em ordem

### 4.1 Gate da Fase 5: medido em 01/12/2026, com ressalvas abertas

Resultado completo em [PROGRESS.md](PROGRESS.md#fase-5--gate-docsphase-5-gate)
e [TEST_PLAN.md](TEST_PLAN.md) (“Resultado do Gate da Fase 5”). Passaram:
tarefas longas (0 em três rodadas), memória estável depois de terminar,
nenhuma pausa perceptível, prioridade por trecho em capítulo com `<br>` e o
comportamento visual do indicador. **Ficaram em aberto**, como ressalvas, e
dependem do ambiente do responsável:

1. **Indicador com Dark Reader (modo filtro), tema escuro do sistema e leitor
   de tela.**
2. **Memória do processo do modelo no Ollama:** as capturas não mostraram o
   processo que segura o modelo; refazer pela aba Detalhes do Gerenciador do
   Windows (ou `ollama ps`), durante a tradução.
3. **Indicador no erro** (fica até “Fechar”): só o E2E cobre; exige fechar o
   Ollama, o que o agente não faz.

### 4.2 A versão 0.3.0: concluída

PRs #30 e #31 mesclados, tag anotada `v0.3.0` em `803a743` e release
publicados pelo responsável em 01/12/2026. As branches locais integradas
foram apagadas (com autorização, depois de `git cherry` em 0).

### 4.3 Fase 6 — Seleção, contexto e controles (planejada, decisões aceitas)

Do PLAN.md: tradução de seleção pelo popup, menus de contexto (seleção e
página), alternar tradução/original, parar, retomar, nova tentativa no erro,
estado real e feedback claro, ações com o popup fechado. Gate: todas as
entradas usam o mesmo motor; desativar interrompe alterações tardias;
original sempre recuperável.

Plano e decisões D1 a D12 em
[PROGRESS.md](PROGRESS.md#fase-6--planejamento-docsphase-6-decisions); as
decisões em [DECISIONS.md](DECISIONS.md) (ADR-005, ADR-020 e ADR-021).
Resumo: **balão na página** para a seleção (popup e menu), lida pelo content
script e traduzida pelo **mesmo motor** por uma Port própria; **`resume`**
(Continuar e Tentar de novo, sem retraduzir o já aplicado); o indicador
**reabre no erro** depois de "Fechar"; **menus de contexto com a permissão
nova `contextMenus`**.

Ordem das branches (uma tarefa coesa cada; revisão em todas, e security na de
seleção e na de menu):

1. `docs/phase-6-decisions` (este registro).
2. ~~`fix/overlay-error-after-close`~~ (PR #33) e ~~`feat/translation-toggle`~~
   (`resume`): feitas, em sequência e **empilhadas** (#32, #33 e a do
   `resume`). O trabalho foi serial, com um escritor por vez: trabalho
   paralelo em worktrees exige autorização específica do responsável, que não
   foi dada nesta fase.
3. ~~`feat/selection-translation`~~: feita, em quatro tarefas pequenas
   (Port de seleção no serviço, `selection-runner`, balão, ligação ao
   comando `translate-selection` e botão no popup), com 5 commits de
   correção depois de duas rodadas de revisão. Limitações aceitas e o que só o Chrome real
   confirma: ADR-005, adendo "Ajustes da implementação e limitações
   conhecidas". Falta o smoke no Chrome real.
4. ~~`feat/context-menus`~~: feita (ADR-021 aceita). A documentação do
   Chrome confirmou que o clique no menu concede `activeTab`, que
   `contextMenus` não gera aviso e que `documentUrlPatterns` só filtra.
   Falta o smoke no Chrome real (ver "Ainda não confirmado" na ADR-021).
5. `test/phase-6-gate`; a `0.4.0` é decisão do responsável (D10).

Fora da Fase 6: cache de trechos, SPA, domínios excluídos, opção para desligar
o indicador, botão "Copiar", botões na pílula. Depois vêm a Fase 7 (SPA, jobs
antigos, domínios excluídos, revisão de segurança) e a Fase 8 (validação real
e entrega do MVP).

## 5. Pendências registradas

| Pendência                                                                                                                                    | Origem                | Destino                                                                                                      |
| -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------ |
| Indicador com Dark Reader, tema escuro e leitor de tela; memória do modelo no Ollama; indicador no erro                                      | Gate da Fase 5        | Seção 4.1 (ressalvas abertas)                                                                                |
| Depois de “Fechar”, o indicador ignora tudo até um novo início, inclusive um erro posterior (`progress-overlay.ts:513`)                      | Gate da Fase 5        | Corrigido em `fix/overlay-error-after-close` (ADR-020); falta conferir no Chrome real com um erro verdadeiro |
| Cache de segmentos repetidos (“não retraduzir o inalterado”, do plano)                                                                       | Fase 5                | Adiado para as Fases 6/7, aprovado pelo responsável                                                          |
| Interrupção com duas abas traduzindo: o semáforo é global, a interrupção só olha a própria aba                                               | ADR-017               | Limitação aceita; rever na Fase 7                                                                            |
| Opção para desligar o indicador                                                                                                              | ADR-019               | P1                                                                                                           |
| ADR-004 (identidade de job/documento) com decisão só parcial                                                                                 | Fase 0                | Fase 7                                                                                                       |
| Menu de contexto no Chrome real: `sender.url` do service worker aceito pelo content script, tooltip do ícone após o aviso, seleção em iframe | ADR-021               | Smoke manual                                                                                                 |
| Balão da seleção: a seleção sobrevive ao clicar nele? Dark Reader, tema escuro e leitor de tela                                              | ADR-005               | Smoke manual no Chrome real, na branch de seleção                                                            |
| `ARCHITECTURE.md` e `SCOPE.md` ainda listam como abertas decisões já tomadas (ADR-002, ADR-003, CORS)                                        | Revisão de 01/12/2026 | Corrigir quando alguém tocar nesses arquivos                                                                 |
| Licença da extensão de referência não confirmada                                                                                             | SCOPE.md              | Só comportamento observável; nunca copiar código                                                             |
| Um E2E de cancelamento levou 29,4 s uma vez, perto do limite                                                                                 | Fase 5                | Observar; não se repetiu                                                                                     |

## 6. Como o trabalho é conduzido

### Fluxo por tarefa

1. **Architect planeja** (impacto, riscos, etapas, critérios de aceite).
2. O orquestrador consolida e separa o que é paralelo do que é sequencial.
3. Agentes especializados executam. Trabalho paralelo vai para **worktrees
   isoladas** e entra na branch por `cherry-pick`; nunca dois agentes no
   mesmo checkout.
4. **Reviewer** revisa o diff (security quando há permissões, DOM ou dados);
   achados são aplicados ou registrados com motivo.
5. **Testing** cobre o comportamento; o E2E roda **3 vezes** antes do PR.
6. Falha inesperada → **debugger** com causa raiz e evidência antes de
   corrigir; nunca afrouxar asserção sem causa demonstrada.
7. Docs (ADR, PROGRESS, TEST_PLAN, CHANGELOG) no último commit da branch.
8. Push da branch, PR com o checklist do PLAN §5.3, esperar o CI.
9. **O responsável faz o merge**, cria tags e releases. Depois o agente
   atualiza `main` e limpa branches e worktrees com autorização.

### Regras do responsável (permanentes)

- Commits em Conventional Commits, PT-BR, assunto ≤ 72 caracteres, sem linhas
  de atribuição; `git diff --check` antes de cada commit.
- Sem commit em `main`; uma branch curta por tarefa (`tipo/descricao`).
- Sem merge, tag, release ou deploy pelo agente. Push de branch de trabalho e
  abertura de PR são o fluxo aceito.
- Sem `rm`, `git reset`, `git clean`, `git stash` ou outra ação destrutiva sem
  autorização explícita. Limpeza de worktrees e branches já integradas é
  autorizada caso a caso, depois de conferir com `git cherry` que nada se
  perde.
- Explicar antes de instalar dependências; só dependências gratuitas.
- **Nunca** fechar o Ollama do responsável nem mudar o `OLLAMA_ORIGINS` dele.
- Nunca registrar texto de página em log; nunca inventar hashes ou resultados.
- Navegação web: skill `/browse`; **nunca** as ferramentas
  `mcp__claude-in-chrome__*`. Exceção única e já usada: em 01/12/2026 o
  responsável autorizou essas ferramentas só para as medições do Gate da
  Fase 5. A regra continua valendo; qualquer novo uso pede nova autorização.
- O responsável está aprendendo: explicar o raciocínio de cada decisão.

### Ambiente

- Windows 11, Git Bash e PowerShell; Node pela `.nvmrc`.
- Ollama do responsável em `127.0.0.1:11434`. Se ele estiver aberto, o E2E
  local falha (o mock usa a mesma porta): avisar e confiar no CI, **sem**
  fechar o Ollama.
- Testes com o modelo real: `npm run test:manual` com
  `LERIUM_MANUAL_OLLAMA=1`; o experimento de concorrência usa uma instância
  isolada na porta **11998** (instruções em
  `tests/manual/concurrency.manual.test.ts`).

### Comandos

| Comando               | O que faz                                                      |
| --------------------- | -------------------------------------------------------------- |
| `npm run lint`        | ESLint + Prettier                                              |
| `npm run typecheck`   | `tsc` nos quatro tsconfig                                      |
| `npm test`            | Vitest (unitários em node, integração em jsdom)                |
| `npm run build`       | Vite (páginas + `content.js` IIFE) + `scripts/verify-dist.mjs` |
| `npm run test:e2e`    | Playwright + Chromium com mock do Ollama                       |
| `npm run test:manual` | Modelo real, opt-in                                            |

## 7. Lições aprendidas (evitam retrabalho)

- **`comando | tail` esconde o código de saída.** Use `set -o pipefail` ou
  rode o comando sozinho e confira `$?`. Já gerou um commit com lint falhando.
- **Scripts inline pela camada de ferramentas podem transformar a sequência
  barra invertida + `n` numa quebra de linha real.** Em Python, use
  `chr(10)`/`chr(92)`; ou heredoc com delimitador entre aspas. Comandos muito
  longos também falham: escreva arquivos grandes em partes.
- **`git checkout <commit> -- <arquivo>` em laço já deixou o HEAD
  destacado**; confira a branch depois de operações assim.
- **`test.fail()` passa com qualquer falha**: confira qual asserção falhou.
- **Resultado na fronteira → mais amostras**, nunca mudar a regra (o
  experimento de concorrência caiu de −15,4% para −4,3% com 5 rodadas).
- **Aba em segundo plano no Playwright tem quadros limitados a ~1/s**:
  testes que dependem de `requestAnimationFrame` precisam de
  `page.bringToFront()` na fixture (ADR-019, PR #28).
- **jsdom não tem Popover API nem layout real**: posição, top layer e CSP só
  se provam no E2E.
- **No console do popup, `tabs.query({ lastFocusedWindow: true })` volta
  vazio** com o DevTools aberto; use `windowType: 'normal'` (TEST_PLAN).
- **O indicador dura 5 s e vive em shadow root fechado:** a página não lê o
  conteúdo dele e uma captura de tela pode perder a janela; segure o ponteiro
  sobre a pílula (pausa o timer) antes de capturar. A ação de espera da
  automação aceita no máximo 10 s.
- **O limite de uso pode interromper agentes no meio**: ao retomar, conferir
  `git status` e `git log` de cada checkout e worktree antes de relançar.

## 8. Linha do tempo (PRs)

| Fase               | PRs     | Entrega                                                                                           |
| ------------------ | ------- | ------------------------------------------------------------------------------------------------- |
| 0                  | #1–#4   | Escopo, arquitetura, guia de agentes, licença MIT                                                 |
| 1                  | #5–#8   | Configuração do Claude Code, fundação TS/Vite/MV3, CI, popup e opções                             |
| 2                  | #9–#12  | Configurações, descoberta do Ollama, versão 0.1.0                                                 |
| 3                  | #13–#16 | Parser NDJSON, prompt, chat em streaming, provider                                                |
| 4                  | #17–#23 | Coleta, segmentação, aplicação/restauração, protocolo, injeção, tradução pelo popup, versão 0.2.0 |
| 5                  | #24–#28 | Fila com prioridade, viewport, interrupção, blocos com `<br>`, indicador                          |
| 5 (Gate e release) | #29–#31 | Passagem de contexto, Gate medido no Chrome real, versão 0.3.0                                    |
| 6                  | —       | Planejada em 01/12/2026 (ADR-005, 020 e 021); código ainda não iniciado                           |

Detalhes, hashes e validações de cada branch: [PROGRESS.md](PROGRESS.md).

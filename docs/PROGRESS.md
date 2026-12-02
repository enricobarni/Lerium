# Progresso — Lerium

> Registro do que foi **realmente executado**. Hashes, testes e commits listados aqui existem de fato.
> Contrato de execução: [PLAN.md](PLAN.md). Escopo: [SCOPE.md](SCOPE.md).

## Estado atual

- **Fase:** 6 — Seleção, contexto e controles: planejada em 01/12/2026; **controles (`resume`) e indicador mesclados** (PRs #32 a #34); **seleção implementada** em `feat/selection-translation`; falta o menu de contexto e o Gate. A Fase 5 está concluída com ressalvas e publicada na `0.3.0`
- **Tarefa:** `feat/context-menus` pronta localmente (menu de contexto, ADR-021 aceita), revisada por reviewer e security; em seguida o smoke no Chrome real e `test/phase-6-gate`. Retomar por [HANDOFF.md](HANDOFF.md)
- **Repositório:** `main` em `27cf8fb` (merge do PR #35, seleção). Última validação completa de código, na branch do menu: lint, typecheck, build com código 0 e 2420 testes (56 arquivos); E2E só no CI
- **Aceite manual de `feat/viewport-priority`** (31/10/2026): `firstVisibleMs` 2–4 s e `visibleLatency` 3–5 s no Chrome real; pausa ocasional da tela com o popup avançando (ver ADR-016)
- **Fase 4:** concluída — PRs #17–#23 mesclados; Gate cumprido (E2E de ida e volta byte a byte e aceite manual do responsável no Chrome real)
- **Fase 3:** concluída — PRs #13–#16 mesclados; gate cumprido (18/18 execuções com o modelo real); ADR-011 aceita após conferência do model card pelo responsável
- **Versão:** `0.3.0` (Fase 5: o texto que você está lendo é traduzido primeiro; ver [CHANGELOG.md](../CHANGELOG.md)). Tag `v0.3.0` em `803a743` e release publicados pelo responsável em 01/12/2026. Versões anteriores: `0.2.0` (primeira que traduz páginas), tag `v0.2.0` em `1ed9d20`; `0.1.0`, tag `v0.1.0` em `ab06507` (validado: lint, typecheck, 398 testes, build, 8 E2E) e release [Lerium 0.1.0](https://github.com/enricobarni/Lerium/releases/tag/v0.1.0). Próxima: a decisão do responsável é ao fim da Fase 6 (D10)
- **Fase 2:** concluída — PRs #9 e #10 mesclados; aceite manual do responsável no Chrome estável (conexão, modelos listados, Ollama fechado)
- **Fase 0:** concluída (PRs #1–#4)
- **Fase 1:** concluída — PRs #5–#8 mesclados; aceite manual do popup e das opções pelo responsável (teclado, abertura da aba de opções, tema escuro)

## Fase 6 — Planejamento (`docs/phase-6-decisions`)

| Commit | Mensagem |
|---|---|
| (este commit) | `docs: registra o plano e as decisões da fase 6` |

Plano feito pelo architect em 01/12/2026, a partir do código real (somente leitura, sem alterações), e conferido por amostragem pelo coordenador: `start` apaga o já traduzido (`job-runner.ts:912-913`), a permissão aparece em três lugares (`public/manifest.json:32`, `tests/unit/manifest.test.ts:55`, `scripts/verify-dist.mjs:71`), há uma Port de job por aba (`page-job.ts`), o indicador ignora tudo depois de "Fechar" (`progress-overlay.ts:513`) e o popup para de consultar ao fechar (`popup/index.ts:66`). O architect **não teve acesso à documentação do Chrome**; o que depende dela está marcado como não confirmado na ADR-021. O responsável aceitou todas as recomendações do plano.

**Decisões do responsável (01/12/2026):**

| # | Decisão | Resultado |
|---|---|---|
| D1 | UX da seleção (ADR-005) | Balão na página, para popup e menu de contexto |
| D2 | Seleção acima de 6000 caracteres | Recusar com mensagem clara, sem truncar |
| D3 | Seleção em campo editável | Recusar |
| D4 | Posição do balão | Canto fixo, como a pílula |
| D5 | Itens do menu de contexto | 2: "Traduzir seleção" e "Traduzir página" |
| D6 | Botões Parar e Continuar na pílula | Depois; popup e menu cobrem a Fase 6 |
| D7 | "Continuar" pula o já traduzido | Sim, em `cancelled` e `error` (ADR-020) |
| D8 | Erro reabre o indicador depois de "Fechar" | Sim, só na transição para erro (ADR-020) |
| D9 | Permissão `contextMenus` | Aceita em princípio, ADR-021 (vira Aceita em `feat/context-menus`) |
| D10 | Versão `0.4.0` e tag ao fim da Fase 6 | Decidir no fim, com o responsável |
| D11 | Botão "Copiar" no balão | Fora agora (P1) |
| D12 | Prioridade da seleção sobre unidade de página em voo | Medir antes de criar |

**Branches previstas** (cada uma com revisão; a de menu e a de seleção com o agente security):

| Branch | Objetivo | Depende de |
|---|---|---|
| `docs/phase-6-decisions` | ADR-005 aceita, ADR-020, ADR-021 (proposta), plano | |
| `fix/overlay-error-after-close` | Erro reabre o indicador depois de "Fechar" | paralela |
| `feat/translation-toggle` | `resume`: Continuar e Tentar de novo, botões do popup, "popup fechado, o job segue" | paralela |
| `feat/selection-translation` | Port de seleção, `selection-runner`, balão acessível, comando `translate-selection`, botão no popup | partes paralelas; a ligação ao popup espera `feat/translation-toggle` (mesmos `page-control.ts`, `controller.ts`, `popup/*`) |
| `feat/context-menus` | Permissão `contextMenus` nos três lugares, menus, ADR-021 aceita | `feat/selection-translation` |
| `test/phase-6-gate` | Gate da Fase 6 e, se o responsável quiser, `chore/release-0.4.0` | todas |

Conjuntos de escrita que colidem: `feat/translation-toggle` e a ligação da seleção (`src/shared/page-control.ts`, `src/content/controller.ts`, `src/popup/*`, `src/shared/page-status-text.ts`). A seleção usa `page-messages.ts` e `page-job.ts`, que o `resume` não toca. Trabalho paralelo vai em worktrees isoladas, integrado por `cherry-pick` (HANDOFF, seção 6).

**Irreversibilidade:** nenhuma etapa é irreversível hoje. A permissão `contextMenus` passa a pesar só se a extensão for publicada na Chrome Web Store. O ID da extensão não muda e `OLLAMA_ORIGINS` não é tocado.

**Parte que só o Chrome real do responsável exercita:** clique no menu nativo e se ele concede `activeTab`; a seleção sobreviver ao abrir o popup e ao clicar no balão; balão com Dark Reader, tema escuro e leitor de tela; aviso de permissão na atualização.

**Não confirmado** (nem o architect nem o coordenador consultaram a documentação do Chrome): se clicar no item de menu concede `activeTab`; se `contextMenus` gera aviso na instalação; se `documentUrlPatterns` exige permissão de host; se o Playwright consegue acionar o menu nativo; a resposta de um content script antigo a um comando desconhecido; a cobertura atual de testes para "alterações tardias" e "popup fechado".

**Fora da Fase 6:** cache de trechos, SPA e domínios excluídos (Fase 7), permissões opcionais por domínio, detecção automática do idioma de origem, atalho `commands`, opção para desligar o indicador, seleção em vários quadros, mudar `MAX_UNITS_IN_FLIGHT`.

**Validações executadas:** esta branch altera só Markdown; `git diff --check` e lint rodados pelo coordenador (não independentes).

## Fase 6 — `feat/context-menus`

**Classe:** T3 (D3/R3/I3: permissão nova no manifesto). Branch a partir da `main` em `27cf8fb`, depois do merge do PR #35. Autorizado pelo responsável (01/12/2026, noite) a prosseguir sem aprovação enquanto estivesse ausente.

**O que muda.** Dois itens no menu nativo do Chrome: **Traduzir seleção** (contexto `selection`) e **Traduzir página** (contexto `page`). Permissão nova `contextMenus` nos três lugares fixados (`public/manifest.json`, `tests/unit/manifest.test.ts`, `scripts/verify-dist.mjs`). Módulo puro `src/background/context-menu.ts`; ligação em `src/background/index.ts`. Reaproveita o injetor e o content script do popup; nenhum texto da página passa pelo menu.

**Documentação do Chrome conferida** (leitura em developer.chrome.com, autorizada): clique no menu concede `activeTab`; `contextMenus` sem aviso de instalação; `documentUrlPatterns` só filtra. Detalhes na ADR-021, agora Aceita.

**Comportamento.** "Traduzir página" consulta o estado e só inicia (parada) ou retoma (`cancelled`/`error`); traduzindo ou traduzida, não faz nada. Seleção em iframe recusada com aviso. Falhas sem popup: distintivo `!` e título da ação da aba, apagados no próximo clique e a cada carregamento. Um refactor mínimo moveu `PERMISSION_REQUIRED_MESSAGE` para `page-status-text.ts` (texto idêntico, usado também pelo popup).

**Validação (coordenador, `7f88ec8` + correção do título):** lint 0, typecheck 0, 56 arquivos / 2420 testes, build 0 (`verify-dist` ok). Baseline antes da edição: 55 arquivos / 2401 testes verdes. Mutação temporária provou que os testes pegam "iniciar sem consultar o estado" e "aceitar seleção de iframe"; o arquivo foi restaurado e conferido com `cmp`. E2E NOT_RUN local (CI).

**Revisão independente.** Security: nenhum bloqueante, 0 médio, 3 baixos, 4 informativos (aviso de instalação, `sender.url`, `documentId` no envio, aviso com chave desconhecida; os dois primeiros conferidos na documentação ou deixados ao smoke). Reviewer: sem P0/P1; P2 (`setTitle('')` talvez não restaure o tooltip) **corrigido** restaurando `ACTION_DEFAULT_TITLE = 'Lerium'`, com teste de igualdade ao manifesto; P3 (acordar o worker a cada carregamento; ligação do `index.ts` sem teste; clique duplo em Traduzir página) aceitos e registrados na ADR-021. A correção do título foi validada só pelo coordenador (sem nova rodada de reviewer).

**Ciclos:** 1/2 usado no P2 do reviewer.

**Pendências:** smoke no Chrome real (`sender.url` do service worker aceito pelo content script; tooltip depois do aviso; seleção em iframe); `test/phase-6-gate`; decisão da `0.4.0` (D10).

## Fase 6 — `feat/selection-translation`

| Commit | Mensagem |
|---|---|
| `1f36552` | `feat(background): adiciona a Port de seleção ao job de página` |
| `c300a16` | `feat(content): adiciona o leitor da seleção do usuário` |
| `39dfdf1` | `feat(content): adiciona o balão da tradução de seleção` |
| `5f24eec` | `feat(content): liga a seleção ao comando translate-selection` |
| `cb2f413` | `feat(popup): adiciona o botão Traduzir seleção` |
| `0dc0771` | `fix(content): recusa campo editável no meio da seleção` |
| `f104fad` | `fix(popup): mantém o comando pedido se o popup fechar na injeção` |
| `af32cda` | `fix(content): ignora Esc de IME e força user-select no resultado` |
| `e05179b` | `test(content): exige o balão montado no wiring da seleção` |
| `2cd7024` | `fix(content): examina Shadow DOM aberto e ignora input sem texto na seleção` |
| (este commit) | `docs: registra a tradução de seleção da fase 6` |

Terceira branch de código da Fase 6, classe T3 (D3/R2/I3), a partir da `main` em `e33c6b3` (os PRs #32 a #34 já estavam mesclados). Implementa a ADR-005: **Traduzir seleção** pelo popup, com o resultado num balão na página. O menu de contexto **não** faz parte desta branch (branch `feat/context-menus`, com a permissão nova).

**O que foi feito, por tarefa** (um escritor por vez, sem worktrees, porque trabalho paralelo exige autorização específica do responsável):

1. **Serviço** (`page-job.ts`, `page-messages.ts`): Port `lerium:selection-job` atendida pelo mesmo `createPageJobHandler`, com a mesma confiança do remetente, o mesmo semáforo, provider, prompt e limites; o job é indexado por aba **e tipo**, então a seleção não derruba o job da página nem o contrário; o resultado traz `targetLanguage`, opcional e validado, só para o `lang` do balão (valor inválido invalida a mensagem inteira).
2. **Leitor** (`selection-runner.ts`, novo): lê a seleção na hora da chamada; recusa vazia, em campo editável, em elemento excluído pela coleta e acima de 6000 caracteres, sem truncar; uma unidade `sel-0`, `job:ping` a cada 20 s, só a última solicitação vale, resultado tardio descartado, códigos de erro fechados, nenhum log.
3. **Balão** (`selection-balloon.ts` e `selection-view.ts`, novos): shadow root fechado, top layer, só `textContent`, `lang` validado, região com nome e anúncio de estado separado, Fechar e Esc (sem `preventDefault`), foco nunca roubado, canto inferior esquerdo para não sobrepor a pílula.
4. **Ligação** (`selection-wiring.ts` novo, `controller.ts`, `index.ts`, `page-control.ts`; e o popup): comando `translate-selection` com ack (`started` ou `refused` com motivo), tratado só depois da checagem de remetente; botão secundário "Traduzir seleção", visível em todo estado com ações da página (inclusive durante a tradução da página) e oculto em preparando e em página não suportada; `started` fecha o popup, `refused` mostra o motivo sem fechar; resposta sem `selection` é falha de comando.

**Registro de ciclos e processo (honesto):**
- Tarefa 1: ciclo 0. Tarefa 2: **ciclo 1/2** (o lint acusou formatação do arquivo de teste na primeira rodada, corrigida). Tarefas 3, 4a e 4b: ciclo 0.
- **Não houve TDD estrito em três tarefas:** o agente do balão escreveu a implementação antes dos testes (declarado); o da 4a implementou o contrato antes dos testes dele; o da 4b viu os unitários falharem, mas leu só o início da saída. Por isso os testes dessas partes foram tratados com mais desconfiança na revisão, e o reviewer procurou testes que passam sem provar nada: achou e foi corrigido (P2-1).
- O agente da 4a usou **um comando composto não autorizado** (`python3 ... || node -e`) para reescrever um arquivo de teste; declarou. Verifiquei os bytes (0 CR) e o escopo. Briefings seguintes proibiram scripts compostos.
- O agente do popup **mudou o comportamento de `start` e `resume`** além do pedido (não enviar comando se o popup fechasse na injeção). O reviewer apontou (P2-2); reproduzi: os três testes novos falharam mostrando que `start:7` deixava de sair. Revertido, com testes que travam o comportamento original.
- Ajuste do coordenador no balão: o texto de um resultado ficou selecionável (ver ADR-005). A expectativa do teste antigo foi alterada de propósito e uma mutação provou que o teste novo detecta a regressão.

**Revisões independentes (HEAD `cb2f413`):**
- **Verifier** (com `comando; echo "EXIT=$?"` autorizado): lint, typecheck, `npm test` (55 arquivos, 2360/2360) e build com EXIT=0; manifesto, `package*.json`, `scripts/` e `src/core` intactos; `permissions` continua `["activeTab","scripting","storage"]`, sem `contextMenus`, `externally_connectable` nem `web_accessible_resources`; nenhum `innerHTML`, `console.`, `eval(` ou `fetch(` nas linhas adicionadas.
- **Reviewer:** sem P0 nem P1. P2-1 (testes do wiring passavam com zero balões) e P2-2 (mudança em `start` e `resume`), ambos corrigidos; P3: `randomUUID` depois de `connect` (corrigido), Esc de IME (corrigido), `user-select` (corrigido), comentário da captura (corrigido), seleção que atravessa `<pre>` (registrado na ADR-005), `translateSelection()` depois do `dispose` devolve `started` sem efeito (inalcançável na prática). As alterações em testes existentes foram avaliadas, uma a uma, como legítimas.
- **Security:** sem bloqueante, "aprovar com ressalvas". **Achado 1 (médio): a recusa de campo editável olhava só as pontas** (um Ctrl+A atravessando um `contenteditable` levava o texto do campo ao modelo): **corrigido** em `0dc0771`, com 9 testes que falharam antes. Achados 2 a 6 (injeção de prompt por texto invisível, página observa o balão, seleção do resultado, Esc bloqueável, falta de marca) **registrados** na ADR-005 como limitações aceitas.

**Segunda rodada de revisão (sobre os 4 commits de correção, HEAD `e05179b`):** o **verifier** (com `EXIT=` observado) deu lint, typecheck, `npm test` (55 arquivos, 2376/2376) e build com código 0, escopo de 7 arquivos, manifesto intacto, 0 CR e nenhum resíduo de mutação. O **reviewer**, que releu a correção de segurança escrita pelo coordenador, achou **sem P0 nem P1**, com a lógica correta nos cenários que tentou quebrar, e deixou: **P2-a** um campo em **Shadow DOM aberto no meio do intervalo** não era detectado (`querySelectorAll` não entra no shadow); **P2-b** falso positivo para `input` sem texto (`hidden`, `checkbox`, botões); P3: `intersectsNode` opcional falhava aberto em silêncio, sem teste de Ctrl+A com o documento nem de campo na borda, e um timer criado depois do `dispose` no popup (inofensivo, limitado a 10 s, não corrigido). Tudo corrigido em `2cd7024`, exceto o timer.

**Descoberta ao escrever esses testes:** com a âncora e o foco no próprio `document` (Ctrl+A), `elementOf` devolvia `null` e a seleção virava "vazia" antes de chegar ao exame do intervalo; é seguro (recusa), mas a mensagem era enganosa e o ramo do documento, que o reviewer julgou coberto, era inalcançável por esse caminho. `elementOf` agora usa o `<html>`.

**Validações executadas no estado final** (código de saída conferido pelo coordenador, um comando por vez, HEAD `2cd7024`): `npm run lint` (0), `typecheck` (0), `test` (55 arquivos, **2401**/2401; eram 2144 na `main`) e `build` (`verify-dist: ok`, `content.js` com 56541 bytes; era 42250). A verificação independente com `EXIT=` cobre o HEAD `e05179b`; **o commit `2cd7024` foi validado só pelo coordenador** (não houve terceira rodada independente).

**Não executado ou não provado:** `npm run test:e2e` (o Ollama do responsável ocupa a porta 11434; fica para o CI); o `index.ts` do content não tem teste (usa `chrome` e `window`); content script antigo real recebendo `translate-selection` (só simulado); tudo o que depende do Chrome real (lista na ADR-005, "Não confirmado").

**Pendências:** smoke no Chrome real da seleção (seleção sobrevive ao abrir o popup e ao clicar no balão; Ctrl+A atravessando um campo; Dark Reader, tema escuro, leitor de tela); `feat/context-menus` (antes, conferir a documentação do Chrome e explicar o manifesto); `test/phase-6-gate`; decidir a `0.4.0` (D10).

## Fase 6 — `fix/overlay-error-after-close`

| Commit | Mensagem |
|---|---|
| `29591b4` | `fix(content): reabre o indicador na transição para erro após fechar` |
| (este commit) | `docs: registra a correção do indicador depois de fechar` |

Primeira branch de código da Fase 6, classe T1 (D1/R1/I1). Empilhada sobre `docs/phase-6-decisions` (PR #32): o registro dela depende da seção do planejamento. Ordem de merge: #32 e depois esta.

**O que foi feito** (ADR-020, decisão D8): `src/content/progress-overlay.ts` guarda o último `status` e, quando o indicador foi fechado, reabre **só na transição para `error`**. Sucesso e parcial continuam fechados; o mesmo erro repetido não reabre; um novo início continua reabrindo; um erro sem "Fechar" antes continua sem indicador (sem sessão). 11 linhas no código.

**Teste alterado de propósito:** `tests/integration/progress-overlay.test.ts`, "clique confiável esconde sem cancelar…", afirmava que um `error` depois de "Fechar" ficava escondido; essa expectativa era o comportamento que a ADR-020 troca. Foi ajustada (agora cobre sucesso e parcial) e o caso do erro passou a testes próprios. Cinco testes novos: erro reabre com a mensagem do erro; erro depois de sucesso fechado reabre; fechar o erro o esconde e o mesmo erro repetido não reabre; novo início depois de reabrir por erro; erro sem "Fechar" antes segue sem indicador. Os quatro primeiros falharam antes da correção (o indicador não reabria) e o último já passava, como esperado.

**Validações executadas** (código de saída conferido, um comando por vez, pelo coordenador; não independentes): baseline dos 55 testes do indicador com código 0; `npm run lint` (0), `typecheck` (0), `test` (48 arquivos, 2073/2073; eram 2068) e `build` (`verify-dist: ok`, 0).

**Não executado:** `npm run test:e2e` (o Ollama do responsável ocupa a porta 11434; fica para o CI). Não foi acrescentado caso E2E novo: a regra é lógica pura do indicador, coberta em jsdom, e o E2E existente do erro (persiste e fecha) segue valendo. Revisão independente (reviewer) não foi feita: T1.

**Pendências:** conferir no Chrome real, no smoke da Fase 6, que o erro reabre depois de "Fechar" (precisa de um erro real; o agente não fecha o Ollama).

## Fase 6 — `feat/translation-toggle`

| Commit | Mensagem |
|---|---|
| `12b25ae` | `feat(content): adiciona resume para continuar e tentar de novo` |
| (este commit) | `docs: registra o resume da fase 6` |

Segunda branch de código da Fase 6, classe T3 (D2/R1/I3: contrato compartilhado). Empilhada sobre `fix/overlay-error-after-close` (#33), que está sobre `docs/phase-6-decisions` (#32). Ordem de merge: #32, #33 e depois esta.

**O que foi feito** (ADR-020, D7): comando `resume` em `src/shared/page-control.ts`, tratado em `src/content/controller.ts` e no executor (`job-runner.ts`). Só age em `cancelled` e `error`; nos demais estados devolve o estado sem fazer nada. Pula os segmentos já aplicados (`isApplied` em `page-applier.ts`: nó conectado, no registro e com o texto ainda aplicado; nó trocado, alterado ou removido pelo site é retraduzido), traduz o resto sem chamar `restore()` nem `clear()`, e se a página está em `original` reaplica antes. `done` conta os já aplicados; `failed` volta a zero. No popup, "Continuar" (em `cancelled`) e "Tentar de novo" (em `error`) enviam `resume` depois de `page:inject`; "Traduzir" continua recomeçando do zero; fechar o popup não envia comando algum. O executor foi refatorado para `start` e `resume` compartilharem o mesmo fluxo; o corpo do `start` ficou igual.

**Decisão de UX do implementador, não escrita na ADR-020:** em erro ou depois de cancelar, o botão principal do popup passa a ser "Tentar de novo" ou "Continuar", e "Traduzir" fica secundário, porque a ação que preserva o trabalho já feito vem primeiro. Em erro de configuração, o destaque continua em "Abrir configurações". O reviewer concordou e não vê contradição com a ADR.

**Testes existentes alterados, declarados** (todos por causa da ADR-020, avaliados pelo reviewer como legítimos): `tests/unit/popup-page-view.test.ts` (`buttons()` ganhou `resume:false` por padrão; três casos de `cancelled` esperam `resume:true`; o caso de erro esperam `resumeLabel` e `resume:true`); `tests/integration/popup-controller.test.ts` (botão primário depois de erro e o foco em dois casos passam de "Traduzir" para "Tentar de novo" e "Continuar"); `tests/integration/content-controller.test.ts` (o `fakeRunner` ganhou `resume`; a porta falsa ganhou `sentUnits` e `deliver`, mudanças aditivas). Um teste novo (`job-runner-resume.test.ts`) falhava por defeito do próprio teste: o harness enviava o código de erro `'x'`, que `parseWorkerToContent` descarta (`isUnitErrorKind`, `page-messages.ts`); trocado por `'timeout'` sem afrouxar a expectativa.

**Como o trabalho andou (registro honesto):** o primeiro implementador parou no limite de 30 turnos, sem relatório, com a camada do executor feita e a interface por fazer; o coordenador mediu o estado (252 testes verdes e 1 vermelho no executor; popup e controller por implementar) e lançou um segundo implementador, que concluiu. A continuação foi tratada como parte do ciclo 0 (implementação incompleta por limite de turnos, não hipótese que falhou); nenhum ciclo de correção foi consumido. Um falso alarme de CRLF foi desfeito pelos bytes (`tr -cd '\r' | wc -c`, e não `grep -c $'\r'` dentro de laço, que contou todas as linhas).

**Validações** (código de saída conferido, HEAD com as alterações): pelo coordenador, `npm run lint` (0, depois de `prettier --write` em 2 arquivos), `typecheck` (0), `test` (49 arquivos, 2144/2144; eram 2073) e `build` (`verify-dist: ok`, 0). **Verifier independente**, com `comando; echo "EXIT=$?"` autorizado no briefing: os mesmos quatro com EXIT=0 e os mesmos números; escopo de arquivos conferido; sem `innerHTML`, `console.` nem `eval(` nas linhas adicionadas; teste de "fechar o popup não comanda nada" localizado (`popup-controller.test.ts:1065`). **Reviewer independente:** sem P0 nem P1; E1 a E5 e E8 em PASS.

**Achados P3 do reviewer, não corrigidos:** depois de um `resume`, `durationMs`, `firstVisibleMs`, `visibleLatency` e `preempted` contam a partir do `resume`, não do `start` original (coerente com o código, mas não é métrica acumulada); `stopActive()` no `resume` é código morto; um segmento de vários nós em que o site mudou só um nó volta a ser planejado com o texto já traduzido dos outros (uma chamada a mais, restauração continua exata); sem teste de `resume` com fila vazia (o código emite `translated` direto) nem de resultado tardio da Port antiga depois de um `resume` novo (a leitura do código indica segurança).

**Não executado ou não provado:** `npm run test:e2e` (NOT_RUN, o Ollama do responsável ocupa a porta 11434; fica para o CI). **Content script antigo real:** só se simulou a resposta `invalid_request`; o comportamento com um script velho de verdade, com a injeção idempotente, não foi provado. Smoke no Chrome real de "Continuar" e "Tentar de novo" pendente.

**Pendências:** smoke no Chrome real (Continuar depois de Cancelar sem retraduzir o já traduzido; Tentar de novo depois de um erro verdadeiro); decidir se as métricas devem acumular entre `start` e `resume`; a ligação da seleção ao popup (`translate-selection`) agora pode começar, porque o `resume` liberou `page-control.ts`, `controller.ts` e `popup/*`.

## Fase 5 — `chore/release-0.3.0`

| Commit | Mensagem |
|---|---|
| `6a09ede` | `chore(release): versiona 0.3.0` |
| `00d8d51` | `docs(changelog): registra a versão 0.3.0` |
| `6fbeaec` | `docs(changelog): ajusta a redação da espera após salto longo` |
| `b210a78` | `docs(progress): registra a versão 0.3.0` |
| `56e8207` | `docs(progress): completa a memória medida no gate` |
| (este commit) | `docs: registra pushes, PRs e CI da 0.3.0` |

A branch sai de `docs/phase-5-gate`, e não da `main`, porque este registro depende da seção do Gate, ainda não mesclada. Ordem de merge: `docs/phase-5-gate`, depois `chore/release-0.3.0`.

**O que foi feito:** `package.json`, `package-lock.json` (duas ocorrências) e `public/manifest.json` em `0.3.0` (quatro linhas; o teste do manifesto exige igualdade e `dist/manifest.json` sai com `0.3.0`); no CHANGELOG, a Fase 5 saiu de `[Não lançado]` para `[0.3.0] - 2026-12-01`, nasceu um `[Não lançado]` vazio e os links de comparação foram atualizados. A seção "Conhecido" da 0.3.0 registra os achados do Gate: espera do trecho visível mais atrasado (até cerca de 30 s) após salto longo com uma tradução por vez, o indicador que não volta depois de **Fechar** e a falta de conferência com Dark Reader, tema escuro e leitor de tela.

**Revisão:** reviewer sem achados P0 ou P1; critérios E1 a E5 em PASS. Dois P3 sobre a mesma frase do CHANGELOG ("a tela inteira pode levar até cerca de 30 s"): o máximo de 30.545 ms é a espera de um trecho visível, e a explicação da tela inteira era hipótese. Aplicado em `6fbeaec`.

**Validações executadas no HEAD `6fbeaec`** (código de saída conferido, um comando por vez): `npm run lint` (0), `typecheck` (0), `test` (48 arquivos, 2068/2068, 0) e `build` (`verify-dist: ok`, 0). O baseline anterior à mudança deu o mesmo resultado. O verifier devolveu os mesmos números de saída, mas sem código de saída (o Bash dele não o expôs); por isso os códigos acima foram observados pelo coordenador e **não são independentes**.

**Não executado localmente:** `npm run test:e2e` (NOT_RUN: o Ollama do responsável está aberto na porta 11434, que o mock do E2E também usa) e `npm run test:manual` (opt-in, fora do CI).

**CI (01/12/2026, depois do push autorizado pelo responsável):** PR #30 (Gate, run 46723857910) e PR #31 (release, run 46723895554, HEAD `56e8207`): o job "Lint, typecheck, test, build e e2e" passou nos dois (2 min 33 s e 2 min 57 s). Isso fecha o E2E, que só o CI rodou; a contagem de testes do E2E não foi lida aqui.

**Pendências:** o responsável mescla o #30 e depois o #31 (merge commit, como nos anteriores) e cria a tag `v0.3.0` e o release no GitHub. A pasta `Metric images/` foi excluída por autorização do responsável, depois de os valores serem registrados na seção do Gate.

## Fase 5 — Gate (`docs/phase-5-gate`)

| Commit | Mensagem |
|---|---|
| (este commit) | `docs: registra o gate da fase 5` |

Medido em 01/12/2026 no Chrome real do responsável (Windows 11, i5-13420H, só CPU, `translategemma:4b`, Ollama local). O responsável fez as leituras do popup e as capturas de memória; o coordenador fez as rodadas de tarefas longas, de rolagem e do indicador pela integração Claude in Chrome, por exceção autorizada pelo responsável à regra do HANDOFF, valendo só para esta medição. Nenhum texto de página foi lido ou guardado: os scripts registraram posições e tempos.

**Veredito da fase:** Gate **cumprido com ressalvas**, registrado a pedido do responsável. Os critérios quantitativos do roteiro passaram; ficaram sem execução o teste do indicador com Dark Reader, tema escuro e leitor de tela, o indicador no erro e a memória do processo do modelo.

| Critério (TEST_PLAN) | Estado | Evidência |
|---|---|---|
| Nenhuma tarefa longa acima de 50 ms na rolagem | PASS | controle sem traduzir: `n=0`, `m=0` em 30 s; com tradução: `n=0`, `m=0` na janela de rolagem e na rodada inteira; 1.802 quadros em 30 s (≈60/s) com a aba à frente |
| Memória estável depois de terminar | PASS com ressalva | aba: 45.768 K → 47.968 K (pico) → 51.540 K (fim) → 52.176 K (30 s depois); fim → 30 s depois: +0,6 MB (+1,2%) |
| Nenhuma pausa perceptível | PASS | relato do responsável ("nenhuma pausa vista", texto no limite traduzido em menos de 3 s); intervalo entre traduções de 1,4 a 3,2 s no capítulo com `<br>` |
| Prioridade por trecho em capítulo com `<br>` (ADR-018) no Chrome real | PASS | após um salto para o meio, a primeira tradução caiu no topo da tela (3.146 px, alvo 3.138 px), 3,7 s depois, e seguiu descendo pela tela |
| Indicador de progresso (comportamento visual) | PASS | ver abaixo |
| Memória do processo do modelo (Ollama) | INCONCLUSIVO | as capturas mostram só `ollama.exe` com 8,9–12,9 MB e `ollama app.exe` com 9,5–19,9 MB, enquanto a CPU geral foi a 52%; o processo que segura o modelo não apareceu |
| Indicador com Dark Reader, tema escuro, leitor de tela | NOT_RUN | depende do ambiente do responsável |
| Indicador no erro (fica até "Fechar") | NOT_RUN | exigiria fechar o Ollama do responsável, vetado pelas regras; coberto pelo E2E |

**Tempos do job** (`page:command get-state`, lido pelo responsável no console do popup):

| Rodada | Página | Segmentos | `firstVisibleMs` | `durationMs` | `preempted` | `visibleLatency` |
|---|---|---|---|---|---|---|
| 1, sem rolagem | `long-chapter.html` | 49/49, 0 falhas | 1.667 ms | 137.574 ms | 0 | não se aplica |
| 2, rolagem intercalada | `long-chapter.html` | 49/49, 0 falhas | 1.753 ms | 141.942 ms | 3 | 10 casos, mediana 10.744 ms, máximo 22.374 ms |
| 3, salto ao meio | blog de tradução em inglês, capítulo com 122 `<br>` e 1 `<p>` | 119/119, 0 falhas | 4.219 ms | 288.586 ms | 2 | 16 casos, mediana 13.397 ms, máximo 30.545 ms |

**Memória de cada rodada:** as capturas de memória são da rodada 1. O Chrome mostrou "Extensão: Lerium" só no pico (35.300 K, JS 4.864 K); no fim e 30 s depois a linha sumiu da lista, o que é esperado, porque o service worker MV3 é encerrado por ociosidade. Não ficou confirmado se "Mostrar original" foi clicado antes da última captura, e a lista também mostrou uma extensão de tradução de terceiros em uma das capturas.

**Memória da rodada 1, valores lidos das capturas** (as imagens não foram versionadas):

| Momento | Aba (consumo / JS) | Extensão: Lerium | `ollama app.exe` | `ollama.exe` | CPU geral | Memória geral |
|---|---|---|---|---|---|---|
| Antes | 45.768 K / 7.220 K | não listada | 19,9 MB | 8,9 MB | 5% | 47% |
| Pico | 47.968 K / 7.988 K | 35.300 K (GPU 768 K) | 19,8 MB | 12,9 MB | 52% | 59% |
| Depois | 51.540 K / 8.244 K | não listada | 9,5 MB | 12,4 MB | 10% | 56% |
| 30 s depois | 52.176 K / 7.988 K | não listada | 9,5 MB | 10,8 MB | 8% | 56% |

A memória geral subiu 12 pontos no pico e ficou 9 acima do início depois, o que combina com o modelo carregado e mantido pelo Ollama, mas as linhas `ollama` não mostram esse consumo; por isso o item segue INCONCLUSIVO.

**Ordem de tradução no capítulo com `<br>` (rodada 3):** o script registrou, a cada mudança de texto, só a posição vertical do nó. Houve 3 traduções no topo (12 a 453 px) antes do salto, feito aos 4,0 s para 3.138 px. A primeira depois do salto foi em 3.146 px, 3,7 s depois, e as seguintes desceram pela tela (3.226, 3.306, 3.346…). Nenhuma tarefa longa em 4 min 49 s.

**Indicador (fixture curta, 12 trechos):** em quatro rodadas (A a D), a pílula apareceu no canto inferior direito com "Traduzindo… x de y trechos.", barra e **Fechar** (capturas em 3, 4, 6, 8, 10 e 11 de 12); ficou na top layer (`popover` aberto); no sucesso mostrou "Página traduzida."; sumiu 5,0 s depois do sucesso; com o ponteiro em cima o timer pausou (a pílula seguia na tela mais de 20 s depois) e a remoção veio cerca de 5 s depois de tirar o ponteiro; nada sobrou na página. **Fechar** removeu a pílula sem cancelar a tradução (13 → 19 mutações, página inteira traduzida). O host é um shadow root fechado, então a página não consegue ler o conteúdo da pílula; a conferência foi por capturas e por um monitor do host.

**Leitura da latência com rolagem rápida:** com uma vaga só (ADR-015), uma tela tem cerca de 12 a 14 trechos e cada um leva perto de 2,4 s; o último da tela espera os da frente, o que combina com o máximo de ~30 s. É hipótese consistente com os dados, não foi isolada por experimento. O critério do plano é "nenhuma pausa perceptível", sem limite numérico para `visibleLatency`; o primeiro trecho da tela veio em 3,7 s.

**Observação para a Fase 6 (P2, não bloqueia o Gate):** depois de **Fechar**, `src/content/progress-overlay.ts` ignora toda atualização até um novo início (`if (!session || dismissed) return;`), inclusive um erro posterior. O popup continua mostrando o estado. A ADR-019 não trata esse caso; decidir quando os controles do job entrarem.

**Registro de método:**

- No console do popup, `tabs.query({ active: true, lastFocusedWindow: true })` voltou vazio, porque com o DevTools do popup aberto a última janela focada é a do DevTools; a consulta correta é `{ active: true, windowType: 'normal' }`.
- Duas amostragens do texto de sucesso do indicador falharam: a mensagem só dura 5 s e as capturas caíram fora da janela (a ação de espera da ferramenta aceita no máximo 10 s). A terceira funcionou segurando o ponteiro sobre a pílula, o que pausa o timer.
- A pasta `Metric images/` (capturas do Gerenciador de Tarefas) ficou só na máquina do responsável, fora do Git.

**Validações executadas:** esta branch altera apenas Markdown (`docs/PROGRESS.md`, `docs/TEST_PLAN.md`, `docs/HANDOFF.md`); os checks de código são os da próxima branch.

**Pendências:** teste do indicador com Dark Reader, tema escuro e leitor de tela; memória do processo do modelo pela aba Detalhes do Gerenciador do Windows; indicador no erro; decisão sobre o indicador depois de **Fechar** (Fase 6); `chore/release-0.3.0`.

## Fase 5 — `feat/progress-overlay`

| Commit | Mensagem |
|---|---|
| `f32cd4e` | `refactor(popup): move textos de estado da página para shared` |
| `9804546` | `feat(content): adiciona modelo do indicador de progresso` |
| `e13fb91` | `feat(content): renderiza indicador em shadow root fechado` |
| `aefafec` | `feat(content): liga indicador ao estado do job` |
| `07daf56` | `build(security): proíbe shadow root aberto no content script` |
| `2392df1` | `test(e2e): isola o host do indicador no snapshot da página` |
| `040df30` | `test(e2e): cobre indicador de progresso na página` |
| `bd92db8` | `fix(content): exibe o indicador na top layer do navegador` |
| `8579b91` | `fix(content): melhora anúncio, tema e foco do indicador` |
| `e3f7684` | `test(content): cobre falha do indicador e exclusão do host` |
| `2e1e90d` | `build(security): amplia a detecção de shadow root aberto` |
| `02cb2f8` | `test(e2e): traz a página para a frente no teste do indicador` |
| (este commit) | `docs: registra adr-019 do indicador de progresso` |

Quinta branch da Fase 5.

**O que foi feito:**

- `src/shared/page-status-text.ts`: textos de estado compartilhados entre popup e página.
- `src/content/progress-view.ts` e `src/content/progress-overlay.ts`: indicador na página em shadow root fechado, top layer, acessível (ADR-019).
- `src/content/index.ts` e `controller.ts`: ligação ao estado do job, sem que uma falha do indicador interrompa a tradução.
- `scripts/verify-dist.mjs`: o build falha se o `content.js` criar shadow root aberto.
- E2E do indicador (`tests/e2e/progress-overlay.spec.ts`), com fixture servida sob CSP estrita; o snapshot da ida e volta exclui o host, e um teste compara a página inteira depois que o indicador some.

**Revisão:** reviewer aprovou com ressalvas. Aplicadas: top layer (o Dark Reader no modo filtro tirava a pílula da tela), primeiro anúncio atrasado para o leitor de tela, `color-scheme`, foco devolvido ao fechar, testes de falha do indicador e de exclusão do host, regex do `verify-dist` ampliada. A decisão do popover contraria a recomendação inicial do architect; o motivo está na ADR-019.

**Falha investigada pelo debugger:** depois das correções, o E2E “a)” mostrava só 2 contagens. Causa medida: atrás da aba do driver o Chrome limitava os quadros da fixture a ~1/s; o commit anterior às correções também falhava nessas condições. Corrigido no teste (fixture à frente, como o usuário a veria), com a asserção de pelo menos 3 contagens mantida.

**Validações executadas** (códigos de saída conferidos): `npm run lint`, `typecheck`, `test` (2068/2068; eram 1979), `build` (`verify-dist` ok) e `test:e2e` (35/35, três rodadas).

**Pendências:** smoke manual do indicador no Chrome real (Dark Reader, leitor de tela, tema escuro); Gate da Fase 5 (roteiro em TEST_PLAN); opção para desligar o indicador (P1).

## Fase 5 — `fix/shared-block-priority`

| Commit | Mensagem |
|---|---|
| `8930562` | `refactor(content): aplica zonas por segmento no executor` |
| `b577c9c` | `feat(content): classifica por trecho segmentos de bloco compartilhado` |
| `ea093ed` | `feat(content): cria rastreador de zona por trecho em bloco compartilhado` |
| `d027e18` | `refactor(content): unifica a regra de zona por retângulo` |
| `5bbfc8e` | `feat(content): liga o rastreador de zona ao executor e ao content` |
| `35b9e33` | `test(e2e): remove a falha esperada da h2 da rolagem` |
| `50c4771` | `fix(content): marca fora os trechos acima logo após a busca` |
| `1aec958` | `fix(content): reveza blocos no orçamento de medidas` |
| `04b91b2` | `fix(content): remede só blocos afetados pela rolagem` |
| `0861896` | `test(content): cobre continuação e vizinhos sem área no rastreador` |
| (este commit) | `docs: registra adr-018 da prioridade por trecho` |

Quarta branch da Fase 5: corrige o defeito H2 reproduzido em `perf/scroll-translation`.

**O que foi feito:**

- `src/content/zone-rect.ts`: regra única de zona por retângulo.
- `src/content/segment-priority.ts`: blocos compartilhados classificados por trecho (`measureSegment`).
- `src/content/segment-zone-tracker.ts`: rastreador de zona por trecho (rolagem passiva + rAF, busca binária, teto de 64 medidas por quadro, revezamento de blocos).
- `src/content/job-runner.ts`: zonas aplicadas por segmento; blocos compartilhados usam o observador só como portão.
- E2E H2 sem `test.fail()`.
- ADR-018.

**Trabalho paralelo:** refatoração do executor (checkout), classificação por trecho e rastreador (duas worktrees) em paralelo; integração por `cherry-pick`; ligação em seguida.

**Revisão:** reviewer aprovou com ressalvas e reproduziu dois defeitos em script separado: trechos que saem pelo topo seguiam “visíveis” com rolagem contínua quando a passada passava de 64 medidas, e um bloco podia consumir o orçamento de todos os quadros. Corrigidos (trechos acima viram `out` logo após a busca; revezamento), junto com o filtro por alvo da rolagem; cada teste de regressão falhou antes da correção.

**Validações executadas** (códigos de saída conferidos): `npm run lint`, `typecheck`, `test` (1979/1979; eram 1925), `build` (`verify-dist` ok) e `test:e2e` (29/29, três rodadas; H1 e H2 passam).

**Pendências:** medir no Chrome real num site de capítulo em `<br>`; Gate da Fase 5 (memória e long tasks no hardware real); `feat/progress-overlay`.

## Fase 5 — `perf/scroll-translation`

| Commit | Mensagem |
|---|---|
| `b1471a6` | `docs: registra medição no chrome real e a pausa observada na rolagem` |
| `0b87bbe` | `test(e2e): retém pedidos por texto e registra abortos no mock` |
| `172aa7c` | `test(e2e): reproduz a pausa com unidade longa fora da tela` |
| `6212ffc` | `test(e2e): reproduz a pausa em capítulo separado por br` |
| `d3a610d` | `feat(extension): aceita cancelamento de unidade pela port` |
| `dcdeb8d` | `feat(content): interrompe tradução fora da tela quando há visível esperando` |
| `25c5370` | `feat(queue): insere itens na frente de um grupo existente` |
| `863c9f1` | `fix(content): interrompe pela classe atual e observa o bloco em voo` |
| `25bf39a` | `fix(content): mantém observado o segmento com fallback na fila` |
| `e240e7f` | `fix(content): só interrompe com uma unidade em voo por vez` |
| `c79ee4d` | `feat(content): conta interrupções no estado do job` |
| `85c8b8c` | `test(content): cobre términos e falhas da interrupção` |
| `18f93e8` | `test(e2e): atualiza o cabeçalho da rolagem para a interrupção` |
| (este commit) | `docs: registra adr-017 da interrupção fora da tela` |

Terceira branch da Fase 5, escolhida antes de `feat/progress-overlay` por causa da pausa relatada pelo responsável.

**O que foi feito:**

- Reprodução antes da correção: `tests/e2e/scroll-pause.spec.ts` com duas hipóteses (H1 unidade fora da tela em voo; H2 capítulo em `<br>`), marcadas como falha esperada e conferidas pela asserção que falhou.
- `job:cancel-unit` no protocolo e no service worker.
- `prependToGroup` na fila agrupada.
- Interrupção no executor pela classe atual, com debounce de 500 ms, uma vez por unidade e só com janela 1; contagem `preempted` no estado.
- ADR-017; ADR-010 e ADR-016 atualizadas.

**Diagnóstico com o responsável:** o popup continuou subindo durante a pausa, `maxMs` até ~8 s e o site usa `<p>` (290). Isso descartou a forma original da hipótese (um parágrafo gigante) e apontou para o mecanismo da H1 com parágrafos comuns. A H2 se confirmou como defeito real, mas não é a causa no site do responsável.

**Decisões no caminho:**

- A primeira versão usava a classe do envio e não interrompia o parágrafo longo, que saía da classe “perto”; o frontend parou e mostrou o conflito em vez de contorná-lo. Corrigido para a classe atual.
- O E2E “rolar para baixo e para cima” passou a admitir exatamente uma interrupção (a do título, conferida no registro do mock) e continua proibindo rajada; a mudança é de comportamento decidido, não de expectativa afrouxada.

**Revisão:** reviewer aprovou com ressalvas, sem crítico. Aplicadas: fallback continua observado, interrupção só com janela 1, contagem `preempted`, testes de todos os términos e de falha ao enviar o cancelamento, teste “c” exigindo exatamente uma interrupção. Cada teste novo foi conferido falhando sem a correção.

**Validações executadas** (códigos de saída conferidos): `npm run lint`, `typecheck`, `test` (1925/1925; eram 1868), `build` (`verify-dist` ok) e `test:e2e` (29: H1 passa, H2 falha esperada; três rodadas seguidas).

**Pendências:** `fix/shared-block-priority` (H2, `<br>`); medir no Chrome real a pausa, `visibleLatency` e `preempted`; memória e long tasks para o Gate da Fase 5; cache adiado para as Fases 6/7 (aprovado pelo responsável).

## Fase 5 — `feat/viewport-priority`

| Commit | Mensagem |
|---|---|
| `2c78301` | `feat(content): observa a visibilidade dos blocos em fila` |
| `d0d870d` | `feat(queue): agrupa unidades por chave e permite mover entre classes` |
| `c6da378` | `feat(content): reprioriza na rolagem sem enviar fora do pump` |
| `b58643b` | `feat(content): mede a latência do trecho que entrou na tela` |
| `2d25529` | `test(e2e): prova a prioridade na rolagem e a ausência de rajada` |
| `8e52202` | `fix(content): adiciona classe perto e ordena a rolagem como leitura` |
| `849de39` | `fix(content): rebaixa segmento inicial que o observador vê fora da tela` |
| `24e0d64` | `refactor(content): documenta a métrica de latência e unifica tipos` |
| `d51000c` | `fix(content): mantém na frente quem sai da faixa perto por baixo` |
| `818c665` | `fix(content): emite a zona inicial só com os dois observadores` |
| (este commit) | `docs: registra adr-016 da prioridade por viewport` |

Segunda branch da Fase 5.

**O que foi feito:**

- `src/core/translation-scheduler.ts`: fila agrupada por segmento com `move` em O(1) amortizado (a fila anterior saiu).
- `src/content/visibility-watcher.ts`: dois `IntersectionObserver` (visível e perto), com zona inicial consolidada.
- `src/content/job-runner.ts`: reordena durante a rolagem sem enviar fora do fluxo normal; classe “perto”; métrica `visibleLatency`.
- E2E `tests/e2e/viewport-priority.spec.ts`: o próximo pedido é o parágrafo que acabou de entrar na tela; rebaixamento; rolagem rápida sem rajada; periféricos traduzidos; cancelamento; métrica sem texto.
- ADR-016.

**Revisão:** reviewer aprovou com ressalvas depois de um fuzz diferencial da fila (3.000 rodadas × 400 operações contra um modelo ingênuo, sem divergência). Aplicadas: classe própria “perto” (acaba a ordem invertida entre lotes), saída pelo topo para o fim, rebaixamento do segmento inicial que o observador vê fora da tela.

**Defeito encontrado pelo E2E e investigado pelo debugger:** depois das correções de ordem, o teste “no topo” passou a falhar sempre (P17 por último). A causa foi medida com instrumentação temporária, depois revertida: o título traduzido em duas linhas desloca a página 51 px e tira o P17 da faixa perto por baixo; a regra “perto → fora” o mandava para o fim. Corrigido no código, sem mudar as asserções do teste; também se eliminaram as zonas transitórias causadas pela ordem dos callbacks dos dois observadores, que inflavam a `visibleLatency`.

**Validações executadas** (códigos de saída conferidos): `npm run lint`, `typecheck`, `test` (1868/1868; eram 1809), `build` (`verify-dist` ok) e `test:e2e` (27/27, três rodadas seguidas, cerca de 45 s cada).

**Pendências:** medir `firstVisibleMs` e `visibleLatency` no Chrome real com o modelo de verdade (roteiro em TEST_PLAN); numa série anterior, um E2E de cancelamento levou 29,4 s, perto do limite, e não voltou a acontecer em execuções posteriores.

## Fase 5 — `feat/translation-scheduler`

| Commit | Mensagem |
|---|---|
| `cace500` | `feat(queue): adiciona fila pura com prioridades e limite` |
| `44132a9` | `feat(content): classifica segmentos por visibilidade e periferia` |
| `77ac3eb` | `feat(background): adiciona semáforo global de traduções` |
| `ccd53b2` | `test(manual): mede concorrência do ollama na cpu` |
| `aa2390a` | `feat(shared): define janela de unidades em voo do job de página` |
| `c6444c6` | `refactor(content): usa o scheduler no executor do job` |
| `3147d9d` | `feat(stream): permite n unidades por port no job de página` |
| `c4c6c16` | `test(e2e): adiciona fixture longa e contador de requisições no mock` |
| `1fc60af` | `test(e2e): verifica prioridade visível e limite entre abas` |
| `e3f1c35` | `fix(content): mantém conteúdo principal dentro de role main ou article` |
| `80e61a7` | `fix(content): mede o job sem expor marcas à página` |
| `22f9cba` | `refactor(content): explicita duplicado na janela de unidades em voo` |
| `5cc4d1e` | `test(content): liga o executor ao service worker com janela 2` |
| (este commit) | `docs: registra adr-015 do scheduler e o limite medido` |

Primeira branch da Fase 5. Resposta ao feedback da 0.2.0 (“a tradução é meio lenta”).

**O que foi feito:**

- `src/core/translation-scheduler.ts`: fila pura com prioridades e janela de unidades em voo.
- `src/content/segment-priority.ts`: classificação visível / fora da tela / periférico (ADR-015).
- `src/background/translation-gate.ts`: semáforo global FIFO entre abas.
- Protocolo: até `MAX_UNITS_IN_FLIGHT` unidades por Port, `busy` acima disso (ADR-010 atualizada).
- `src/content/job-runner.ts`: o executor usa a fila; tempos `firstVisibleMs`/`durationMs` no estado, sem `performance.mark`.
- E2E da fila numa fixture longa autoral (`tests/fixtures/long-chapter.html`, 40 parágrafos).
- Experimento de concorrência com o modelo real; limite fixado em 1 (ver ADR-015).

**Trabalho paralelo:** fila, classificação, semáforo e script do experimento em paralelo (checkout e duas worktrees); integração do service worker e do content em paralelo; revisão e E2E escritos durante a medição, sem rodar nada pesado para não perturbar os números. Integração por `cherry-pick`, sem conflitos.

**Revisão:** reviewer aprovou com ressalvas. Aplicadas: `header` dentro de `role` main/article continua principal, tempos sem expor marcas à página, blocos sem área ordenados corretamente, janela em voo com estado único e duplicado explícito, teste ligando o executor real ao service worker real com janela 2 (verificado por mutação: com 1 unidade por Port, os 3 testes falham).

**Registro de método:**

- A primeira rodada do experimento perdeu as medições com 2 e 4 simultâneas: a instância isolada do Ollama foi encerrada de fora no meio (sessão interrompida), e as requisições seguintes deram `network` em ~0,5 s. O log não mostrou erro. O experimento foi refeito inteiro, já no Ollama 0.40.13 (atualizado entre as rodadas).
- Com 3 rodadas, 4 simultâneas passaram no critério por pouco (−15,4%). Como o resultado caiu na fronteira, a amostra subiu para 5 rodadas sem mudar a regra, e o ganho caiu para −4,3%.

**Validações executadas** (códigos de saída conferidos): `npm run lint`, `typecheck`, `test` (1809/1809; eram 1678), `build` (`verify-dist` ok) e `test:e2e` (21/21).

**Pendências:** medir `firstVisibleMs` na extensão, no Chrome real, com a fixture longa e um site de novel (smoke da próxima branch); `feat/viewport-priority` (reordenar ao rolar, aging do periférico).

## Fase 4 — `chore/release-0.2.0`

| Commit | Mensagem |
|---|---|
| `72f15c8` | `chore(release): versiona 0.2.0` |
| `e68738c` | `docs(changelog): registra a versão 0.2.0` |
| (este commit) | `docs(progress): encerra a fase 4 na versão 0.2.0` |

**Gate da Fase 4 (PLAN.md):** “fixture HTML própria traduzida sem quebrar estrutura; `original -> traduzido -> original` retorna o conteúdo exato, incluindo links e formatação”.

- [x] E2E: a fixture `novel-chapter.html` é traduzida e restaurada byte a byte (`outerHTML`), com links, negrito, itálico, `pre/code` e campos de formulário intactos (`tests/e2e/page-translation.spec.ts`, `tests/e2e/popup.spec.ts`).
- [x] Integração (jsdom): ida e volta byte a byte nos três caminhos (texto puro, marcadores, nó a nó).
- [x] Aceite manual do responsável no Chrome real (31/10/2026): a página traduz pelo popup; num site real de novel o resultado foi satisfatório; tradução percebida como lenta.

**Itens do smoke sem resultado anotado:** 10 (modelo frio: concluiu ou terminou em “interrompida”) e 15 (`chrome.storage.local.get()` no contexto do Lerium deve falhar). Ficam pendentes de anotação; o risco da ADR-010 e o efeito do `setAccessLevel` continuam não confirmados.

**Validações:** `npm run lint`, `typecheck`, `test` (1678/1678), `build` (`verify-dist` ok) e `test:e2e` (17/17); `package.json`, lockfile e manifesto em `0.2.0`.

## Fase 4 — `feat/page-translation`

| Commit | Mensagem |
|---|---|
| `0af1e0f` | `feat(popup): mapeia estado da página em mensagens pt-br` |
| `48d3c89` | `feat(popup): adiciona traduzir, cancelar e alternar original` |
| `36759bc` | `docs(test-plan): adiciona checklist do smoke manual da fase 4` |
| `62e6a8f` | `fix(popup): limita a espera por resposta do service worker` |
| `f78b32c` | `fix(popup): distingue falha de comando de falha ao preparar` |
| `98a142d` | `fix(popup): foca a ação em destaque após erro de configuração` |
| `38cf483` | `test(popup): enxuga a matriz e cobre sequências do controlador` |
| `0e9f519` | `fix(popup): remove import sem uso no renderizador` |
| (este commit) | `docs(progress): registra o popup de tradução da fase 4` |

Última branch da Fase 4. O Gate só é declarado cumprido depois do smoke manual no Chrome real (checklist em [TEST_PLAN.md](TEST_PLAN.md#smoke-manual-da-fase-4-chrome-real)).

**O que foi feito:**

- `src/popup/page-view.ts`: view-model puro que transforma o estado da página em mensagem PT-BR, tom, progresso e botões visíveis.
- `src/popup/page-actions.ts`: controlador sem `chrome`; envia `page:inject` antes de todo `start`, valida respostas, consulta o estado a cada 1 s só durante a tradução, prazo de 10 s por mensagem e para tudo no `pagehide`.
- `src/popup/page-render.ts` + `index.html`/`style.css`: botões com `hidden`, foco realocado quando o botão focado some, região `role="status"` que anuncia só mudanças, `<progress>` rotulado, contraste AA conferido nos dois temas.
- E2E do popup: página não suportada, tradução e alternância só pelo teclado, origem recusada.

**Revisão:** reviewer aprovou com ressalvas, sem crítico. Aplicadas: prazo de resposta, mensagem própria para falha de comando, foco na ação em destaque após erro de configuração, matriz de testes enxuta com o singular coberto, testes de duplo clique e de fechamento durante a injeção. A lacuna do E2E (caminho de `activeTab` só no smoke) está registrada no spec e no checklist.

**Registro de falhas de processo:**

- `98a142d` foi gravado com o lint falhando (import sem uso). Os gates foram rodados com `| tail`, e o pipe devolveu o código de saída do `tail`, não o do eslint. Corrigido em `0e9f519`, sem reescrever o histórico. Regra adotada: conferir os gates com `set -o pipefail` ou sem pipe.
- Durante a verificação, um comando do orquestrador deixou o repositório em HEAD destacado num commit antigo (`git checkout <commit> --` sem caminho). A árvore estava limpa; nada se perdeu, e a branch foi restaurada em seguida. As verificações já tinham rodado no commit final.

**Validações executadas** (códigos de saída conferidos): `npm run lint`, `typecheck`, `test` (1678/1678; a matriz redundante do view-model saiu de 420 para 176 casos), `build` (`verify-dist` ok) e `test:e2e` (17/17).

**Pendências:** smoke manual no Chrome real (19 itens). Depois dele: Gate da Fase 4, CHANGELOG e versão 0.2.0.

## Fase 4 — `feat/page-injection`

| Commit | Mensagem |
|---|---|
| `da81866` | `feat(shared): define mensagens de controle da página` |
| `3686dc2` | `feat(content): expõe visualização e dispose no executor` |
| `3e985b9` | `feat(content): adiciona entrada idempotente com comandos validados` |
| `33de5e4` | `build(extension): empacota content script em iife e verifica dist` |
| `f7ec247` | `feat(manifest): solicita activeTab e scripting e exige chrome 114` |
| `f7226a0` | `feat(background): injeta content script e registra documentId` |
| `2521fe1` | `fix(background): prende port do job ao documento injetado` |
| `ec1538a` | `fix(background): encerra job quando o ollama está inacessível` |
| `d9bbd24` | `feat(storage): restringe storage local a contextos confiáveis` |
| `ae7fe71` | `test(e2e): serve fixture e /api/chat ndjson no mock` |
| `7f6b18c` | `test(e2e): cobre ida e volta, ollama fora e cancelamento` |
| `78cc507` | `fix(content): ignora pagehide disparado pela página` |
| `6741911` | `fix(content): mantém tradução em andamento ao receber start` |
| `857a91a` | `fix(background): esquece aba substituída no registro de injeção` |
| `71306d5` | `build(extension): amplia verificação do pacote` |
| (este commit) | `docs: aceita adr-002 e registra a injeção sob demanda` |

Primeira de duas branches que fecham a Fase 4 (a segunda é `feat/page-translation`, com o popup e o smoke manual).

**O que foi feito:**

- `src/shared/page-control.ts`: mensagens `page:inject` (popup → service worker) e `page:command` (popup → content), validadas.
- `src/background/injection.ts`: injeção sob demanda de `content.js` e registro do `documentId`; a Port do job só é aceita desse documento.
- `src/content/{index,controller,install-once}.ts`: entrada idempotente, comandos só de páginas da extensão, `pagehide` só de eventos confiáveis, `start` ignorado durante a tradução.
- `vite.content.config.ts` + `scripts/verify-dist.mjs`: `content.js` em IIFE (18 KB) e verificação do pacote no build (script clássico, tokens proibidos, manifesto, sem sourcemaps, sem jsdom).
- Manifesto: `activeTab`, `scripting`, `storage` e `minimum_chrome_version: "114"` (ADR-002 aceita).
- `network` encerra o job; `storage.local` restrito a contextos confiáveis.
- E2E: o mock do Ollama serve a fixture e `/api/chat` em NDJSON (ROT13 fora dos marcadores, UTF-8 cortado entre pacotes).

**Revisão:** security e reviewer aprovaram com ressalvas, sem achado crítico ou alto. Aplicadas: `pagehide` sintético ignorado, `verify-dist` ampliado (provado com 8 pacotes adulterados), `start` sem reiniciar, aba substituída esquecida, contrato "inject antes de todo start".

**Trabalho paralelo:** contrato primeiro; depois content (checkout), service worker (worktree) e build/manifesto (checkout, arquivos disjuntos) em paralelo; E2E e revisões em paralelo; correções em worktree. Integração por `cherry-pick`, sem conflitos.

**Validações executadas:** `npm run lint`, `typecheck`, `test` (1378/1378; eram 1263), `build` (`verify-dist` ok) e `test:e2e` (14/14; 3 rodadas seguidas entre 17 e 19 s, sem flaky). Nenhuma dependência nova.

**Pendências para `feat/page-translation`:** popup (Traduzir, Cancelar, Mostrar original/tradução, mensagens em PT-BR e acessibilidade) seguindo o contrato "inject antes de todo start"; smoke manual no Chrome real (aviso de permissão, páginas proibidas, modelo frio, `setAccessLevel`, `tabs.get` com `activeTab`).

## Fase 4 — `feat/page-job-protocol`

| Commit | Mensagem |
|---|---|
| `11be3e6` | `feat(shared): define mensagens tipadas do job de página` |
| `5f9cab2` | `feat(shared): define interface mínima de port do job de página` |
| `5bf5913` | `feat(content): orquestra job sequencial e descarta resultados antigos` |
| `9864d22` | `feat(background): atende job de página por port com abort` |
| `0130062` | `fix(content): valida unidade antes de enviar ao service worker` |
| `4fe55c0` | `refactor(content): restringe o tipo do erro do job` |
| `d2fc5c8` | `test(content): cobre sequências reais do job de página` |
| `0891eac` | `fix(background): mantém uma port de job por aba` |
| `cad1949` | `fix(background): aborta cedo saída acima do limite` |
| `f118efd` | `fix(background): aceita só documento ativo no job de página` |
| (este commit) | `docs: registra adr-010 e decide adr-004 do job de página` |

Segunda de três branches de `feat/page-translation`.

**O que foi feito:**

- `src/shared/page-messages.ts`: mensagens tipadas e validadas do job; `src/core/text-limits.ts` concentra os limites de tamanho; `src/shared/port-like.ts` define a interface mínima de Port, escrita antes do trabalho paralelo para os dois lados não divergirem.
- `src/background/page-job.ts`: atendimento da Port no service worker (ADR-010), ligado em `chrome.runtime.onConnect`.
- `src/content/job-runner.ts`: executor sequencial na página, sobre o `page-applier`.
- Trabalho paralelo: service worker em worktree isolada e content no checkout principal, integrados por `cherry-pick` sem conflitos.

**Revisão:** reviewer e security aprovaram com ressalvas, sem achado crítico, alto ou médio. Aplicados: uma Port por aba, abort cedo de saída gigante, só documento ativo, unidade validada antes do envio (evita espera infinita), tipo de erro restrito, comentário de `busy` corrigido e testes das sequências reais (resultado e depois fatal, resultado atrasado da Port antiga, reentrância).

**Validações executadas:** `npm run lint`, `typecheck`, `test` (1263/1263; eram 1170), `build` e `test:e2e` (8/8) com código 0.

**Pendências para `feat/page-translation`:** prender a Port ao `documentId` da injeção; `minimum_chrome_version`; medir no Chrome real o worker com modelo frio (mais de 30 s até os cabeçalhos); conferir a permissão de porta personalizada no popup; avaliar `storage.local.setAccessLevel`; estado “mostrando original” para a interface.

## Fase 4 — `feat/dom-apply-restore`

| Commit | Mensagem |
|---|---|
| `37f95ac` | `refactor(core): extrai checagem de razão de letras do codec` |
| `e694521` | `feat(dom): aplica tradução por nodeValue e restaura original exato` |
| `f1f9290` | `test(dom): cobre ida e volta na fixture do capítulo` |
| `5b39268` | `fix(dom): atualiza original quando o site muda o nó traduzido` |
| `f723e0e` | `fix(dom): vincula resultados ao plano que os gerou` |
| `fadd6e8` | `fix(dom): não duplica espaço em runs com vários nós` |
| `9e439c8` | `fix(dom): recusa aplicar em nó movido ou em contexto editável` |
| `8b15904` | `fix(dom): limita tamanho da saída antes de processar` |
| `128dbe9` | `test(dom): cobre caminhos e sequências restantes do applier` |
| (este commit) | `docs: registra adr-014 de aplicação e restauração` |

Primeira de três branches de `feat/page-translation` (divisão proposta pelo architect: `feat/dom-apply-restore`, `feat/page-job-protocol`, `feat/page-translation`).

**O que foi feito:**

- `src/core/letter-ratio.ts`: checagem de razão de letras extraída do codec, sem mudar comportamento, para servir também ao texto puro.
- `src/content/page-applier.ts`: `createPageApplier` com `plan`, `apply`, `restore`, `reapply` e `clear` (ADR-014).
- Testes de integração dos três caminhos e da ida e volta byte a byte na fixture do capítulo.

**Revisão:** reviewer e security aprovaram com ressalvas e apontaram, de forma independente, os mesmos dois defeitos (restauração apagando mudança do site; resultado de plano antigo escrito no parágrafo errado). Corrigidos, junto com espaço duplicado em runs de vários nós, nó movido ou em contexto editável, limite de tamanho da saída e liberação de nós desconectados. Com o `page-applier.ts` anterior às correções, 19 testes da versão final falham, incluindo os de cada defeito.

**Validações executadas:** `npm run lint`, `typecheck`, `test` (1170/1170; eram 1103), `build` e `test:e2e` (8/8) com código 0.

**Pendências:** executor de job e protocolo por Port (`feat/page-job-protocol`, ADR-010 e ADR-004); content script, permissões e popup (`feat/page-translation`, ADR-002).

## Fase 4 — `feat/dom-segmentation`

| Commit | Mensagem |
|---|---|
| `60972d5` | `feat(dom): segmenta nós de texto por bloco com ids estáveis` |
| `dc83bdb` | `feat(core): adiciona codec puro de marcadores inline` |
| `064f4d2` | `test(dom): adiciona experimento manual de marcadores inline` |
| `5873ee9` | `refactor(core): mantém só o formato xml nos marcadores inline` |
| `5ddd4c2` | `fix(core): limita marcadores inline a um nível` |
| `9e5ca63` | `feat(dom): extrai layout inline de um segmento` |
| `991bf71` | `fix(dom): ignora nós só de espaço na cobertura de wrappers` |
| `bf91a5c` | `fix(dom): completa a lista de elementos de bloco` |
| `f372fa5` | `perf(dom): interrompe layout inline acima dos limites` |
| `914f2eb` | `fix(core): remove backtracking polinomial das regex de marcadores` |
| `798597a` | `fix(core): recusa saída que omite ou desloca texto entre runs` |
| `159326a` | `fix(core): recusa tags html na saída e preserva espaço entre marcadores` |
| `b22f66f` | `test(core): valida endpoint loopback nos testes manuais com modelo` |
| `046967d` | `docs: aceita adr-003, registra adr-013 e atualiza arquitetura` |
| `f581c91` | `docs(core): corrige alcance do limite de razão para destinos cjk` |
| (este commit) | `docs(progress): registra segmentação e adr-003 da fase 4` |

**O que foi feito:**

- `src/content/segmenter.ts`: `segmentTextNodes` agrupa os nós da coleta por bloco (ADR-013), com `<br>` e elementos excluídos como fronteira, ids ordinais `seg-N`, nós só de espaço preservados e segmentos sem letras descartados.
- `src/core/inline-markers.ts`: codec puro dos marcadores `<gN>`, com profundidade máxima 1, recusa de colisão e guardas de integridade (`lost_text`, `run_growth`, tags HTML na saída).
- `src/content/inline-layout.ts`: `inlineLayoutOf` descreve o markup inline de um segmento como runs e devolve `INLINE_LIMITS_EXCEEDED` acima dos limites.
- ADR-003 aceita (Opção 3, híbrida) a partir de experimento com o modelo real; ADR-013 registrada.
- Trabalho paralelo: o codec foi feito em worktree isolada e integrado por `cherry-pick`, sem conflitos (arquivos disjuntos).

**Experimento da ADR-003** (`translategemma:4b`, instância Ollama isolada na porta 11998, i5-13420H, 10 fixtures × 3 execuções):

- 1ª rodada, três formatos: `<g1>` 73%, `[1]` 67%, `⟦1⟧` 63% de saídas válidas.
- 2ª rodada, só `<g>` e profundidade 1: 81% das codificadas (22/27); aninhamento vai direto para nó a nó.
- 3ª rodada, com as guardas de integridade: os mesmos 22/27, sem nenhum falso positivo.
- Falhas recorrentes: marcador em volta de fala entre aspas (3/3) e ênfase em palavra reescrita (2/3).

**Revisão:**

- Reviewer bloqueou na 1ª rodada (ReDoS, omissão silenciosa aceita, `<center>`/`<form>` fundindo parágrafos, tags HTML vazando, espaço perdido entre marcadores); todos corrigidos e testados; re-revisão aprovou com ressalvas.
- Security: aprovado, sem crítico ou alto; aplicados o ReDoS (medido: 2.000 espaços levavam 42 s; agora 0,2 ms com 10.000), `run_growth` e o corte do layout em DOM profundo.

**Validações executadas:** `npm run lint`, `typecheck` (4 tsconfigs), `test` (1103/1103; eram 855) e `build` com código 0; testes manuais *skipped* sem a variável.

**Pendências:** aplicação e restauração no DOM (`feat/page-translation`), incluindo checagem de tamanho plausível no caminho de texto puro; prompt v2 para marcadores (`test/inline-markup`); piso de razão por idioma para destinos CJK; `translate="no"` no meio da frase e `<ruby>` (ADR-013).

## Fase 4 — `feat/dom-collection`

| Commit | Mensagem |
|---|---|
| `dfe42a8` | `test(dom): adiciona fixture própria de capítulo de novel` |
| `c9c677f` | `feat(dom): coleta nós de texto com treewalker e exclusões` |
| `3380a0e` | `docs(decisions): registra adr-012 de coleta de texto do dom` |
| `3db0518` | `docs(progress): registra coleta de texto da fase 4` |
| `eee5628` | `fix(dom): não descarta subárvore por visibility hidden` |
| `051614f` | `fix(dom): ignora documento em designmode e reforça editáveis` |
| `a782aad` | `fix(dom): lê style inline em tempo linear` |
| `0394d6b` | `fix(dom): exclui xmp, listing, plaintext e title fora do head` |
| `37abba9` | `build: exige node 24.15 ou superior` |
| `2ea5725` | `docs(decisions): ajusta adr-012 após revisão` |
| (este commit) | `docs(progress): registra correções da revisão da coleta` |

**O que foi feito:**

- `src/content/dom-collector.ts`: `collectTextNodes(root)` devolve os nós `Text` elegíveis em ordem de documento, com um único `TreeWalker` (elemento excluído é podado, sem reativação). Exclusões, motivos e limites (sem estilo computado, Shadow DOM e iframes fora) na [ADR-012](DECISIONS.md). Ainda não é usado por nenhum entry do build.
- `tests/fixtures/novel-chapter.html`: capítulo autoral em inglês com os elementos do [TEST_PLAN.md](TEST_PLAN.md#cenário-de-novel-fixture-própria).
- Vitest com projetos `unit` (Node) e `integration` (jsdom); `tsconfig.integration.json` no `typecheck`. `vitest.manual.config.ts` segue independente.
- O commit de infraestrutura (`build(test)`) foi unido ao `feat(dom)`: com `tests/integration` vazio o `typecheck` falha (TS18003). Por isso a fixture veio antes.

**Revisão:** reviewer e security aprovaram com ressalvas; todas aplicadas nos commits `eee5628`–`2ea5725`:

- `visibility: hidden` inline deixou de podar (um filho com `visibility: visible` aparece); só `display: none` poda.
- `designMode` `"on"` devolve `[]`; `isContentEditable === true` poda como defesa extra (stub nos testes, o jsdom não implementa).
- Parse do `style` inline em tempo linear (as regex tinham backtracking quadrático: 500 estilos patológicos de 4096 caracteres levavam mais de 5 s, e um de 200 mil, 27 s; agora < 100 ms); `style` acima de 4096 caracteres não é analisado (visível).
- Novas exclusões: `xmp`, `listing`, `plaintext` e `title` fora do `head`. Removidas da fixture as asserções de valores de atributo (`Search the archive`, `Type a name`), que nunca são nós `Text`.
- `engines.node` `>=24.15` (exigência do jsdom 30); lockfile só no campo `engines` da raiz.
- ADR-012 ajustada: limitações aceitas, `data-lerium-ui` só como exclusão e verificação futura de jsdom fora de `dist`.

**Validações executadas:**

- `npm run lint` e `typecheck` (4 tsconfigs) com código 0.
- `npm test`: 831/831, 19 arquivos (eram 751): `unit` 751 (18 arquivos, inalterado) + `integration` 80 (1 arquivo novo).
- `npm run test:manual` sem a variável: 6 *skipped*. `npm run build` com código 0; `npm run test:e2e`: 8/8.
- Após a revisão: `npm test` 855/855, 19 arquivos (`unit` 751 + `integration` 104); lint e `typecheck` com código 0; `test:manual` 6 *skipped*; `build` com código 0, sem `jsdom` em `dist` (0 ocorrências, `dist` com 61 KB; conferido pelo orquestrador e novamente aqui); `test:e2e` 8/8. Testes de tempo falharam contra as regex antigas antes da correção.
- Mutações manuais no coletor (poda trocada por *skip*, sem checagem de ancestrais, só a própria raiz, sem `!important`, sem comentário CSS, sem `plaintext-only`, `translate` e `contenteditable` sensíveis a maiúsculas, `localName` sem minúsculas): todas detectadas pelos testes.
- `jsdom` 30.1.3 (MIT, devDependency); `npm audit`: 0 vulnerabilidades.
- Sem `chrome`, `innerHTML`, `getComputedStyle` ou `console` em `src/content`.

**Pendências:** segmentação por bloco e identidade de segmento (`feat/dom-segmentation`); ADR-003 (markup inline) e ADR-010 (protocolo SW↔página) seguem em aberto; texto oculto só por folha de estilo é coletado até a Fase 5.

## Fase 3 — `test/translation-service`

| Commit | Mensagem |
|---|---|
| `c3d3d8b` | `feat(core): adiciona invalid_input e consumer_error ao contrato` |
| `80183d4` | `feat(core): implementa provider de tradução sobre o ollama` |
| `ee5de28` | `feat(core): adiciona nova tentativa conservadora ao provider` |
| `1584f86` | `test(core): adiciona fixtures literárias próprias` |
| `8c8f35e` | `test(core): garante cliente único do ollama em src` |
| `250e2dd` | `test(core): adiciona teste manual opt-in com modelo real` |
| `49f384a` | `fix(core): distingue falha interna de entrada inválida no provider` |
| `488ca48` | `test(core): endurece critérios das fixtures literárias` |
| `d9add34` | `test(core): amplia varredura de cliente único em src` |
| `3ec237c` | `docs: documenta motor de tradução e plano de testes da fase 3` |
| `c00ebc3` | `docs(decisions): registra validação real da adr-011` |
| (este commit) | `docs(progress): registra gate da fase 3` |

**O que foi feito:**

- `src/core/ollama-translation-provider.ts`: `createOllamaTranslationProvider` sobre `buildChatRequest` + `chatStream`, com mapeamento exaustivo de erros (`switch` + `never`), `retryable`, `durationMs` e `outputTokens`. Tabela em [ARCHITECTURE.md](ARCHITECTURE.md#motor-de-tradução-fase-3).
- Nova tentativa automática: no máximo uma, após 500 ms canceláveis, só para `network`, stream interrompido e HTTP 429/5xx, e só se nenhum trecho foi entregue. `timeout` sem nova tentativa interna.
- Contrato ganhou `invalid_input`, `consumer_error` e `internal_error` (falha inesperada do Lerium não culpa o texto).
- 6 fixtures literárias autorais em `tests/fixtures/literary/` e teste manual opt-in (`npm run test:manual`, fora do CI).
- Teste de cliente único: só o provider usa `chatStream`, `fetch` só em `background/index.ts` e nenhuma outra API de rede em `src/`.

**Revisão:** reviewer aprovou com ressalvas; aplicadas: catch-all com código próprio, cancelamento logo após falha, piso de tamanho 0,85 no parágrafo longo, canário normalizado, um teste por execução no manual, varredura de rede ampliada e nomes das fixtures sem associação a obras conhecidas.

**Validações executadas:**

- `npm run lint`, `typecheck`, `test` (751/751, 18 arquivos; eram 563) e `build` com código 0.
- `npm run test:manual` sem a variável: 6 testes *skipped*.
- Modelo real (instância Ollama 0.40.12 isolada na porta 11998, `translategemma:4b`, i5-13420H, `LERIUM_MANUAL_RUNS=3`): **18/18 aprovados**, 201,5 s no total. Avaliação qualitativa e limites (concordância de gênero, pronome oblíquo) na [ADR-011](DECISIONS.md).
- 1ª rodada: `technical-term` falhou porque a fixture exigia preservar "Ascension Array"; o modelo traduziu de forma consistente ("Matriz de Ascensão"), e a fixture passou a exigir consistência.

**Gate da Fase 3 (PLAN.md):**

- [x] `translate(text, options)` produz texto válido: 18/18 execuções reais.
- [x] Nenhum conteúdo perdido por chunk arbitrário: parser (todos os cortes + 200 aleatórios) e provider (64 fatiamentos aleatórios, inclusive no meio de UTF-8).
- [x] Todos os fluxos usam o mesmo cliente: teste de varredura de `src/`.

**Pendências:** ~~ADR-011 só passa a Aceita após confirmar o model card~~ (aceita em `a6ce8d9`); A/B com prompt literário (PLAN.md §9) fica como versão futura; ADR-010 (protocolo SW↔página) na Fase 4; `incomplete_stream` aparece como `network` ("inacessível") na interface, aceitável no MVP.

## Fase 3 — `feat/ollama-chat`

| Commit | Mensagem |
|---|---|
| `50aa5ab` | `feat(core): define contrato do translation provider` |
| `3001d3f` | `refactor(core): generaliza prazo do cliente ollama` |
| `5aa2414` | `feat(core): adiciona chat em streaming ao cliente` |
| `ca4a35c` | `docs(progress): registra chat em streaming do cliente` |
| `078c00c` | `refactor(core): extrai escopo de prazos para módulo próprio` |
| `5e68e6a` | `fix(core): prioriza cancelamento sobre chunk já lido no chat` |
| `6067cc6` | `fix(core): valida prazos e métricas do chat em streaming` |
| `8bc183b` | `fix(core): recusa chunk que não é Uint8Array no chat` |
| `5eb1560` | `test(core): reforça cenários do chat em streaming` |
| (este commit) | `docs(progress): registra correções da revisão do chat` |

**O que foi feito:**
- `src/core/translation-provider.ts`: só tipos (`TranslationProvider`, `TranslationInput`, `TranslateOptions`, `TranslationResult`, `TranslationErrorKind`). O provider nasce com snapshot de endpoint/modelo, nunca lança e, em `ok: false`, o consumidor descarta o que recebeu por `onToken` (sem parcial em erro, RF06).
- `withTimeout` substituído por `createDeadlineScope` interno: fases nomeadas, primeiro motivo vence (`timeout`/`cancelled`/`consumer_error`), sinal externo com listener removido no `dispose`. `listModels`/`showModel` usam uma fase `total` com a mesma semântica; `tests/unit/ollama-client.test.ts` passou sem edição.
- `chatStream(endpoint, request, options)`: `POST /api/chat` com `BASE_INIT`, tokens via `onToken`, parser NDJSON incremental, prazos `first_token` 120 s / `idle` 30 s / `total` 300 s (parciais mesclados com o padrão). Erros só por código: `model_missing` (404), `forbidden`, `http_error`, `network`, `timeout` (+ fase), `cancelled`, `ollama_error` (mensagem descartada), `invalid_response`, `truncated` (`done_reason: length`), `empty_response`, `incomplete_stream`, `consumer_error`. Leitor sempre cancelado e timers sempre limpos ao fim.

**Validações executadas:** `npm run lint`, `typecheck`, `test` e `build` com código 0. Testes: 447 antes da branch → 504 (`tests/unit/ollama-chat-stream.test.ts` novo, com fake timers e `ReadableStream` controlado, e `vi.getTimerCount() === 0` verificado após cada teste; 4 testes de timers em `showModel`). Mutações manuais (remover rearme de `idle`, `reader.cancel`, desarme de `first_token`, encerramento em `done`, `dispose`, "primeiro motivo vence") são todas detectadas pelos testes.

**Decisões em pontos ambíguos:**
- Corpo enviado com `model` já validado (`validateModel`, com trim); idêntico ao `ChatRequest` do `buildChatRequest`.
- Falha de `reader.read()` no meio do corpo (conexão caída) sem motivo do escopo vira `network`.
- `fetch` também entra em `Promise.race` com o abort do escopo, para não depender de um `fetch` que respeite o sinal; exceção síncrona do `fetch` vira `network`.
- Em resposta HTTP de erro o corpo não é lido, só cancelado (libera a conexão).
- Se `onToken` abortar o sinal externo, o resultado é `cancelled`, mesmo que a linha seja `done`.

**Correções da revisão (reviewer + auditoria de testes com 30 mutações manuais):**
- Corrida reproduzida: abort e chunk no mesmo tick devolviam `ok: true` ou chamavam `onToken` após o cancelamento. Agora o motivo do escopo é verificado após cada `await`, antes de cada linha e antes de `onToken`; o abort cancela o leitor por listener, sem `Promise.race` por chunk (elimina também o acúmulo de reações na promise de abort).
- `fetch` que ignora o sinal: o prazo vence mesmo assim, e a `Response` tardia tem o corpo cancelado.
- Pedido que não é objeto ou não serializável → `invalid_request` (o contrato é "nunca rejeita").
- Prazos aceitos só como inteiros entre 1 e 2 147 483 647 ms; fora disso, o padrão da fase. Métricas só como inteiros seguros ≥ 0.
- `ChatStreamErrorKind` sem `not_found` (404 é sempre `model_missing`); `done_reason: length` tem precedência sobre texto vazio.
- Chunk que não é `Uint8Array` → `invalid_response` imediato (antes era ignorado e só o prazo encerrava).
- `createDeadlineScope` extraído para `src/core/deadline-scope.ts`, com testes diretos; `arm`/`fail` após `dispose` não criam timer.
- Testes para os 8 mutantes sobreviventes relevantes (prazos `totalMs`/`firstTokenMs` personalizados, cancelamento do corpo em 403/404/500, modelo normalizado no corpo, `done` não booleano etc.).

**Validações finais:** `npm run lint`, `typecheck`, `test` (563/563, 15 arquivos) e `build` com código 0; `tests/unit/ollama-client.test.ts` sem edição; sem `console`/`chrome` em `src/core`.

**Validação com o modelo real** (instância Ollama 0.40.12 isolada na porta 11998, `translategemma:4b`, i5-13420H, script Node fora do repositório com o cliente empacotado):
- Frio: 1º token em 7,8 s, total 10,7 s (carga 6,1 s), `doneReason: stop`.
- Quente: 1º token em 0,16 s, total 3,0 s, 45 tokens gerados.
- `num_predict: 5` → `truncated`.
- Abort após tokens → `cancelled` em ~0,3 s, com `stop: cancel task` no log do servidor (a geração é interrompida no Ollama).

**Pendências:** `TranslationProvider` concreto sobre `chatStream`, com mapeamento explícito de `incomplete_stream`, `consumer_error` e `invalid_request` para `TranslationErrorKind` e `retryable`; retry conservador; fixtures literárias (branch `test/translation-service`).

## Fase 3 — `feat/literary-prompt` (PR #14, mesclado)

| Commit | Mensagem |
|---|---|
| `6662ba6` | `feat(core): adiciona promptbuilder versionado` |
| `16362b3` | `docs(decisions): propõe adr-011 para o prompt de tradução` |
| `eeb3812` | `docs(decisions): ajusta formatação da adr-011` |

`PROMPT_VERSION = v1-translategemma-baseline`: mensagem `user` única (o template do `translategemma:4b` não tem papel `system`), temperatura 0,2 e `num_predict` proporcional ao texto. ADR-011 em "Proposta" até a validação com fixtures literárias. Validações: lint, typecheck, test (424) e build.

## Fase 3 — `fix/ndjson-parser` (PR #13, mesclado)

| Commit | Mensagem |
|---|---|
| `a542008` | `feat(core): adiciona parser ndjson incremental` |

Parser NDJSON incremental com `TextDecoder` em modo stream, CRLF, linha final sem `\n` e limite de tamanho de linha; testes com todos os pontos de corte e 200 divisões aleatórias com semente fixa. Validações: lint, typecheck, test (421) e build.

## Fase 2 — `chore/ignore-agent-worktrees` (PR #12, mesclado)

| Commit | Mensagem |
|---|---|
| `80e4aeb` | `chore(git): ignora worktrees temporárias de agentes` |

## Fase 2 — `chore/release-0.1.0`

| Commit | Mensagem |
|---|---|
| `65bf52b` | `chore(release): versiona 0.1.0` |
| `6cda38d` | `docs(changelog): registra a versão 0.1.0` |
| (este commit) | `docs(progress): encerra a fase 2 na versão 0.1.0` |

**Validações:** lint, typecheck, test (398/398) e build com código 0; `package.json`, lockfile e manifesto em `0.1.0` (teste de manifesto exige igualdade).

## Fase 2 — `feat/ollama-discovery`

| Commit | Mensagem |
|---|---|
| `eb94bd5` | `docs(decisions): registra adr-007 sobre origem da extensão no ollama` |
| `35df205` | `feat(manifest): fixa id da extensão com chave pública` |
| `ae1b8c3` | `feat(core): adiciona cliente de modelos do ollama com timeout` |
| `175219c` | `feat(options): adiciona mensagens de diagnóstico da conexão` |
| `0287460` | `feat(options): testa conexão e lista modelos instalados` |
| `6d06cc3` | `feat(options): orienta liberação da origem no ollama` |
| `b60e8c7` | `docs(readme): documenta liberação da origem no ollama` |
| `fff968b` | `fix(core): distingue origem recusada de ollama inacessível` |
| `467e353` | `docs(decisions): registra riscos residuais e diagnóstico na adr-007` |
| `3f28e4e` | `fix(options): libera teste de conexão ao editar o endereço` |
| `6b868a7` | `docs(progress): registra descoberta do ollama da fase 2` |

### Correção da conexão no Chrome real (relatada pelo responsável)

| Commit | Mensagem |
|---|---|
| `ceae315` | `docs(decisions): propõe adr-009 para service worker e loopback` |
| `8c945c1` | `fix(core): remove sondagem no-cors do cliente do ollama` |
| `170aff2` | `feat(core): verifica autorização e modelo via api/show` |
| `ed14484` | `feat(shared): define contrato da mensagem de teste de conexão` |
| `bde47a3` | `feat(background): adiciona service worker e roteador de mensagens` |
| `2ec8c8b` | `feat(manifest): registra service worker e acesso ao ollama local` |
| `2fac304` | `fix(options): consulta o ollama pelo service worker` |
| `8001d4a` | `feat(options): revela liberação da origem só em recusa` |
| `3bd8cbe` | `feat(options): pede permissão para porta personalizada` |
| `a133ec3` | `fix(shared): gera padrão de permissão sempre com porta explícita` |
| `cedd3cb` | `test(e2e): adiciona playwright com extensão carregada no chromium` |
| `5cc2ddc` | `test(e2e): cobre cenários do teste de conexão nas opções` |
| `914482d` | `ci: executa testes e2e no chromium` |
| `48657e6` | `docs: aceita adr-009 e atualiza arquitetura e readme` |
| `5df2e65` | `docs(progress): registra correção da conexão com o ollama` |
| (este commit) | `docs(progress): remove commit duplicado na tabela` |

**Sintomas no Chrome:** `No 'Access-Control-Allow-Origin' header`; `Request mode is "no-cors" but the redirect mode is not "follow"`; falha em `/api/tags`; foco não ia para "Liberar o Lerium no Ollama".

**Causas raiz (com evidência):**
1. A sondagem `mode: 'no-cors'` usava `redirect: 'error'`, combinação proibida pelo Chrome → `TypeError` imediato → todo erro virava `network` → o código de foco (só em `forbidden`) nunca rodava.
2. Sem `host_permissions`, o 403 do Ollama (sem cabeçalhos CORS) chega ao `fetch` como `TypeError: Failed to fetch`, indistinguível de porta fechada (medido no Chromium 156).
3. No teste do responsável, o Ollama em execução não tinha lido `OLLAMA_ORIGINS` (variável correta, mas processo não reiniciado). No momento da investigação, o Ollama estava fechado.
4. Descoberto no experimento: com `host_permissions`, o Chrome **não envia `Origin` em GET** e envia em POST. Um teste só com `GET /api/tags` diria "conectado" sem a liberação, e a tradução (POST) falharia depois.

**Correção (ADR-009, aceita):** service worker como cliente HTTP único; `host_permissions` só `localhost:11434`/`127.0.0.1:11434`; portas personalizadas via permissão opcional com **porta explícita** (padrão sem porta cobriria todas — verificado); teste de conexão = `GET /api/tags` + `POST /api/show` (envia `Origin`, verifica autorização e modelo); sondagem `no-cors` removida; seção de liberação oculta por padrão, revelada só em 403, com rolagem suave (respeita *reduced motion*) e foco no título apenas quando iniciado pelo usuário.

**Validação no navegador real:** Chromium 156 com `dist/` e Ollama 0.40.12 real na porta 11434 (instâncias temporárias com `OLLAMA_ORIGINS` explícito no processo; a variável da conta não foi alterada), endpoint `http://localhost:11434`: (1) sem liberação → mensagem de HTTP 403, seção visível, foco no título; (2) liberado → "Conectado. 4 modelo(s)", `translategemma:4b` listado; (3) modelo inexistente → aviso de `ollama pull`; (4) Ollama desligado → mensagem de inacessível, seção oculta. Nenhuma mensagem de console sobre `no-cors`, ACAO ou redirect. E2E (mock): 8/8. Unit: 398/398. Revisões: reviewer (aprovado com ressalvas) e security (sem bloqueantes).

**Pendências registradas:** E2E do pedido de permissão para porta personalizada (hoje só unitário; diálogo do Chrome exige teste manual); `retries: 1` no CI pode mascarar instabilidade; negar a permissão impede salvar porta personalizada (decisão de UX); sem fluxo para revogar portas concedidas; o ID mudará na publicação (rever `OLLAMA_ORIGINS`); revisão da CWS avaliará as permissões de loopback; validação no **Chrome estável** do responsável ainda pendente.

**ID fixo da extensão:** `mjkoppimccgajnabfeheglepjapkchlk` (`npm run extension-id`; conferido de forma independente em Python). Chave privada descartada; nenhuma chave privada no repositório.

**Validações executadas:** `npm run lint`, `typecheck`, `test` (232/232) e `build` com código 0; sem `innerHTML`, `eval` ou `console` em `src/`; manifesto com `permissions: ["storage"]`, sem `host_permissions`. Revisões: reviewer (aprovado com ressalvas) e security (ressalvas, nada bloqueante) — tratadas em `fff968b`, `467e353` e `3f28e4e`.

**Decisões:**
- ADR-007: `OLLAMA_ORIGINS` com o ID exato; sem curinga, sem remoção de `Origin`, sem `host_permissions`.
- Sem `host_permissions`, o 403 do Ollama chega ao `fetch` como erro de rede (CORS). O cliente faz uma sondagem `no-cors`: servidor alcançável → `forbidden`; inalcançável → `network`.
- Página de opções testa o endereço salvo ao abrir (só loopback, sem dados da página) e o digitado ao clicar; o campo de texto do modelo segue como valor salvo, com `<select>` auxiliar.

**Gate da Fase 2:** aprovado pelo responsável no Chrome estável após reiniciar o Ollama: conexão estabelecida, `translategemma:4b` listado, Ollama fechado com mensagem de inacessível.

## Fase 2 — `feat/settings-storage`

| Commit | Mensagem |
|---|---|
| `590f75c` | `docs(decisions): registra adr-008 de configurações locais por usuário` |
| `6f1be21` | `feat(core): define TranslationSettings e valores padrão` |
| `35054dc` | `feat(shared): valida endpoint loopback, modelo e idiomas` |
| `b146e80` | `feat(storage): adiciona repositório com mescla de padrões na leitura` |
| `565a140` | `feat(manifest): solicita permissão storage` |
| `aec40e6` | `feat(options): traduz códigos de validação em mensagens pt-br` |
| `81f75d2` | `feat(options): adiciona formulário de configurações persistentes` |
| `93a8f04` | `fix(shared): reporta porta fora do intervalo e exige endereço ascii` |
| `eb3f2d5` | `fix(shared): restringe nome do modelo a caracteres permitidos` |
| `7804035` | `fix(storage): recusa idioma de origem igual ao de destino` |
| `0727988` | `test(storage): cobre protótipo e endpoint malicioso armazenados` |
| `f8f3dec` | `docs(decisions): registra limitação de schemaVersion na adr-008` |
| `715ede4` | `fix(options): preserva foco ao salvar e bloqueia ações até carregar` |
| (este commit) | `docs(progress): registra configurações persistentes da fase 2` |

**Evidência que orientou a fase (máquina do responsável, Ollama 0.40.12, `OLLAMA_ORIGINS` indefinido):** `GET /api/tags` sem `Origin` → 200; com `Origin: chrome-extension://…` → 403; site → 403; preflight → 403. Em instância temporária isolada (porta 11999) com `OLLAMA_ORIGINS=chrome-extension://<ID>`: ID liberado → 200, outra extensão → 403, site → 403, preflight `POST /api/chat` → 204 restrito ao ID. Decisão de origem será registrada como ADR-007 em `feat/ollama-discovery`.

**Validações executadas:** `npm run lint`, `typecheck`, `test` (178/178) e `build` com código 0; sem `innerHTML`, `eval` ou `console` em `src/`; manifesto com `permissions: ["storage"]` apenas. Revisões: reviewer (aprovado com ressalvas) e security (ressalvas, risco baixo) — todas as ressalvas tratadas em commits próprios.

**Decisões:**
- ADR-008: `chrome.storage.local`, configuração global por perfil, padrões mesclados na leitura, gravação só ao salvar (sem `onInstalled` nem service worker nesta fase).
- Branch `fix/default-migration` do plano absorvida: o modelo de leitura não destrutiva evita o problema por construção, e os testes ("atualização simulada não grava", storage parcial/inválido) estão nesta branch.
- Endpoint: apenas `http` em `localhost`/`127.0.0.1`, porta configurável, ASCII visível, sem credenciais/caminho/query/hash; valor gravado é sempre `url.origin`.
- Modelo: allowlist `A-Z a-z 0-9 . _ : / -`, sem `..`; origem ≠ destino.
- Paralelismo, modo e domínios excluídos ficam para as fases que implementam esses comportamentos.

**Teste manual (responsável):** aprovado — persistência após recarregar a extensão; erros de endereço e de idiomas iguais exibidos nos campos.

## Fase 1 — `feat/popup-shell`

| Commit | Mensagem |
|---|---|
| `551b74d` | `feat(options): cria página de configurações vazia e navegável` |
| `8de3bfc` | `feat(popup): cria popup em pt-br com acesso às configurações` |
| `81376f6` | `docs(readme): documenta instalação via load unpacked` |
| `a1f0549` | `fix(popup): separa aviso fixo da região de feedback de erro` |
| `64c0473` | `fix(popup): delimita o botão no tema escuro com borda contrastante` |
| (este commit) | `docs(progress): registra popup e opções da fase 1` |

**Validações executadas:** `npm run lint`, `typecheck`, `test` (10/10) e `build` com código 0; `dist/` contém popup, opções, assets e ícones; sem `innerHTML`, `eval`, script ou estilo inline. Contrastes (WCAG 2.2 AA): texto 14,68:1 (claro) e 16,12:1 (escuro); rótulo do botão 6,29:1; foco 6,29:1 / 8,90:1; borda do botão no tema escuro 8,9:1. Revisão do reviewer: aprovado com ressalvas, todas tratadas.

**Decisões:**
- `options_ui` com `open_in_tab: true`, aberto por `chrome.runtime.openOptionsPage()` (não exige permissão); `permissions` segue vazio.
- Popup fecha com `window.close()` após abrir as opções; em erro, mensagem genérica em PT-BR numa região `role="status"` própria, sem log.
- Sugestão de clarear o botão para `#6366f1` no tema escuro recusada: o rótulo branco cairia para 4,47:1 (< 4,5:1). Adotada borda `#a5b4fc`.

**Teste manual (responsável):** aprovado — popup por teclado, aba de opções abre, tema escuro conferido.

## Fase 1 — `chore/project-bootstrap`

| Commit | Mensagem |
|---|---|
| `0618fe3` | `chore(git): adiciona gitignore e gitattributes` |
| `339463f` | `build(deps): inicializa package.json e typescript strict` |
| `efca6de` | `chore(lint): configura eslint e prettier` |
| `ca9dea8` | `feat(manifest): adiciona manifesto mv3 e ícones originais` |
| `4808494` | `build(extension): configura vite com entrada de popup` |
| `a377292` | `test(manifest): valida contrato mínimo do manifesto` |
| `6c9809e` | `build(typescript): separa tipos do navegador e do node` |
| `4530554` | `test(manifest): restringe chaves do manifesto a lista aprovada` |
| (este commit) | `docs(progress): registra bootstrap da fase 1` |

**Validações executadas:** `npm ci` (0 vulnerabilidades); `npm run lint`, `typecheck`, `test` (9/9) e `build` com código 0; `dist/` contém `manifest.json`, `icons/` e `popup/index.html`; `git status --short --ignored` mostra só `dist/` e `node_modules/` ignorados; `git check-ignore -v` confirma as regras; lockfile, manifesto, PNGs e testes versionados; todos os arquivos com EOL `lf` no índice. Provas negativas: `process` em `src/` falha no typecheck; chave `background` no manifesto falha no teste.

**Decisões:**
- Build com Vite configurado manualmente (sem `@crxjs/vite-plugin`): menos dependências; build de content script será reavaliada em ADR própria na Fase 3/4.
- Manifesto com `permissions: []`, sem service worker nem content script (ADR-002 segue em aberto).
- TypeScript `~6.0`: o `typescript-eslint` atual não suporta 7.x.
- `tsconfig.json` (src, tipos `chrome`) separado de `tsconfig.node.json` (tests e configs, tipos `node`).
- Prettier aplicado só a código (`ts, js, mjs, json, html, css`), sem reformatar a documentação.
- Ícones originais gerados por `scripts/generate-icons.mjs`, sem dependências.

**Teste manual (responsável, após o merge do #6):** *Load unpacked* de `dist/` no Chrome sem erros; ícone e popup exibidos corretamente.

**Observação:** nos commits `339463f`–`ca9dea8` o typecheck falha com TS18003 (ainda sem arquivos `.ts`), documentado no corpo de `339463f`.

## Fase 1 — `chore/claude-config`

| Commit | Mensagem |
|---|---|
| `dbc3680` | `chore(claude): versiona configuração do claude code no projeto` |
| `6702f6c` | `chore(claude): adiciona skills do ECC com aviso de licença MIT` |

Skills derivadas de https://github.com/affaan-m/ECC (MIT, licença verificada via API do GitHub); aviso de copyright em `.claude/skills/LICENSE`.

## Fase 1 — `ci/quality-gates`

| Commit | Mensagem |
|---|---|
| `5bcb92c` | `ci: executa lint, typecheck, testes e build no pull request` |
| `1ec8841` | `docs(ci): adiciona template de pull request` |
| (este commit) | `docs(progress): registra ci e teste manual da fase 1` |

**Validação:** primeira execução do workflow no PR #7 passou (run `40755828921`, 16 s; Node 24.22.1 no runner, `npm ci` sem avisos). Workflow com `permissions: contents: read` e `persist-credentials: false`. Actions fixadas por tag major (`@v7`); fixar por SHA fica como melhoria futura.

## Fase 0 — Commits

| Branch | Commit | Mensagem |
|---|---|---|
| `main` | `5482896` | `docs(plan): adiciona plano de desenvolvimento inicial` (exceção aprovada pelo responsável) |
| `docs/product-scope` | `f60cc42` | `docs(plan): move plano para docs/PLAN.md` |
| `docs/product-scope` | `0333825` | `docs(scope): define requisitos e limites do MVP` |
| `docs/product-scope` | `9e755f8` | `docs(scope): registra referência e limites de licença` |
| `docs/product-scope` | `c9843ce` | `docs(scope): alinha prazos e completa resumos de RF04 e RF05` |
| `docs/architecture` | `fc45153` | `docs(architecture): define limites de responsabilidade` |
| `docs/architecture` | `242e9fe` | `docs(architecture): registra adr-001 mv3, typescript e ollama` |
| `docs/architecture` | `236fac0` | `docs(test): define plano de testes e fixture própria` |
| `docs/architecture` | `293ea6a` | `docs(test): inclui comentário html na fixture de novel` |
| `docs/agent-rules` | `1746af7` | `docs(agents): resume regras de execução para agentes` |
| `docs/agent-rules` | `96c2a65` | `docs(progress): registra estado da fase 0` |
| `docs/agent-rules` | `2d242ab` | `docs(agents): esclarece o que é versionado no build` |
| `docs/agent-rules` | (este commit) | `docs(progress): registra correções da revisão` |

Ordem de merge: `docs/product-scope` → `docs/architecture` → `docs/agent-rules` (os links relativos para `PLAN.md` e `SCOPE.md` só resolvem após o primeiro merge).

## Fase 0 — Tarefas

- [x] Repositório confirmado como independente da referência (histórico próprio, sem código copiado).
- [x] Licença da referência verificada via API do GitHub: README declara MIT, mas não há `LICENSE` e o metadado é `null`. Decisão: implementar só comportamento. Status: **não confirmada** (ver SCOPE.md).
- [x] `docs/ARCHITECTURE.md` com limites de responsabilidade.
- [x] `docs/DECISIONS.md` com ADR-001 (aceita) e ADR-002 a ADR-005 (propostas).
- [x] `docs/TEST_PLAN.md` com cenário de novel e fixture HTML própria (a ser criada na Fase 4).
- [x] `docs/PROGRESS.md` e `AGENTS.md`.
- [x] Licença do Lerium definida: MIT (`LICENSE`, [ADR-006](DECISIONS.md)), branch `docs/license`.

## Validações executadas

- `git diff --cached --check` antes de cada commit: sem erros.
- Assuntos de commit no formato Conventional Commits, com até 72 caracteres.
- Nenhum `package.json`, `tsconfig`, `manifest.json`, `src/` ou código criado (fora do escopo da Fase 0).
- `npm run lint`, `typecheck`, `test` e `build` **não existem ainda**; serão criados na Fase 1.
- Links relativos conferidos no estado combinado das três branches: nenhum quebrado; sem CRLF.
- Revisão do reviewer: **aprovado com ressalvas**; ressalvas importantes (texto de versionamento no AGENTS.md e prazo da licença) e menores (prazos, RF04/RF05, comentário na fixture) corrigidas em commits próprios.

## Observações

- A seção 12 do plano cita `PLANEJAMENTO_EXTENSAO_TRADUCAO_LOCAL.md`; o arquivo real foi versionado como `planejamento_tradutor_ia.md` e movido para `docs/PLAN.md`. O plano não foi editado.
- O nome do produto é **Lerium**, substituindo o codinome `local-novel-translator`.
- `.gitignore` adiado para a Fase 1, onde está previsto (PLAN.md §5.5); a Fase 0 só adiciona Markdown.

## Pendências

- [x] `"license": "MIT"` declarado no `package.json` (`339463f`).
- CORS (`OLLAMA_ORIGINS`) fica registrado apenas em SCOPE.md; vira ADR quando for testado na Fase 2.
- Demais decisões em aberto: ver SCOPE.md e DECISIONS.md (ADR-002 a ADR-005).

## Próxima tarefa

Ver [HANDOFF.md](HANDOFF.md), seção 4. Gate da Fase 5 registrado com ressalvas e `0.3.0` versionada (PRs #30 e #31, CI verde); falta o responsável mesclar (#30 e depois #31) e criar a tag `v0.3.0`. Depois, a Fase 6 (seleção, menus de contexto e controles), que começa com o architect planejando e a ADR-005 decidida.

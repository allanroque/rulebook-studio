# EDA Rulebook Studio

**Visual development, event exploration and testing for Event-Driven Ansible**

| Campo | Definição |
|---|---|
| Documento | Especificação de produto, arquitetura, requisitos e protótipo |
| Versão | 0.1 — proposta inicial |
| Status | Protótipo conceitual; produto ainda não implementado |
| Data | 8 de dezembro de 2026 |
| Público | Desenvolvedores Ansible, engenheiros de automação, SREs e arquitetos |
| Idioma | PT-BR; nomenclatura técnica original em inglês |

> Este documento é autossuficiente e foi preparado para servir como briefing de desenvolvimento no Codex. As capacidades nativas do motor são diferenciadas das funcionalidades propostas para o Studio. O HTML original está incorporado no apêndice; ele não é um produto pronto nem uma validação de compatibilidade com AAP.

## 1. Visão do produto

O **EDA Rulebook Studio** será uma ferramenta visual para explorar eventos reais, construir Rulebooks, validar condições e testar respostas automatizadas do Event-Driven Ansible (EDA), reduzindo a necessidade de conhecer previamente toda a sintaxe do `ansible-rulebook`.

A inspiração é combinar a experiência do Postman para testes de APIs, do Kibana Discover para exploração de eventos, do Monaco Editor para edição de código e de um visual query builder para composição de expressões. Essas referências são de experiência de uso, não dependências obrigatórias.

**Proposta de valor:** transformar eventos em regras de automação por meio de uma experiência visual, interativa, explicável e testável.

O diferencial central é começar pelo evento, e não pelo YAML. Ao receber um JSON, o usuário consegue navegar até `host`, `severity`, `incident.number`, `environment`, `interfaces[0].status` ou qualquer atributo, selecionar o campo e transformá-lo em uma condição, chave de correlação, grupo de throttling, parâmetro de ação ou chave de lock, conforme aplicável.

### 1.1 Objetivos

- Reduzir a curva de aprendizado do EDA e o tempo de construção de Rulebooks.
- Dar autonomia ao time de automação para manter a relação evento → decisão → ação.
- Tornar todas as condições documentadas da versão alvo do motor acessíveis pela interface, com ajuda contextual.
- Permitir validação de sintaxe, teste funcional, teste temporal e regressão antes de publicar uma Activation.
- Manter o código gerado legível, portátil, versionável e utilizável no AAP.
- Tornar explícita a razão de uma regra disparar, não disparar, aguardar ou ser suprimida, na medida em que o motor e a instrumentação permitem observar isso.

### 1.2 Não objetivos

- Não substituir o AAP, seu EDA Controller, Automation Controller ou Automation Orchestrator.
- Não desenvolver um novo motor de regras como autoridade semântica; o `ansible-rulebook` é a referência de execução.
- Não substituir Datadog, ServiceNow ITOM, Dynatrace, Zabbix ou um barramento de eventos corporativo.
- Não permitir execução real de remediações por padrão durante testes.
- Não prometer conversão visual sem perda de qualquer YAML arbitrário; quando não suportado, preservar o código original ou exigir revisão explícita.

## 2. Contexto arquitetural e benefício operacional

A ferramenta nasce da necessidade de separar detecção, decisão técnica e execução. A observabilidade informa o que aconteceu; o domínio de automação define como responder, em conformidade com políticas e autorizações corporativas.

No padrão observado em um ambiente enterprise, várias fontes enviam eventos ao ITSM, que realiza correlação e supressão de alertas. Somente uma parte dos alertas gera incidentes. O EDA recebe informações desses incidentes e seleciona automações. A arquitetura proposta deve suportar tanto esse fluxo quanto webhooks diretos, Kafka e outros mecanismos, sem pressupor que exista um único caminho ideal.

| Pilar | Princípio para o Studio |
|---|---|
| Organização e responsabilidades | Autonomia da equipe de automação para evoluir as regras, preservando o contrato dos eventos. |
| Decisão técnica e contexto | Diferenciar correlação técnica do EDA e correlação corporativa do ITOM/CMDB. |
| Governança e autonomia | Testes isolados, revisão, RBAC e publicação controlada. |
| Escalabilidade e confiabilidade | Testar volumes, repetição, janelas, concorrência e reprocessamento sem prometer garantias que o motor não oferece. |

Exemplo: um alerta de disco pode selecionar limpeza homologada em produção, teste de uma nova remediação em homologação e diagnóstico com aprovação em serviços críticos. O time de automação pode alterar o Rulebook sem solicitar mudanças no Datadog ou ServiceNow se o contrato do evento permanecer estável. Uma integração direta ao Controller também pode ser suficiente quando a decisão já está tomada, inclusive quando um Workflow concentra a lógica necessária.

## 3. Personas e jornada

| Persona | Necessidade |
|---|---|
| Desenvolvedor de automação | Construir e testar condições sem decorar sintaxe. |
| Engenheiro de observabilidade | Entender o contrato de eventos e enviar amostras reproduzíveis. |
| SRE / operador | Investigar acionamentos, duplicidades, eventos sem match e regressões. |
| Arquiteto / CoE | Padronizar regras, testes, governança e compatibilidade. |
| Revisor / segurança | Verificar o comportamento esperado antes da promoção a produção. |

### Jornada principal

1. Criar um workspace e selecionar o perfil de compatibilidade do `ansible-rulebook` e Decision Environment.
2. Importar um JSON, receber um webhook autenticado ou importar uma fixture de evento.
3. Selecionar o evento na lista; expandir o JSON e inspecionar campos.
4. Clicar em um atributo; escolher uma operação contextual e configurar a expressão.
5. Combinar condições do mesmo evento ou configurar múltiplos eventos, aliases e timeout.
6. Configurar throttling, ação e parâmetros relevantes.
7. Visualizar YAML em tempo real e validar estrutura/compatibilidade.
8. Definir casos de teste e expectativas; executar sandbox isolado.
9. Analisar resultados por evento, regra e condição; ajustar a regra e executar regressão.
10. Exportar YAML e fixtures; opcionalmente publicar via Git com revisão humana.

## 4. Design da interface

### 4.1 Workspace principal

```text
┌─────────────────────────────────────────────────────────────────────────────┐
│ ◆ EDA Rulebook Studio   Workspace ▾   Engine profile ▾   Sandbox  Git      │
├─────────────────┬──────────────────────────┬────────────────────────────────┤
│ EVENTS          │ EVENT EXPLORER           │ RULE BUILDER                   │
│ Search / Filter │ Raw | Tree | Fields      │ Rules ▾  + Add rule             │
│                 │                          │ Name / enabled                 │
│ Datadog 10:42   │ {                        │ Conditions / Mode              │
│ disk_full       │   "payload": {           │ ┌ AND group ─────────────────┐ │
│ rhel-prod-01    │     "host": "rhel-01", ←  │ │ environment == production  │ │
│                 │     "disk_usage": 96,    │ │ disk_usage >= 95           │ │
│ ServiceNow      │     "severity": ...      │ └────────────────────────────┘ │
│ INC001042       │   }                      │ Throttling / Action / Lock     │
│                 │ }                        │ Advanced settings              │
├─────────────────┴──────────────────────────┴────────────────────────────────┤
│ GENERATED YAML / DIFF                    TEST RESULTS / TIMELINE / TRACE    │
│ Editor + validation + export             Run / replay / assertions         │
└─────────────────────────────────────────────────────────────────────────────┘
```

Layout redimensionável, painéis recolhíveis, busca, navegação por teclado, temas claro e escuro. Visual profissional, inspirado em ferramentas de desenvolvimento; vermelho como destaque de marca própria do projeto, não como declaração de produto oficial Red Hat. Status devem combinar texto/ícone, não apenas cor. Tooltip também acessível por foco e toque.

### 4.2 Interação central: JSON clicável

Hover/foco exibe caminho completo no namespace correto, tipo, valor truncado com opção de expandir, fonte e frequência de presença entre amostras. Clique seleciona; menu contextual permite:

- **Add as condition**: campo e valor preenchidos, operadores sugeridos conforme tipo.
- **Compare with another field**: selecionar um segundo campo do mesmo evento, variável ou alias válido.
- **Filter event list by value**: filtro da interface, sem alterar Rulebook.
- **Add to throttling group**: adicionar path à lista de agrupamento, quando compatível.
- **Use as correlation key**: auxiliar a construção de igualdade entre atributos de eventos distintos; não gerar um recurso fictício chamado `correlation_key`.
- **Map to action input**: inserir referência em parâmetros suportados pela ação.
- **Use as lock key**: configurar lock nas ações suportadas em execução paralela.
- **Copy field path / value / expression**.
- **Explore field values**: distribuição, exemplos, tipos mistos, presença e valores ausentes.

Para arrays, oferecer índices, seleção por teste (`select`) e seleção por atributo de objetos (`selectattr`). Chaves especiais (pontos, espaços, barras) exigem bracket notation, sem confundir um ponto literal com separador de caminho. Diferenciar campo ausente, `null`, `false`, `0` e string vazia.

### 4.3 Ajuda contextual e modo avançado

Todo operador deve possuir: nome técnico, tradução breve, descrição, tipos aceitos, sintaxe, exemplo, vantagem operacional, restrições, versão compatível e link para a referência. A ajuda acompanha o atributo selecionado, sem impedir o acesso ao catálogo completo. Permitir editar expressão manualmente com autocomplete e validação; preservar expressões que não podem ser representadas visualmente. Nunca gerar uma função apenas porque ela existe em Jinja ou JavaScript.

## 5. Event Explorer e contrato de eventos

### 5.1 Entrada e histórico

- Amostras JSON, upload JSON/NDJSON, colagem, webhook de laboratório e importação de fixtures.
- Futuro: integração com fontes reais, leitura de eventos do AAP quando API/permissões suportarem, importação de Kafka em modo controlado.
- Histórico paginado, filtros por origem, host, severidade, horário, incidente e valores de campos; busca textual.
- Árvore expandível, representação raw com números de linha, cópia de caminhos e destaque de seleção.
- Schema discovery: caminhos conhecidos, tipos observados, campos ausentes, valores distintos, cardinalidade e exemplos, calculados sobre amostras explicitamente selecionadas.
- Não assumir que o envelope de todos os sources seja `event.payload`. Exibir a forma real vista pelo motor; um webhook costuma fornecer payload, mas outros plugins podem entregar campos de outra forma. Distinguir corpo bruto, headers permitidos, metadados de captura e evento efetivamente entregue ao motor.
- Timestamp de chegada separado do timestamp declarado pelo produtor; replay utiliza cronograma explícito.
- Limites de payload, profundidade JSON, retenção e mascaramento de segredos; não exibir tokens/cookies por padrão.

### 5.2 Exemplo sintético de evento normalizado

```json
{
  "payload": {
    "alert_id": "DD-1042",
    "alert": "disk_full",
    "host": "rhel-prod-01",
    "environment": "production",
    "severity": "critical",
    "transition": "Triggered",
    "disk_usage": 96.5,
    "filesystem": "/var",
    "service": {"name": "payments", "critical": true},
    "tags": ["linux", "pci"],
    "interfaces": [{"name": "eth0", "status": "down"}],
    "samples": [72, 89, 96.5],
    "labels": {"app.kubernetes.io/name": "payments"}
  }
}
```

A fixture acima representa um evento como o motor poderia enxergá-lo; para enviar o corpo via webhook, usar a parte interna se o source já adicionar `payload`. Não é um contrato oficial do Datadog, ServiceNow ou Zabbix. Não duplicar o envelope em replay.

## 6. Condition Builder — catálogo funcional completo

Fonte normativa do catálogo inicial: [Conditions do ansible-rulebook][R1]. O inventário abaixo descreve o escopo a implementar para a versão consultada; não implica que todas as versões empacotadas no AAP tenham os mesmos recursos. Exemplos são autorais e ainda precisam de teste de conformidade.

### 6.1 Tipos, caminhos e operandos

| Capacidade | Exemplo | Benefício |
|---|---|---|
| Inteiros e floats | `event.payload.disk_usage >= 95.5` | Limiares sem perder precisão. |
| Strings | `event.payload.environment == "production"` | Roteamento por ambiente. |
| Booleanos | `event.payload.service.critical` | Expressar flags diretamente. |
| Null | `event.payload.owner == null` | Diferenciar valor nulo de ausente; validar comportamento por versão. |
| Objetos aninhados | `event.payload.service.name` | Acessar contexto hierárquico. |
| Bracket notation | `event.payload.labels["app.kubernetes.io/name"]` | Suportar chaves especiais. |
| Índices e índices negativos | `event.payload.samples[-1] >= 95` | Avaliar item específico da lista. |
| Referência entre campos | `event.payload.used > event.payload.limit` | Evitar limiares fixos. |
| Variáveis | `event.payload.disk_usage > vars.disk_limit` | Políticas parametrizadas e reutilizáveis. |
| Facts | `fact.maintenance == true` | Considerar estado mantido pelo motor. |
| Aliases de matches | `events.disk`, `facts.state` | Reutilizar dados de condições correlacionadas. |

Os operandos precisam ser tipados, não convertidos indiscriminadamente em strings. Não usar `{{ }}` nas expressões de condição para acessar `vars`; interpolação em parâmetros de ações tem regras distintas. Variáveis ausentes podem falhar no carregamento; campos ausentes em eventos geralmente resultam em condição sem correspondência, inclusive com `!=`. O Studio não deve reproduzir por aproximação a semântica de ausência, coerção ou regex do JavaScript.

### 6.2 Comparações

| Operador | Exemplo | Vantagem operacional |
|---|---|---|
| `==` | `event.payload.alert == "disk_full"` | Selecionar categoria exata. |
| `!=` | `event.payload.transition != "Recovered"` | Excluir estados indesejados. |
| `>` | `event.payload.disk_usage > 90` | Agir acima de um limite. |
| `<` | `event.payload.disk_usage < 70` | Reconhecer recuperação. |
| `>=` | `event.payload.disk_usage >= 95` | Incluir limite crítico. |
| `<=` | `event.payload.disk_usage <= 60` | Identificar faixa aceitável. |

### 6.3 Lógica booleana e composição

| Recurso | Exemplo | Vantagem |
|---|---|---|
| `and` | `event.payload.environment == "production" and event.payload.disk_usage >= 95` | Exigir condições simultâneas no mesmo evento. |
| `or` | `event.payload.severity == "critical" or event.payload.severity == "error"` | Aceitar alternativas no mesmo evento. |
| `not` | `not (event.payload.disk_usage > 90 or event.payload.service.critical)` | Negar expressão explicitamente agrupada. |
| Parênteses / grupos | `(A and B) or (C and D)` | Evitar ambiguidade; A–D são placeholders da UI. |
| Booleano direto | `event.payload.service.critical` | Simplificar flags booleanas. |

A interface deve oferecer árvore de grupos aninhados (AND, OR, NOT), não apenas uma lista plana. Emitir parênteses explícitos ao misturar `and`/`or`; palavras-chave em minúsculas. Comparar com `all`/`any` em ajuda contextual, pois são formas diferentes de avaliação.

### 6.4 Aritmética

| Operador | Exemplo | Vantagem |
|---|---|---|
| `+` | `event.payload.used + 5 >= vars.limit` | Margem preventiva. |
| `-` | `event.payload.total - event.payload.used < vars.min_free` | Capacidade restante. |
| `*` | `event.payload.used >= event.payload.total * 0.95` | Limiares proporcionais. |

Não adicionar divisão, módulo ou funções arbitrárias ao catálogo sem prova de suporte na versão alvo. Expressão matemática deve ser construída como subárvore tipada e testada com o motor.

### 6.5 Pertencimento e conteúdo de listas

| Operador | Exemplo | Vantagem |
|---|---|---|
| `in` | `event.payload.environment in ["production", "staging"]` | Seleção de ambientes. |
| `not in` | `event.payload.environment not in ["development"]` | Exclusão de escopos. |
| `contains` | `event.payload.tags contains "pci"` | Aplicar política por tag. |
| `not contains` | `event.payload.tags not contains "maintenance"` | Evitar determinados contextos. |

### 6.6 Existência

| Operador | Exemplo | Vantagem |
|---|---|---|
| `is defined` | `event.payload.incident is defined` | Reconhecer eventos que possuem contexto ITSM. |
| `is not defined` | `fact.initialized is not defined` | Inicializar estado ou tratar ausência explícita. |

`is not defined` tem ressalvas relacionadas à inicialização e ao posicionamento de regras; o editor deve advertir sobre regras genéricas que podem disparar repetidamente. Não inserir `is defined` em toda comparação por padrão. Não usar `event.meta is defined` como teste de existência de campos de negócio.

### 6.7 Testes de strings

| Operador | Exemplo | Vantagem |
|---|---|---|
| `is match` | `event.payload.host is match("rhel-prod-", ignorecase=true)` | Reconhecer prefixos/padrões no começo. |
| `is not match` | `event.payload.host is not match("lab-", ignorecase=true)` | Excluir prefixos. |
| `is search` | `event.payload.message is search("disk full", ignorecase=true)` | Encontrar padrão em mensagem. |
| `is not search` | `event.payload.message is not search("maintenance", ignorecase=true)` | Excluir mensagens por padrão. |
| `is regex` | `event.payload.host is regex("^rhel-prod-[0-9]+$", ignorecase=false)` | Validar padrão de nomenclatura. |
| `is not regex` | `event.payload.host is not regex("^lab-", ignorecase=true)` | Excluir padrões complexos. |

UI deve disponibilizar editor de padrão, opção `ignorecase`, exemplos positivos/negativos, escape seguro de strings e preview explicitamente aproximado se não usar o motor. Controlar tempo e tamanho de regex no sandbox; não permitir que uma expressão cause indisponibilidade do Studio.

### 6.8 Arrays de valores e objetos

| Operador | Exemplo | Vantagem |
|---|---|---|
| `is select` | `event.payload.samples is select('>=', 95)` | Identificar se algum elemento satisfaz teste. |
| `is not select` | `event.payload.samples is not select('>=', 95)` | Confirmar ausência de elementos que satisfaçam teste. |
| `is selectattr` | `event.payload.interfaces is selectattr('status', '==', 'down')` | Avaliar atributo de objetos da lista. |
| `is not selectattr` | `event.payload.interfaces is not selectattr('status', '==', 'down')` | Confirmar ausência do estado indesejado. |

Suboperadores documentados para `select`: `>`, `>=`, `<`, `<=`, `==`, `!=`, `match`, `search`, `regex`. Para `selectattr`, além desses, `in`, `not in`, `contains`, `not contains`. Oferecer listas tipadas e seletor de atributo descoberto entre os objetos. Ambos retornam booleano, não os objetos correspondentes; seleção dos itens para uma ação exige tratamento adicional. Testes de lista vazia, arrays heterogêneos e atributos ausentes são necessários.

### 6.9 Multi-Event Matching (correlação técnica)

| Modo | Semântica pretendida | Benefício |
|---|---|---|
| Single event | Uma expressão composta sobre o evento atual. | Roteamento contextual imediato. |
| `all` | Condições de múltiplos eventos precisam corresponder. | Evitar ações baseadas em sinal isolado. |
| `any` | Alternativas de match de eventos; resultado acessado pelo namespace plural. | Reagir a diferentes sinais com a mesma estratégia. |
| `not_all` | Com match parcial e janela expirada, acionar resposta à sequência incompleta. | Detectar falta de confirmação de processo. |
| `timeout` | Janela temporal no contexto de múltiplas condições. | Evitar correlação sem limite temporal. |
| `<<` | Nomear matches em `events`/`facts`. | Comparar eventos de maneira legível. |
| `default_events_ttl` | Retenção padrão de eventos pendentes no ruleset. | Controlar tempo de espera e uso de memória. |

**Distinções obrigatórias na UI:** `and`/`or` referem-se a atributos de um evento; `all`/`any` avaliam matches de eventos, e não são sinônimos. Condições dos eventos usam `event`; referências a outros matches e resultados da ação usam `events.m_0` ou alias. Aliases não se aplicam à regra single-event e possuem escopo da regra. `not_all` deve ter timeout explícito no Studio; o timer inicia com uma correspondência parcial, não representa um monitor que dispara se absolutamente nenhum evento chegar. Ordem de chegada não é garantida por `all`. Exigir chave compartilhada (host, CI, ID da operação) quando a finalidade for relacionar o mesmo recurso, e advertir quando faltar. Não prometer ordenação, causalidade ou correlação de negócio automática.

Exemplo de correlação técnica por host (validar a sintaxe na versão escolhida):

```yaml
- name: Correlacionar disco e servico
  condition:
    all:
      - events.disk << event.payload.alert == "disk_full"
      - events.service << (event.payload.alert == "service_down" and event.payload.host == events.disk.payload.host)
    timeout: 5 minutes
  action:
    debug:
      msg: "Eventos relacionados encontrados"
```

### 6.10 Facts e variáveis

Permitir painel de variáveis tipadas, fatos de teste e histórico de alterações. `fact` representa um fato em avaliação; `facts` permite referenciar correspondências/aliases. Para combinar fato e evento, usar múltiplas condições `all`, atribuindo alias ao fato e comparando na condição do evento. Não inventar persistência global nem usar facts como lock distribuído.

```yaml
- name: Usar estado homologado
  condition:
    all:
      - facts.policy << fact.policy.host is defined
      - event.payload.host == facts.policy.policy.host
    timeout: 30 seconds
  action:
    debug:
      msg: "Estado correspondente"
```

Fixture de teste deve inserir o fato pelo mecanismo suportado (`set_fact` ou outro fluxo válido), e não tratá-lo automaticamente como evento comum. Validar expiração e persistência conforme configuração/versionamento do AAP, sem generalizar.

## 7. Throttling, regras e capacidades complementares

Throttling é configuração da regra, não um operador de expressão. A documentação consultada limita os três modos a single condition (que pode ser uma expressão `and`/`or`). Não permitir combiná-los indiscriminadamente com `all`, `any` ou `not_all`.

| Modo | Comportamento | Uso |
|---|---|---|
| `once_within` | Reação imediata e supressão de repetições equivalentes na janela. | Alertas repetitivos por host/serviço. |
| `once_after` | Aguarda a janela e entrega matches únicos à ação. | Consolidar notificações ou execuções. |
| `accumulate_within` | Dispara ao atingir threshold de matches conforme agrupamento; janela insuficiente não dispara. | Evitar intervenção baseada em ocorrências isoladas. |
| `group_by_attributes` | Define atributos de unicidade dos eventos conforme semântica do motor. | Distinguir servidores, recursos e tipos de evento. |

O editor exige `group_by_attributes`, duração positiva, unidade suportada (milliseconds, seconds, minutes, hours, days) e threshold inteiro positivo quando aplicável. Explicar que `accumulate_within` não é um contador genérico de repetições por host: o comportamento depende das chaves de unicidade e deve ser demonstrado com fixtures de duplicidade e chaves distintas. Não prometer janela independente por chave sem validação. `once_after` e `accumulate_within` podem fornecer múltiplos matches à ação; validar o namespace e o payload de saída. Throttling não garante exactly-once, deduplicação persistente, idempotência ou exclusão mútua.

```yaml
- name: Resposta de disco
  condition: event.payload.alert == "disk_full" and event.payload.disk_usage >= 95
  throttle:
    once_within: 30 minutes
    group_by_attributes:
      - event.payload.host
      - event.payload.filesystem
  action:
    debug:
      msg: "Intervencao selecionada"
```

### Capacidades complementares

| Área | Capacidade nativa ou proposta | Valor operacional |
|---|---|---|
| Rules / rulesets | Múltiplas regras, nomes únicos, `enabled`, fontes, variáveis e TTL conforme schema. | Organizar e evoluir respostas. |
| Event filters | Encadear filtros suportados da versão/collection. | Normalizar payload, enriquecer metadados ou descartar eventos. |
| Actions | `debug`, `print_event`, `run_job_template`, `run_workflow_template`, `set_fact`, `retract_fact`, `post_event` e outras ações verificadas. | Selecionar respostas e manter estado. |
| Feedback | Parâmetros de retorno de artifacts, `post_events`/`set_facts` nas ações compatíveis. | Realimentar regras com resultados quando suportado. |
| Retry | `retry`, `retries`, `delay` conforme ação e versão. | Tratar falhas transitórias sem loops ilimitados. |
| Concurrency | `execution_strategy: sequential/parallel` e `lock` nas ações compatíveis. | Paralelizar ações independentes, serializar conflitos no escopo do ruleset. |
| Sources | Catálogo de plugins e parâmetros obtido da collection/versão. | Configurar ingestão compatível com o ambiente. |

Não confundir feedback de resultados com confirmação de consumo/persistência de Kafka. O lock do motor não é global entre activations; ações que apenas submetem jobs assíncronos exigem análise de duração efetiva do bloqueio. Retry não substitui idempotência. Ações CLI, como `run_playbook`, não devem ser oferecidas como equivalentes de ações suportadas no AAP gerenciado. Consulte [R2–R6] e verifique cada ação e parâmetro antes de habilitar na UI.

## 8. Action Builder e múltiplos rulesets

O usuário deve conseguir criar, editar, duplicar, desabilitar, mover e excluir regras; nomear rulesets e configurar fontes. Manter identificador interno estável independente do nome YAML. Não presumir que regras sejam uma cadeia if/else exclusiva: mais de uma regra pode corresponder ao evento. Detectar sobreposição evidente e testar conflitos de ação, sem afirmar que análise estática garante exclusividade.

Action Builder: seletor de tipo, parâmetros obrigatórios, ajuda, variáveis literais e referências, preview da ação e política de sandbox. Para AAP, futuro seletor de organização, Job Template e Workflow Template via APIs autorizadas. Configurar `job_args`/extra vars somente segundo o schema da ação; não inventar propriedades. Usar credenciais por referência; nunca exportar segredo para YAML, logs ou fixtures. Suportar formas de ação simples/múltipla conforme versão.

## 9. YAML Editor, modelo intermediário e validação

### 9.1 Fonte única de verdade

Recomendação: representação estruturada (AST/IR) da regra, sincronizada com YAML. O catálogo de capacidades é versionado e compartilhado entre UI, validador e backend. Não construir YAML por concatenação de strings de entrada arbitrária. Utilizar serializer YAML, preservar tipos e tratar aspas/escapes. Para edição manual, parse seguro e preservação de nós não reconhecidos (modo código) ou recusa explícita da conversão visual.

Modelo conceitual (pseudo TypeScript, não schema do EDA):

```ts
type Path = { namespace: 'event' | 'events' | 'fact' | 'facts' | 'vars'; segments: (string | number)[] };
type Operand = { kind: 'literal'; value: unknown } | { kind: 'path'; path: Path } | { kind: 'arithmetic'; op: '+' | '-' | '*'; lhs: Operand; rhs: Operand };
type Expr =
  | { kind: 'comparison'; op: string; lhs: Operand; rhs: Operand }
  | { kind: 'test'; op: string; lhs: Operand; args: Operand[] }
  | { kind: 'boolean'; operand: Operand }
  | { kind: 'group'; op: 'and' | 'or'; children: Expr[] }
  | { kind: 'not'; child: Expr }
  | { kind: 'raw'; expression: string };
type Condition = { mode: 'single'; expr: Expr } | {
  mode: 'all' | 'any' | 'not_all'; matches: { id: string; alias?: string; expr: Expr }[]; timeout?: string
};
```

Cada operador no registry contém ID estável, token/sintaxe, aridade, tipos, suboperadores, constraints, semântica resumida, capability flags, exemplos, testes e URL de referência. Versão alvo define o catálogo disponível, não apenas um texto no cabeçalho.

### 9.2 Camadas de validação

1. JSON/YAML bem formados e schema estrutural.
2. Expressões, operadores, tipos, referências, aliases e escopo.
3. Compatibilidade com versão, source, action e target (CLI ou AAP).
4. Validação pelo motor real em sandbox, com timeout e classificação de falhas.
5. Teste de comportamento com eventos e expectativas.
6. Gate de publicação: revisão, políticas, riscos e diff.

Distinguir warning, erro bloqueante, funcionalidade não verificada e resultado de execução. Não chamar preview JavaScript de validação nativa. Exibir linha/coluna quando disponíveis, sem fabricar localização de erro.

## 10. Test Lab — simulação e motor real

### 10.1 Dois níveis explícitos

**Quick Preview:** resposta imediata no browser para subconjunto de operadores; não autoritativa, sem equivalência garantida. Se não suportado, indicar `REQUIRES ENGINE` em vez de falso negativo.

**Engine Test:** execução em container isolado com versão fixada de `ansible-rulebook`, collections e runtime compatíveis. Usar source de teste documentado, como `eda.builtin.generic`, quando apropriado, ou adaptador de replay controlado com eventos/tempo. Consultar [R4] e [R7]. A engine deve receber o evento equivalente ao produzido pelo source real, sem dupla camada `payload`.

### 10.2 Segurança da execução

- Criar cópia temporária do Rulebook para teste; jamais modificar o original silenciosamente.
- No modo match-only, substituir ações externas por instrumentação segura (`debug` ou equivalente verificado), mantendo condições e throttling. Informar que isso não testa a execução real das ações e pode alterar temporização/feedback.
- Testes que dependam de facts, eventos internos e artifacts precisam de harness específico e ações locais permitidas; simular respostas externas com fixtures, sem acesso a produção.
- Bloquear por padrão chamadas ao AAP, shell, plugins arbitrários, redes externas e credenciais reais. Não confiar apenas na substituição textual de ações; utilizar ambiente isolado, allowlist, usuário sem privilégios, filesystem restrito, limites CPU/memória/tempo e política de rede.
- Usar subprocesso sem shell e caminhos controlados. Coletar logs estruturados disponíveis, sanitizados, e identificar engine/profile/hash do Rulebook.
- Encerrar workers e remover temporários em cancelamento, timeout e conclusão.

### 10.3 Testes e timeline

Cada teste deve possuir nome, fixture(s), timestamps relativos, variáveis, fatos iniciais, expectativas de acionamento por regra, contagem esperada, ausência de ações não autorizadas e limite temporal. Permitir replay, alteração de intervalos, inversão da ordem, duplicação, campos ausentes, mudança de tipo e burst.

```text
00s  disk_full / host A       → MATCH ou WAITING (depende da regra)
05s  disk_full / host A       → THROTTLED, se evidência disponível
10s  service_down / host B    → não deve correlacionar com host A
20s  service_down / host A    → MATCH para a regra de correlação
```

Estados propostos: `MATCH`, `NO_MATCH`, `WAITING`, `THROTTLED`, `TIMEOUT`, `ERROR`, `NOT_OBSERVABLE`, `REQUIRES_ENGINE`. Não presumir que a engine emita todos esses estados de forma nativa. Identificar resultado observado diretamente, derivado de instrumentação ou inferido; se não for possível explicar um estado, usar `NOT_OBSERVABLE`. O mesmo cuidado vale para resultados por condição individual: instrumentação auxiliar não é prova de trajetória interna do motor.

### 10.4 Matriz de conformidade mínima

| Grupo | Testes obrigatórios |
|---|---|
| Comparação | Cada operador positivo/negativo, int/float, valores extremos e tipo divergente. |
| Booleanos | AND/OR/NOT, precedência, grupos aninhados e booleanos literais. |
| Aritmética | Soma, subtração, multiplicação, operandos de campos e variáveis. |
| Caminhos | Objeto, chave especial, índice positivo/negativo, inexistente, null. |
| Listas | Cada operador de pertencimento, seleção e suboperador, lista vazia e objeto sem chave. |
| Strings | Prefixo, busca, regex, negação, case sensitivity, escape e padrão inválido. |
| Multi-event | `all`, `any`, `not_all`, alias, hosts distintos, ordem invertida, timeout e ausência completa. |
| Facts/vars | Fato presente/ausente, set/retract, alias e variável inexistente. |
| Throttling | Todos os modos, threshold, duplicatas e chaves distintas, expiração e combinação inválida. |
| Segurança | YAML malicioso, payload grande, regex cara, tentativa de ação externa, credenciais nos logs. |
| Round-trip | YAML → IR → YAML com equivalência semântica, preservação de conteúdo desconhecido. |

## 11. Arquitetura proposta de software

```mermaid
flowchart TD
    A[Webhook de laboratorio / JSON / Fixtures] --> B[Event Receiver]
    B --> C[Event Store]
    C --> D[Event Explorer]
    D --> E[Visual Rule Builder]
    E <--> F[Versioned Capability Registry + IR]
    F --> G[YAML Serializer + Validator]
    G --> H[Isolated Test Runner]
    C --> H
    H --> I[ansible-rulebook + pinned Decision Environment]
    I --> J[Test Results and Timeline]
    G --> K[Export / Git Review]
    K -. publicação aprovada .-> L[AAP]
```

| Camada | Tecnologia sugerida | Observações |
|---|---|---|
| Frontend | React + TypeScript + Vite | UI componentizada, acessível, sem dependência de internet para edição local. |
| Editor | Monaco Editor ou CodeMirror | JSON/YAML, syntax highlighting, diff e autocomplete. Escolher após spike. |
| IR/Schema | TypeScript + JSON Schema/Zod; equivalente no backend | Uma definição versionada compartilhada ou gerada; evitar drift. |
| Backend | Python + FastAPI | API, validação, ingestão, testes e integração futura. |
| YAML | Bibliotecas seguras, e.g. ruamel.yaml no backend | Preservação de conteúdo; sem execução de tags customizadas. |
| Banco | SQLite no MVP; PostgreSQL quando multiusuário | Migrações, retenção, índices e isolamento por workspace. |
| Engine runner | Podman / containers OCI | Runtime real, versões fixas, execução restrita. |
| Testes frontend | Vitest + Playwright | Unitários, interação JSON → condition, acessibilidade. |
| Testes backend | pytest | API, schema, segurança e conformidade real. |
| Versionamento | Git | Exportar arquivos; depois branches/PRs. |
| Deployment | Local-first; depois container ou OpenShift | Não impor Kubernetes para o MVP. |

Considerar Mac Apple Silicon como ambiente de desenvolvimento. Verificar disponibilidade de imagens arm64 e dependências do motor (incluindo Java quando exigido pela versão). Se necessário, executar um ambiente Linux compatível com arquitetura suportada. Não escolher versão de engine ou imagem apenas por tag `latest`.

### 11.1 Entidades sugeridas

- Workspace, EngineProfile, Capability, SourceProfile, EventSample, FieldObservation.
- Rulebook, Ruleset, Rule, ConditionIR, ThrottleConfig, ActionConfig.
- TestSuite, TestCase, ReplayEvent, ExpectedAssertion, TestRun, TestResult, Evidence.
- Revision, ExportArtifact, AuditEntry, CredentialReference (fase enterprise).

Metadados do Studio separados do YAML nativo. Fixtures e expectativas exportáveis junto do Rulebook. Persistir hash, versão e perfil em cada TestRun; resultados reproduzíveis e auditáveis.

### 11.2 API proposta (não existente)

| Método/rota | Responsabilidade |
|---|---|
| `POST /api/workspaces` | Criar workspace. |
| `GET /api/engine-profiles` | Perfis de compatibilidade disponíveis. |
| `GET /api/capabilities?profile=...` | Catálogo versionado de condições e ações. |
| `POST /api/events/import` | Validar/importar fixture. |
| `POST /ingest/{source_id}` | Webhook de laboratório com autenticação e rate limit. |
| `GET /api/events` | Lista filtrada/paginada. |
| `GET /api/events/{id}/fields` | Caminhos e tipos. |
| `POST /api/fields/statistics` | Frequência, cardinalidade e presença. |
| `POST /api/rulebooks/parse` | YAML para IR, com diagnósticos. |
| `POST /api/rulebooks/render` | IR para YAML. |
| `POST /api/rulebooks/validate` | Validação estrutural e de compatibilidade. |
| `POST /api/test-runs` | Iniciar teste isolado. |
| `GET /api/test-runs/{id}` | Status, evidência e resultado. |
| `POST /api/test-runs/{id}/cancel` | Cancelar worker. |
| `GET /api/test-runs/{id}/stream` | SSE opcional para logs/timeline. |

Usar OpenAPI, limites e autenticação por perfil. A lista é desenho do Studio, não endpoints do AAP. Endpoints reais do AAP deverão ser descobertos/documentados por versão; integração somente com acesso autorizado.

## 12. Segurança e governança

Local por padrão; nenhuma transmissão externa de eventos sem autorização. Autenticar webhooks, limitar tamanho, frequência e retenção. Sanitizar HTML/logs para prevenir XSS, validar JSON/YAML e bloquear execução arbitrária. Redigir segredos e PII (headers, tokens, passwords, dados de clientes). RBAC e isolamento por organização quando multiusuário. TLS e armazenamento protegido. Manter trilha de auditoria das importações, execuções e publicações. Exportar com opção de anonimização. Não usar dados reais de clientes em demos ou fixtures públicas.

Para IA futura, tornar opt-in, exibir os dados que serão enviados e manter revisão humana. A IA pode sugerir condições e explicar regras, mas não deve aprovar nem executar intervenções em produção.

## 13. Roadmap e prioridades

| Fase | Entregáveis | Critério de saída |
|---|---|---|
| P0 — Spike | Verificar versões, source de teste, capacidade de sandbox e retorno de resultados. | Prova de execução isolada com um match positivo e outro negativo. |
| P1 — Event Explorer + Builder | JSON clicável, menu contextual, paths, grupos booleanos, catálogo completo de operadores da versão alvo, preview YAML, export. | Usuário constrói condições sem digitar YAML; cobertura unitária do catálogo. |
| P2 — Advanced Builder | Multi-event, aliases, timeout, vars/facts, throttling, ações, regras/rulesets e avisos de compatibilidade. | Exportar estruturas corretas e impedir combinações incompatíveis. |
| P3 — Engine Test Lab | Runner real, fixtures, replay, timeline, asserts e regressão. | Matriz de conformidade passa no perfil suportado; nenhuma ação externa executada. |
| P4 — Integrações | Git, importação/exportação ampliada, APIs do AAP em leitura, revisão e publicação. | Permissões e auditabilidade verificadas. |
| P5 — Enterprise | RBAC, workspaces, PostgreSQL, retenção, telemetria, integração corporativa. | Testes de segurança, isolamento, disponibilidade e carga. |

O catálogo de Conditions é requisito de produto desde P1; a execução real de todos os operadores e comportamentos temporais é critério de P3. Priorizar a fatia vertical completa (evento → condição → YAML → engine → resultado) antes de ampliar integrações externas.

### 13.1 Critérios de aceite específicos

- Ao passar o mouse ou focar um campo JSON, mostrar path, tipo e valor. Ao clicar, preencher o builder.
- Permitir selecionar campo em árvore de objetos e arrays, incluindo chaves especiais.
- Usuário pode montar qualquer operador documentado habilitado no perfil, com operandos tipados, sem escrever YAML manualmente.
- Grupos AND/OR/NOT editáveis e distinção explícita de single/multi-event.
- Atributos selecionáveis como aliases/chaves quando aplicável, sem inventar sintaxe.
- Exportação YAML válida para fixtures testadas; validação e erros acionáveis.
- Nenhum teste local deve lançar uma remediação real. A UI distingue preview e resultado nativo.
- Cada operador tem ajuda contextual, exemplo, benefício, restrições e referência.
- Trocar perfil desabilita ou sinaliza recursos não suportados; não altera silenciosamente regras existentes.
- Testes de regressão podem ser reproduzidos com o mesmo perfil e fixtures.

### 13.2 Métricas de sucesso propostas

Tempo para criar primeira regra; tempo para evoluir regra existente; percentual de condições construídas visualmente; taxa de sucesso da validação de YAML; cobertura de conformidade; regressões detectadas antes da publicação; tempo de teste; satisfação dos desenvolvedores. Definir baseline antes de estabelecer metas numéricas. Jobs disparados não são equivalentes a incidentes resolvidos.

## 14. Estrutura de repositório sugerida

```text
eda-rulebook-studio/
├── AGENTS.md
├── README.md
├── docs/
│   ├── product-spec.md
│   ├── architecture.md
│   └── compatibility.md
├── prototype/
│   └── eda-rulebook-studio.html
├── frontend/
├── backend/
│   ├── app/
│   └── runner/
├── schemas/
├── capabilities/
├── fixtures/
│   ├── events/
│   └── rulebooks/
├── tests/
│   ├── unit/
│   ├── conformance/
│   └── e2e/
├── containers/
└── compose.yaml
```

Usar este próprio Markdown como `docs/product-spec.md` ou como briefing único na raiz. Separar os módulos quando iniciar a implementação. Licença, governança open source, marca e eventual publicação corporativa precisam de decisão explícita do responsável; não presumir aprovação da Red Hat.

## 15. Instrução inicial para o Codex

> Atue como engenheiro full-stack e arquiteto especializado em Event-Driven Ansible, ansible-rulebook, UX de ferramentas de desenvolvimento e segurança de execução. Leia integralmente este documento e inspecione o protótipo HTML incorporado. Não trate o protótipo como código de produção. Primeiro proponha um plano incremental e verifique a documentação oficial e a versão do motor escolhida. Construa um registry versionado de capacidades, uma representação intermediária tipada e um Event Explorer clicável. Preserve a experiência de seleção de atributos, ajuda contextual e geração de YAML. Implemente testes de conformidade com o motor real, sem executar ações externas. Priorize uma fatia vertical funcional e depois complete o catálogo, correlação, throttling e replay. Não invente operadores nem capacidades do AAP; registre decisões, incompatibilidades, testes realizados e limitações. Use português brasileiro na documentação, mantendo nomes técnicos e código em inglês. Não publique repositórios nem altere ambientes externos sem autorização.

## 16. Estado real do protótipo e lacunas

O HTML original, incorporado no apêndice, foi inspecionado estaticamente. Possui amostras de disco/incidente/rede, editor JSON, seleção de atributos, caminhos e tipos, catálogo de operações, expressões livres, modos single/all/any/not_all, aliases, timeout, throttling, ações, geração/cópia/exportação de YAML e avaliação local de parte das condições.

Não há backend, captura real, integração AAP/Git, replay temporal, motor nativo, RBAC ou testes de conformidade. O agrupamento booleano original é sequencial, não uma árvore arbitrária de grupos. Aritmética e referências externas não têm avaliação local completa. Arrays, null, padrões e campos ausentes precisam de validação semântica; a implementação JavaScript não é equivalente ao motor. A interface original não valida todas as combinações nem a totalidade do schema. Há risco de manter o evento anterior após JSON inválido na função de parsing; corrigir para bloquear testes com estado inválido. Restringir acesso a propriedades herdadas do objeto e garantir que chaves especiais e paths sejam interpretados corretamente. A geração de YAML por concatenação deverá ser substituída por serializer. Nenhum resultado de teste em navegador ou `ansible-rulebook` foi comprovado nesta consolidação.

O código a seguir é preservado como referência de design e interação, sem correções silenciosas. Se houver divergência entre o código original e a especificação, tratar a especificação validada e a documentação da versão alvo como fonte de verdade.

## 17. Referências técnicas

Consultas oficiais feitas em 8 de dezembro de 2026. Links `latest` podem mudar; fixar versão antes de implementar. Referências de produto devem ser comparadas com o Decision Environment efetivo. O catálogo e os exemplos neste documento são síntese de engenharia, não transcrição do manual.

### Ansible Rulebook — referências normativas

- [R1 — Conditions][R1]: operadores, tipos, paths, lógica, múltiplos eventos, aliases, timeout, throttling e listas.
- [R2 — Rules][R2]: estrutura de regras e controle de habilitação.
- [R3 — Rulebooks][R3]: rulesets, fontes, estratégia de execução e configurações.
- [R4 — Event Sources][R4]: plugins, sources de teste e interface de ingestão.
- [R5 — Event Filters][R5]: filtragem e transformação dos eventos.
- [R6 — Actions][R6]: ações e parâmetros compatíveis, locks e feedback.
- [R7 — Usage][R7]: opções da CLI e execução do motor.
- [R8 — Events and Facts][R8]: semântica de eventos, fatos e dados encaminhados a ações.
- [R9 — Getting started][R9]: funcionamento do motor e exemplos de webhook.
- [R10 — Índice da documentação][R10]: navegar por versões e recursos.

### Red Hat AAP — contexto de implantação

- [R11 — AAP 2.7: Event Streams][R11]: ingestão de eventos externos e configuração de roteamento.
- [R12 — AAP 2.7: Rulebook Activations][R12]: projetos, Decision Environments, credenciais e opções de ativação.
- [R13 — AAP 2.7: EDA overview][R13]: contexto e conceitos de administração.
- [R14 — AAP 2.7: documentação][R14]: referência do produto e compatibilidade.
- [R15 — AAP 2.7: definição de rulebooks][R15]: conceitos de regras.

### Repositórios e ferramentas — pontos de partida para o desenvolvimento

Estes links adicionais são referências de implementação sugeridas; não representam confirmação de compatibilidade ou auditoria de todas as versões.

- [ansible-rulebook — código-fonte](https://github.com/ansible/ansible-rulebook)
- [ansible.eda — collection](https://github.com/ansible/event-driven-ansible)
- [Ansible Galaxy — ansible.eda](https://galaxy.ansible.com/ui/repo/published/ansible/eda/)
- [React](https://react.dev/)
- [TypeScript](https://www.typescriptlang.org/docs/)
- [Monaco Editor](https://microsoft.github.io/monaco-editor/)
- [CodeMirror](https://codemirror.net/)
- [FastAPI](https://fastapi.tiangolo.com/)
- [Podman](https://docs.podman.io/)
- [JSON Schema](https://json-schema.org/)
- [Playwright](https://playwright.dev/)
- [pytest](https://docs.pytest.org/)

[R1]: https://docs.ansible.com/projects/rulebook/en/latest/conditions.html
[R2]: https://docs.ansible.com/projects/rulebook/en/latest/rules.html
[R3]: https://docs.ansible.com/projects/rulebook/en/latest/rulebooks.html
[R4]: https://docs.ansible.com/projects/rulebook/en/latest/sources.html
[R5]: https://docs.ansible.com/projects/rulebook/en/latest/filters.html
[R6]: https://docs.ansible.com/projects/rulebook/en/latest/actions.html
[R7]: https://docs.ansible.com/projects/rulebook/en/latest/usage.html
[R8]: https://docs.ansible.com/projects/rulebook/en/latest/events_and_facts.html
[R9]: https://docs.ansible.com/projects/rulebook/en/latest/getting_started.html
[R10]: https://docs.ansible.com/projects/rulebook/en/latest/
[R11]: https://docs.redhat.com/en/documentation/red_hat_ansible_automation_platform/2.7/administer-assembly_simplified_event_routing
[R12]: https://docs.redhat.com/en/documentation/red_hat_ansible_automation_platform/2.7/administer-assembly_eda_rulebook_activations
[R13]: https://docs.redhat.com/en/documentation/red_hat_ansible_automation_platform/2.7/administer-assembly_eda_user_guide_overview
[R14]: https://docs.redhat.com/en/documentation/red_hat_ansible_automation_platform/2.7
[R15]: https://docs.redhat.com/en/documentation/red_hat_ansible_automation_platform/2.7/get_started-con_gs_define_events_rulebooks

---

## Apêndice A — Protótipo HTML original completo

Para reconstruir a demonstração, copie apenas o conteúdo do bloco abaixo para `prototype/eda-rulebook-studio.html` e abra localmente no navegador. Este é o código original preservado, e não uma versão revisada ou validada. Não há necessidade de baixar outro arquivo para obter o código.

````html
<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>EDA Rulebook Studio</title><style>
:root{font:14px system-ui;color:#e6e8eb;background:#14171c;--border:#343a44;--muted:#a5aeba;--red:#ef4747}*{box-sizing:border-box}body{margin:0}header{padding:17px 22px;background:#20242b;border-bottom:1px solid var(--border);display:flex;align-items:center;gap:15px}header b{font-size:20px}small,.muted{color:var(--muted)}main{padding:16px;display:grid;grid-template-columns:minmax(290px,1fr) minmax(400px,1.5fr);gap:12px}.panel{background:#1e2229;border:1px solid var(--border);border-radius:9px;overflow:hidden}.head{padding:12px 14px;border-bottom:1px solid var(--border);font-weight:650;display:flex;justify-content:space-between;align-items:center}.body{padding:14px}input,select,textarea,button{font:inherit;color:inherit;background:#292e37;border:1px solid #454c58;border-radius:5px;padding:8px;min-width:0}button{cursor:pointer}button:hover{border-color:var(--red)}button.primary{background:#cb2429;border-color:#cb2429}textarea{width:100%;font:12px/1.55 monospace;resize:vertical}select{max-width:100%}.row{display:flex;gap:7px;flex-wrap:wrap;align-items:center;margin:8px 0}.row>*{min-width:0}label{display:block;color:var(--muted);font-size:12px;margin:8px 0 4px}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.6 monospace;margin:0}.tree{font:12px/1.8 monospace;overflow:auto;padding:10px;background:#15181e;border-radius:6px}.node{display:block;width:100%;text-align:left;border:0;background:none;padding:2px 4px;white-space:pre;border-radius:3px;font:inherit}.node:hover{background:#303742;color:white}.key{color:#8ac4ff}.value{color:#b5dca5}.type{color:#8d98a8}.expr{background:#171a20;border:1px solid var(--border);border-radius:6px;padding:11px;margin-top:8px;overflow-wrap:anywhere}.expr code{font:12px monospace;color:#c6dbf7}.tag{font-size:11px;color:#ff9696;border:1px solid #704040;padding:3px 6px;border-radius:4px}.condition{display:flex;gap:8px;align-items:center;margin:7px 0}.condition code{flex:1;overflow-wrap:anywhere}.condition button{padding:4px 8px}.full{grid-column:1/-1}.help{padding:10px;background:#282d36;border-left:3px solid #ef4747;font-size:12px;line-height:1.5}.good{color:#8be1a7}.warn{color:#ffd18a}.bad{color:#ff9494}h3{font-size:14px;margin:15px 0 8px}hr{border:0;border-top:1px solid var(--border);margin:15px 0}@media(max-width:850px){main{grid-template-columns:1fr}.full{grid-column:auto}}a{color:#9bc9ff} .grow{flex:1}
</style><header><b><span style="color:#ef4747">◆</span> EDA Rulebook Studio</b><span class="tag">PROTÓTIPO LOCAL</span><small>Event Explorer / Condition Builder</small></header><main>
<section class="panel"><div class="head">01 · Event Explorer <small>JSON interativo</small></div><div class="body"><div class="row"><select id="sample" class="grow"><option value="disk">Datadog · disco cheio</option><option value="incident">ServiceNow · incidente</option><option value="network">Zabbix · rede</option></select><button id="load">Carregar exemplo</button></div><textarea id="payload" rows="10" spellcheck="false"></textarea><div class="row"><button id="parse">Interpretar JSON</button><small id="parseState"></small></div><label>Clique em qualquer campo para construir a condição. Passe o mouse para ver caminho e tipo.</label><div id="tree" class="tree"></div><div class="row"><button id="useGroup">+ Usar campo no throttling</button><button id="useRef">Copiar caminho</button></div><div id="detail" class="help">Selecione um atributo do evento.</div></div></section>
<section class="panel"><div class="head">02 · Condition Builder <a href="https://docs.ansible.com/projects/rulebook/en/latest/conditions.html" target="_blank">Documentação ↗</a></div><div class="body"><label>Modo de avaliação</label><select id="mode" style="width:100%"><option value="single">Single event — avaliar um evento</option><option value="all">all — combinar múltiplos eventos</option><option value="any">any — alternativas de eventos</option><option value="not_all">not_all — detectar ausência parcial</option></select><div id="modeHelp" class="help" style="margin-top:8px"></div><label>Campo / expressão (event, vars, fact, events, facts)</label><input id="field" style="width:100%" value="event.payload.disk_usage"><div class="row"><select id="op" class="grow"></select><select id="kind"><option value="literal">Valor literal JSON</option><option value="ref">Referência / expressão</option></select></div><div id="extra"></div><label id="valLabel">Valor (texto entre aspas, número, boolean, null, lista)</label><input id="val" value="90" style="width:100%"><div class="row"><label><input type="checkbox" id="ignore"> Ignorar maiúsculas em regex</label><label><input type="checkbox" id="neg"> Negar expressão</label></div><div id="opHelp" class="help"></div><div class="expr"><code id="preview"></code></div><div class="row"><select id="join"><option>and</option><option>or</option></select><input id="alias" placeholder="Alias do evento (opcional)" class="grow"><button id="add" class="primary">+ Adicionar condição</button></div><label>Expressão livre / grupos avançados (parênteses, +, -, *, referências)</label><textarea id="raw" rows="2" placeholder='(event.payload.disk_usage > 90 and event.payload.environment == "prod") or event.payload.severity == "critical"'></textarea><div class="row"><button id="addRaw">+ Adicionar expressão livre</button></div><h3>Condições construídas</h3><div id="conditions"></div><div id="timeRow" class="row"><label>Timeout</label><input id="timeout" value="5 minutes" placeholder="5 minutes"></div><div class="row"><button id="clear">Limpar condições</button><button id="test" class="primary">Testar evento atual</button></div><div id="result" class="help">A avaliação local é aproximada; não substitui ansible-rulebook.</div></div></section>
<section class="panel"><div class="head">03 · Throttling & Action</div><div class="body"><label>Controle de frequência (somente single event)</label><select id="throttle" style="width:100%"><option value="">Desativado</option><option>once_within</option><option>once_after</option><option>accumulate_within</option></select><div class="row"><input id="window" value="30 minutes" class="grow"><input id="threshold" type="number" min="1" value="5" style="width:85px" title="Threshold"></div><label>group_by_attributes (um caminho por linha)</label><textarea id="groups" rows="3">event.payload.host</textarea><label>Ação</label><select id="action"><option>debug</option><option>print_event</option><option>run_job_template</option><option>run_workflow_template</option></select><div class="row"><input id="template" value="Remediar disco cheio" class="grow"><input id="org" value="Operacoes" class="grow"></div><label>Nome da regra</label><input id="name" value="Resposta automatizada" style="width:100%"><div id="warnings" class="help" style="margin-top:10px"></div></div></section>
<section class="panel"><div class="head">04 · Generated Rulebook <button id="copy">Copiar YAML</button></div><div class="body"><pre id="yaml"></pre><div class="row"><button id="save">Exportar .yml</button><small id="copyState"></small></div><small>O arquivo gera um ruleset com source webhook. Não envia eventos nem executa jobs reais. Valide com a versão do Decision Environment.</small></div></section></main>
<script>
const $=id=>document.getElementById(id), samples={disk:{payload:{alert:'disk_full',host:'rhel-prod-01',environment:'production',severity:'critical',disk_usage:96,maintenance:false,tags:['linux','payments'],filesystems:[{mount:'/var',usage:96},{mount:'/tmp',usage:45}],message:'Disk usage exceeded threshold'}},incident:{payload:{number:'INC001234',host:'rhel-prod-01',priority:2,state:'new',category:'infrastructure',ci:{name:'payments',criticality:'high'},tags:['production','linux']}},network:{payload:{host:'switch-01',severity:4,interfaces:[{name:'eth0',status:'down'},{name:'eth1',status:'up'}],message:'Link down',recovered:false}}};
const catalog=[['==','Igual','Compara valores do mesmo tipo.'],['!=','Diferente','Exclui um valor específico.'],['>','Maior','Aciona acima de um limite numérico.'],['>=','Maior ou igual','Inclui o limite definido.'],['<','Menor','Detecta valores abaixo de um limite.'],['<=','Menor ou igual','Inclui o limite inferior.'],['in','Está na lista','Compara um valor com uma lista permitida.'],['not in','Não está na lista','Exclui valores de uma lista.'],['contains','Lista contém','Verifica a presença de um elemento na lista.'],['not contains','Lista não contém','Verifica ausência de um elemento.'],['is defined','Existe','Verifica se o atributo está presente.'],['is not defined','Não existe','Use com cuidado: combine com outra condição.'],['is match','Padrão no início','Regex a partir do início do texto.'],['is not match','Não começa com padrão','Negação do match.'],['is search','Busca textual','Regex em qualquer parte do texto.'],['is not search','Não encontra padrão','Negação da busca.'],['is regex','Expressão regular','Avalia um padrão regex.'],['is not regex','Não corresponde ao regex','Negação do regex.'],['is select','Selecionar item de lista','Algum item da lista satisfaz o teste.'],['is not select','Negar seleção de item','Nenhum item satisfaz o teste.'],['is selectattr','Selecionar atributo de objetos','Algum objeto da lista satisfaz o teste no atributo.'],['is not selectattr','Negar seleção de atributo','Nenhum objeto satisfaz o teste.'],['boolean','Booleano direto','Verifica um campo booleano verdadeiro.']];
let data={}, selected='event.payload.disk_usage', items=[]; const Q=JSON.stringify; const type=x=>x===null?'null':Array.isArray(x)?'array':typeof x; const path=(p,k)=>typeof k==='number'?p+'['+k+']':/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)?p+'.'+k:p+'['+Q(k)+']';
function load(){ $('payload').value=JSON.stringify(samples[$('sample').value],null,2); parse(); }function parse(){try{data=JSON.parse($('payload').value);if(!data||typeof data!=='object')throw Error('Use um objeto JSON');$('parseState').textContent='JSON válido'; $('tree').replaceChildren();walk(data,'event',0,'event');}catch(e){$('parseState').textContent='Erro: '+e.message;}}
function walk(v,p,d,k){let b=document.createElement('button');b.className='node';b.style.paddingLeft=4+d*14+'px';b.title=p+' · '+type(v)+' · '+Q(v);let s=document.createElement('span');s.className='key';s.textContent=k+': ';b.append(s);let a=document.createElement('span');a.className='value';a.textContent=type(v)==='object'?'{…}':Array.isArray(v)?'['+v.length+' itens]':Q(v);b.append(a);b.onclick=()=>{selected=p;$('field').value=p;$('detail').textContent=p+' · '+type(v)+' · '+Q(v);$ ('val').value=Q(v);let o=Array.isArray(v)?(v.some(x=>x&&typeof x==='object')?'is selectattr':'contains'):typeof v==='boolean'?'boolean':'==';$('op').value=o;operator();refresh();};$('tree').append(b);if(v&&typeof v==='object')Object.entries(v).forEach(([k,x])=>walk(x,path(p,Array.isArray(v)?+k:k),d+1,k));}
$('op').innerHTML=catalog.map(x=>'<option value="'+x[0].replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;')+'">'+x[1]+' · '+x[0].replace(/</g,'&lt;')+'</option>').join('');$('op').value='>';
function operator(){let o=$('op').value;let old=$('subop')?.value||'>=', attr=$('attr')?.value||'usage';$('extra').replaceChildren();if(o.includes('select')){if(o.includes('selectattr')){let l=document.createElement('label');l.textContent='Atributo do objeto';let i=document.createElement('input');i.id='attr';i.value=attr;$('extra').append(l,i);i.oninput=refresh;}let l=document.createElement('label');l.textContent='Operador do teste';let s=document.createElement('select');s.id='subop';let list=['>','>=','<','<=','==','!=','match','search','regex'];if(o.includes('selectattr'))list.push('in','not in','contains','not contains');list.forEach(x=>s.add(new Option(x,x)));s.value=old;s.onchange=refresh;$('extra').append(l,s);}$('opHelp').textContent=catalog.find(x=>x[0]===o)[2];$('val').disabled=o.includes('defined')||o==='boolean';refresh();}
function literal(){let s=$('val').value.trim();if($('kind').value==='ref')return s;try{return Q(JSON.parse(s));}catch{return Q(s);}}
function spec(){return {field:$('field').value.trim(),op:$('op').value,rhs:literal(),kind:$('kind').value,sub:$('subop')?.value,attr:$('attr')?.value,ignore:$('ignore').checked,neg:$('neg').checked};}
function expr(s){let e=s.field,o=s.op;if(o==='boolean'){}else if(o.includes('defined'))e+=' '+o;else if(o.includes('select'))e+=' '+o+'('+(o.includes('selectattr')?Q(s.attr)+', ':'')+Q(s.sub)+', '+s.rhs+')';else if(/match|search|regex/.test(o))e+=' '+o+'('+s.rhs+', ignorecase='+s.ignore+')';else e+=' '+o+' '+s.rhs;return s.neg?'not ('+e+')':e;}
function add(raw){let alias=$('alias').value.trim();if(alias&&!/^[A-Za-z_][A-Za-z0-9_]*$/.test(alias)){alert('Alias inválido');return;}let s=spec();items.push({expr:raw||expr(s),spec:raw?null:s,join:$('join').value,alias});refresh();}
function combined(){return items.reduce((a,i,n)=>n?'('+a+' '+i.join+' '+i.expr+')':i.expr,'');}
function refresh(){let mode=$('mode').value;let s=spec();$('preview').textContent=expr(s);$('alias').disabled=mode==='single';$('join').disabled=mode!=='single';$('timeout').disabled=mode==='single';$('throttle').disabled=mode!=='single';$('modeHelp').textContent={single:'and/or/not combinam atributos do MESMO evento.',all:'Cada expressão corresponde a um evento distinto; aguarda todas. Use aliases events.nome.',any:'Dispara quando uma alternativa de evento corresponde; a ação usa events.',not_all:'Dispara ao expirar o timeout se apenas parte dos eventos esperados ocorrer.'}[mode];$('conditions').replaceChildren();items.forEach((i,n)=>{let r=document.createElement('div');r.className='condition';let c=document.createElement('code');c.textContent=(mode==='single'&&n?i.join+' ':mode!=='single'&&i.alias?'events.'+i.alias+' << ':'')+i.expr;let b=document.createElement('button');b.textContent='×';b.onclick=()=>{items.splice(n,1);refresh();};r.append(c,b);$('conditions').append(r);});let a=['---','- name: EDA Studio','  hosts: all','  sources:','    - ansible.eda.webhook:','        host: 0.0.0.0','        port: 5000','  rules:','    - name: '+Q($('name').value||'Rule')];let warn=[];if(!items.length)warn.push('Adicione pelo menos uma condição.');if(mode==='single')a.push('      condition: '+Q(combined()||'false'));else{a.push('      condition:','        '+mode+':');items.forEach(i=>a.push('          - '+Q((i.alias?'events.'+i.alias+' << ':'')+i.expr)));if($('timeout').value.trim())a.push('        timeout: '+Q($('timeout').value));else if(mode==='not_all')warn.push('not_all requer timeout.');if(items.length<2)warn.push('Configure pelo menos dois eventos para correlação.');}let th=$('throttle').value;if(th&&mode==='single'){let gs=$('groups').value.split('\n').map(x=>x.trim()).filter(Boolean);a.push('      throttle:','        '+th+': '+Q($('window').value));if(th==='accumulate_within')a.push('        threshold: '+Math.max(1,+$('threshold').value||1));a.push('        group_by_attributes:');gs.forEach(g=>a.push('          - '+Q(g)));if(!gs.length)warn.push('Informe group_by_attributes.');}else if(th)warn.push('Throttling não aplicado: incompatível com múltiplos eventos.');let ac=$('action').value;a.push('      action:','        '+ac+':');if(ac.startsWith('run_'))a.push('          name: '+Q($('template').value),'          organization: '+Q($('org').value));else if(ac==='debug')a.push('          msg: "Regra satisfeita"');else a[a.length-1]+=' {}';$('yaml').textContent=a.join('\n')+'\n';$('warnings').textContent=warn.join(' ')||'Prévia estrutural disponível. Validação do motor ainda necessária.';}
function get(p){if(!p.startsWith('event'))throw Error('Referência externa: requer motor real');let x=data, rest=p.slice(5);while(rest){let m=rest.match(/^\.([A-Za-z_][\w]*)|^\[(-?\d+|"(?:[^"\\]|\\.)*")\]/);if(!m)throw Error('Expressão avançada: requer motor real');let k=m[1]??JSON.parse(m[2]);if(typeof k==='number'&&k<0&&Array.isArray(x))k=x.length+k;x=x?.[k];rest=rest.slice(m[0].length);}return x;}
function cmp(a,o,b,ic=false){if(o==='is defined')return a!==undefined;if(o==='is not defined')return a===undefined;if(a===undefined)return false;switch(o){case 'boolean':return a===true;case '==':return a===b;case '!=':return a!==b;case '>':case '>=':case '<':case '<=':return typeof a==='number'&&typeof b==='number'&&({'>':a>b,'>=':a>=b,'<':a<b,'<=':a<=b}[o]);case 'in':case 'not in':if(!Array.isArray(b))throw Error('Valor deve ser uma lista');return b.includes(a)===(o==='in');case 'contains':case 'not contains':if(!Array.isArray(a))throw Error('Campo deve ser uma lista');return a.includes(b)===(o==='contains');default:if(/match|search|regex/.test(o)){if(typeof a!=='string')return false;let r=new RegExp((o.includes('match')?'^(?:'+b+')':b),ic?'i':'');return r.test(a)!==o.includes('not');}throw Error('Operador não simulado');}}
function evaluate(s){if(!s)throw Error('Expressão livre: requer ansible-rulebook');let a=get(s.field),b=s.kind==='ref'?get(s.rhs):JSON.parse(s.rhs||'null'),ok;if(s.op.includes('select')){if(!Array.isArray(a))throw Error('Seleção requer array');ok=a.some(v=>cmp(s.op.includes('selectattr')?v?.[s.attr]:v,s.sub,b));if(s.op.includes('not'))ok=!ok;}else ok=cmp(a,s.op,b,s.ignore);return s.neg?!ok:ok;}
$('test').onclick=()=>{let r=$('result');try{parse();if($('mode').value!=='single')throw Error('Correlação temporal precisa de sequência de eventos e motor real.');if(!items.length)throw Error('Adicione condições');let vals=items.map(i=>evaluate(i.spec));let ok=vals.reduce((a,b,n)=>n?(items[n].join==='and'?a&&b:a||b):b);r.className='help '+(ok?'good':'warn');r.textContent=(ok?'MATCH':'NO MATCH')+' · '+vals.map((v,i)=>'#'+(i+1)+' '+(v?'true':'false')).join(' · ')+' · Simulação local, sem throttling ou execução.';}catch(e){r.className='help warn';r.textContent=e.message;}};
$('op').onchange=operator;$('load').onclick=load;$('parse').onclick=parse;$('add').onclick=()=>add();$('addRaw').onclick=()=>{if($('raw').value.trim())add($('raw').value.trim());};$('clear').onclick=()=>{items=[];refresh();};$('useGroup').onclick=()=>{$('groups').value=[...new Set([...$('groups').value.split('\n').filter(Boolean),selected])].join('\n');refresh();};$('useRef').onclick=()=>navigator.clipboard?.writeText(selected).catch(()=>{$('detail').textContent=selected;});$('copy').onclick=async()=>{try{await navigator.clipboard.writeText($('yaml').textContent);$('copyState').textContent='Copiado';}catch{$('copyState').textContent='Selecione o YAML ou exporte o arquivo.';}};$('save').onclick=()=>{let url=URL.createObjectURL(new Blob([$('yaml').textContent],{type:'text/yaml'}));let a=document.createElement('a');a.href=url;a.download='rulebook.yml';a.click();URL.revokeObjectURL(url);};document.querySelectorAll('input,select,textarea').forEach(e=>{if(!['payload','op','sample'].includes(e.id))e.addEventListener('input',refresh);});load();operator();add();
</script></html>

````

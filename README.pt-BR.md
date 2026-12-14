# EDA Rulebook Studio

[English](README.md) · Português

Ferramenta visual para explorar eventos, montar rulebooks do Event-Driven Ansible e
testá-los no `ansible-rulebook` real, sem disparar nenhuma automação.

A ideia central: começar pelo evento, não pelo YAML. Você clica em um campo do JSON,
ele vira condição, o YAML aparece na hora e o teste roda no motor de verdade.

> Protótipo independente, sem vínculo oficial com a Red Hat nem com o projeto Ansible.
> Licença: Apache-2.0.

## O que já funciona (v0.2)

| Área | Estado |
|---|---|
| Event Explorer | Amostras, importação de JSON/lista/NDJSON, árvore clicável, filtro, presença e tipos do campo entre amostras, mascaramento de chaves com cara de segredo |
| Rule Builder | Várias regras, grupos `and`/`or`/`not` aninhados, 23 operadores com ajuda contextual, operandos tipados, referência a outro campo, `vars`, soma e subtração, expressão livre |
| Multi-evento | `all`, `any`, `not_all`, aliases, timeout, chave de correlação a partir de um campo |
| Throttling e ações | `once_within`, `once_after`, `accumulate_within`; `debug`, `print_event`, `run_job_template`, `run_workflow_template`, `set_fact`, `retract_fact`, `post_event` |
| YAML | Gerado por serializer a partir de uma IR tipada; validação estrutural com erros e avisos; exporta `.yml` e fixtures |
| Quick Preview | Avaliação aproximada no navegador; responde `? MOTOR` quando não tem certeza |
| Engine Test | Roda o rulebook no `ansible-rulebook` real, em ambiente isolado e sem rede, com replay dos eventos e ações externas removidas |
| Conformidade | 148 casos executados no motor upstream 1.4.0.dev81 e no `de-supported` do AAP 2.7 (1.3.0.dev1), com o mesmo resultado; a evidência fica em `tests/conformance/evidence/` |

O que ainda não existe: importar YAML de volta para o editor, webhook de captura,
integração com AAP e Git, RBAC, persistência no servidor. O roteiro completo está na
especificação.

## Rodar na máquina

Requisitos: Node 22+, Python 3.12 e Podman (para o Engine Test).

```bash
make setup
```

```bash
make dev
```

Abra http://127.0.0.1:8000. Sem Podman a interface funciona, só o Engine Test fica
indisponível.

## Testes

```bash
make test
```

```bash
make conformance
```

`make conformance` reexecuta a matriz inteira no motor (cerca de 1 minuto) e regrava a
evidência. Os testes unitários comparam o serializer e o Quick Preview com essa evidência:
o preview nunca pode contradizer o motor.

## OpenShift

A imagem leva interface, API e motor juntos. No cluster o backend roda o
`ansible-rulebook` como subprocesso do próprio pod; o isolamento vem do pod: sem token
de service account, filesystem somente leitura e NetworkPolicy sem egress.

```bash
make image
```

Depois envie a imagem ao registry do cluster e aplique `oc apply -k deploy/openshift/base`
no projeto `eda-rulebook-studio` (no OpenShift Local em Apple Silicon, use o overlay
`deploy/openshift/overlays/crc-apple-silicon`). A rota não tem autenticação: use só em laboratório.

## Estrutura

```text
frontend/src/core/   IR, catálogo, caminhos, serializer, validação, preview e matriz de casos
frontend/src/ui/     interface React
backend/app/         API FastAPI
backend/runner/      execução no motor (podman ou local), source de replay, conformidade
capabilities/        perfis do motor (imagem fixada por digest)
tests/conformance/   casos compilados e evidência do motor
deploy/openshift/    manifestos
docs/                especificação original, compatibilidade e achados
prototype/           HTML original, preservado como referência
```

## Segurança do teste

- O rulebook enviado não é alterado; o teste usa uma cópia temporária.
- As sources viram um replay local. Só ficam as ações que mexem no estado do próprio
  motor (`debug`, `print_event`, `set_fact`, `retract_fact`, `post_event`); qualquer outra é removida.
- Container sem rede, somente leitura, sem capabilities, com limite de memória, de
  processos e de tempo. No OpenShift, NetworkPolicy sem egress.
- YAML lido com loader seguro. Limites de quantidade e tamanho de eventos.

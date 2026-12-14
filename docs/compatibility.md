# Compatibilidade e achados no motor

Tudo aqui foi executado, não deduzido.

| Item | `upstream-1.3.2` (padrão) | `aap-2.7-de-supported` | `upstream-1.4.0.dev81` (histórico) |
|---|---|---|---|
| ansible-rulebook | 1.3.2 (release) | 1.3.0.dev1 | 1.4.0.dev81+g2dc3af116 (`main` de 07/12/2026) |
| Imagem | `quay.io/ansible/ansible-rulebook@sha256:59409081…2f5c` (tag `v1.3.2`) | `registry.redhat.io/ansible-automation-platform-27/de-supported-rhel9@sha256:9c234c4d…c0e9` (criada em 13/11/2026) | digest removido do quay.io |
| Drools_jpy / Java | 0.4.1 / 17 | 0.4.1 / 17 | 0.4.1 / 17 |
| ansible-core / ansible.eda | 2.16.14 / 2.13.0 | 2.16.20 / 2.13.0 | 2.20.7 / 2.13.0 |
| Executado em | 14/12/2026 | 14/12/2026 | 08/12/2026 |
| Resultado da matriz | 148/148 | 148/148 | 148/148 |

O perfil `upstream-1.4.0.dev81` vinha da tag móvel `main`; o quay.io removeu aquele
digest e ele não pode mais ser baixado. A evidência fica guardada como registro, mas o
perfil saiu de `capabilities/engine-profiles.json`. Lição: fixar perfis em tags de
release, pelo digest da lista multi-arquitetura.

Os três perfis deram o mesmo resultado em todos os casos, inclusive nos dois em que o
motor recusa a expressão (`*` e lista vazia). O teste do `match_multiple_rules`
(`backend/tests/test_engine.py`) também foi repetido no DE, com o mesmo comportamento.

Limites do que isto prova:

- O DE foi executado em container local (Podman, arm64), com a source de replay do
  Studio. Não foi uma activation dentro do EDA Controller.
- A imagem é a cópia local da tag `latest` do `de-supported-rhel9` do AAP 2.7. Não foi
  conferido se é o mesmo digest que o EDA do lab usa hoje.
- AAP 2.5 e 2.6 não foram testados.

Para repetir em outro perfil: incluir a imagem em `capabilities/engine-profiles.json` e
rodar `make conformance PROFILE=<id>`.

## Diferenças em relação à especificação inicial

Valem para os três perfis.

| # | O que a especificação supunha | O que o motor fez | Como o Studio trata |
|---|---|---|---|
| 1 | Multiplicação (`*`) disponível | Recusa na carga: `Unhandled token OperatorExpression(... operator='*' ...)`. `+` e `-` funcionam | `*` fora do editor; caso `arith-mul-unsupported` guarda o erro |
| 2 | `is not select` / `is not selectattr` = nenhum item satisfaz | Corresponde quando algum item não satisfaz; lista vazia não corresponde | Rótulo e ajuda corrigidos; para "nenhum item", negar o grupo: `not (campo is select(...))` (casos `sel-none-via-not-group*`) |
| 3 | Texto com aspas pode ser escapado | Não existe escape (`\'` é erro de sintaxe) | Usa aspas simples quando o texto tem aspas duplas e vice-versa; com as duas, erro de validação |
| 4 | Lista vazia como literal | `in []` é erro de sintaxe | Erro de validação |
| 5 | Um evento pode alimentar várias regras | Por padrão o evento vai só para a primeira regra que dispara; com `match_multiple_rules: true` no ruleset vai para todas | Opção na interface, aviso quando há mais de uma regra, e o Test Lab marca "consumido por outra regra" |
| 6 | `match`/`search` só em texto | Número inteiro é convertido para texto e corresponde | Preview segue o motor para inteiros |
| 7 | (não tratado) `not (...)` com campo ausente | Não corresponde | Preview devolve `? MOTOR` em negação com campo ausente |

Confirmados como a especificação descrevia: campo ausente não corresponde nem com `!=`;
`null` é diferente de ausente; campo com valor `null` conta como definido; índice
negativo e chave entre colchetes funcionam; `all` não depende da ordem de chegada;
`not_all` só inicia o timer com match parcial; `accumulate_within` conta por grupo.

## Pendências

- Em um rulebook com `all`, `not_all` e throttling juntos (spike inicial, sem
  `match_multiple_rules`), o motor registrou `ConstraintEvaluationException: Error
  evaluating constraint`. Não foi isolado nem reproduzido na matriz; não tratar como bug
  do motor sem reprodução mínima.
- `facts`/`set_fact` e `once_after` com vários matches entregues à ação ainda não têm
  casos na matriz.
- Regex: o motor usa a implementação do Java; o preview só avalia padrões simples e
  devolve `? MOTOR` para o resto.

## Nota de ambiente (CRC em Apple Silicon)

No nó arm64 do CRC, o `ansible-galaxy` da imagem morre com SIGILL (rc 132) por causa do
OpenSSL. O overlay `deploy/openshift/overlays/crc-apple-silicon` define
`OPENSSL_armcap=0x87D` como contorno. Não é necessário em outros clusters.

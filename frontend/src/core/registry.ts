// Catálogo de operadores de condição. Cada entrada é coberta por casos em
// tests/conformance/cases.json, executados no motor real (ver docs/compatibility.md).

import type { ValueType } from './paths.ts';

export const DOCS_CONDITIONS = 'https://docs.ansible.com/projects/rulebook/en/latest/conditions.html';

export type RhsKind = 'value' | 'list' | 'none' | 'pattern' | 'select' | 'selectattr';

export interface OperatorDef {
  id: string; // também é o token emitido (exceto "bool")
  label: string;
  category: 'Comparação' | 'Listas' | 'Existência' | 'Strings' | 'Arrays' | 'Booleano';
  rhs: RhsKind;
  description: string;
  example: string;
  benefit: string;
  restrictions?: string;
}

export const OPERATORS: OperatorDef[] = [
  { id: '==', label: 'Igual', category: 'Comparação', rhs: 'value', description: 'Compara dois valores do mesmo tipo.', example: 'event.payload.alert == "disk_full"', benefit: 'Selecionar uma categoria exata de evento.' },
  { id: '!=', label: 'Diferente', category: 'Comparação', rhs: 'value', description: 'Verdadeiro quando o valor existe e é diferente.', example: 'event.payload.transition != "Recovered"', benefit: 'Excluir estados indesejados.', restrictions: 'Campo ausente não corresponde, nem com !=.' },
  { id: '>', label: 'Maior', category: 'Comparação', rhs: 'value', description: 'Aciona acima de um limite numérico.', example: 'event.payload.disk_usage > 90', benefit: 'Agir acima de um limite.' },
  { id: '>=', label: 'Maior ou igual', category: 'Comparação', rhs: 'value', description: 'Inclui o próprio limite.', example: 'event.payload.disk_usage >= 95', benefit: 'Incluir o limite crítico.' },
  { id: '<', label: 'Menor', category: 'Comparação', rhs: 'value', description: 'Detecta valores abaixo de um limite.', example: 'event.payload.disk_usage < 70', benefit: 'Reconhecer recuperação.' },
  { id: '<=', label: 'Menor ou igual', category: 'Comparação', rhs: 'value', description: 'Inclui o limite inferior.', example: 'event.payload.disk_usage <= 60', benefit: 'Identificar faixa aceitável.' },
  { id: 'in', label: 'Está na lista', category: 'Listas', rhs: 'list', description: 'O valor do campo é um dos itens da lista.', example: 'event.payload.environment in ["production", "staging"]', benefit: 'Selecionar um conjunto de ambientes.' },
  { id: 'not in', label: 'Não está na lista', category: 'Listas', rhs: 'list', description: 'O valor do campo não é nenhum dos itens.', example: 'event.payload.environment not in ["development"]', benefit: 'Excluir escopos.' },
  { id: 'contains', label: 'Lista contém', category: 'Listas', rhs: 'value', description: 'O campo é uma lista e contém o valor.', example: 'event.payload.tags contains "pci"', benefit: 'Aplicar política por tag.' },
  { id: 'not contains', label: 'Lista não contém', category: 'Listas', rhs: 'value', description: 'O campo é uma lista e não contém o valor.', example: 'event.payload.tags not contains "maintenance"', benefit: 'Evitar determinados contextos.' },
  { id: 'is defined', label: 'Existe', category: 'Existência', rhs: 'none', description: 'O atributo está presente no evento.', example: 'event.payload.incident is defined', benefit: 'Reconhecer eventos que trazem contexto de ITSM.' },
  { id: 'is not defined', label: 'Não existe', category: 'Existência', rhs: 'none', description: 'O atributo não está presente.', example: 'fact.initialized is not defined', benefit: 'Inicializar estado ou tratar ausência explícita.', restrictions: 'Sozinho, corresponde a qualquer evento sem o campo; combine com outra condição.' },
  { id: 'is match', label: 'Padrão no início', category: 'Strings', rhs: 'pattern', description: 'Regex ancorada no começo do texto.', example: 'event.payload.host is match("rhel-prod-", ignorecase=true)', benefit: 'Reconhecer prefixos de nomenclatura.' },
  { id: 'is not match', label: 'Não começa com padrão', category: 'Strings', rhs: 'pattern', description: 'Negação do match.', example: 'event.payload.host is not match("lab-", ignorecase=true)', benefit: 'Excluir prefixos.' },
  { id: 'is search', label: 'Busca textual', category: 'Strings', rhs: 'pattern', description: 'Regex em qualquer parte do texto.', example: 'event.payload.message is search("disk full", ignorecase=true)', benefit: 'Encontrar um padrão em mensagens.' },
  { id: 'is not search', label: 'Não encontra padrão', category: 'Strings', rhs: 'pattern', description: 'Negação da busca.', example: 'event.payload.message is not search("maintenance", ignorecase=true)', benefit: 'Excluir mensagens por padrão.' },
  { id: 'is regex', label: 'Expressão regular', category: 'Strings', rhs: 'pattern', description: 'Avalia uma expressão regular.', example: 'event.payload.host is regex("^rhel-prod-[0-9]+$", ignorecase=false)', benefit: 'Validar um padrão de nomenclatura.' },
  { id: 'is not regex', label: 'Não corresponde ao regex', category: 'Strings', rhs: 'pattern', description: 'Negação do regex.', example: 'event.payload.host is not regex("^lab-", ignorecase=true)', benefit: 'Excluir padrões complexos.' },
  { id: 'is select', label: 'Algum item satisfaz', category: 'Arrays', rhs: 'select', description: 'Algum elemento da lista satisfaz o teste.', example: "event.payload.samples is select('>=', 95)", benefit: 'Detectar um pico em uma série.', restrictions: 'Retorna booleano, não os itens.' },
  { id: 'is not select', label: 'Algum item não satisfaz', category: 'Arrays', rhs: 'select', description: 'Algum elemento da lista não satisfaz o teste.', example: "event.payload.samples is not select('>=', 95)", benefit: 'Detectar que parte da série ficou fora do critério.', restrictions: 'No motor testado não significa "nenhum item satisfaz"; para isso, negue o grupo: not (campo is select(...)). Lista vazia não corresponde.' },
  { id: 'is selectattr', label: 'Algum objeto satisfaz', category: 'Arrays', rhs: 'selectattr', description: 'Algum objeto da lista satisfaz o teste em um atributo.', example: "event.payload.interfaces is selectattr('status', '==', 'down')", benefit: 'Avaliar o estado de itens de uma lista de objetos.', restrictions: 'Retorna booleano, não os objetos.' },
  { id: 'is not selectattr', label: 'Algum objeto não satisfaz', category: 'Arrays', rhs: 'selectattr', description: 'Algum objeto da lista não satisfaz o teste no atributo.', example: "event.payload.interfaces is not selectattr('status', '==', 'up')", benefit: 'Detectar que ao menos um item saiu do estado esperado.', restrictions: 'No motor testado não significa "nenhum objeto satisfaz"; para isso, negue o grupo: not (campo is selectattr(...)).' },
  { id: 'bool', label: 'Booleano direto', category: 'Booleano', rhs: 'none', description: 'O campo booleano é verdadeiro.', example: 'event.payload.service.critical', benefit: 'Expressar flags sem comparação.' },
];

export const OP_BY_ID: Record<string, OperatorDef> = Object.fromEntries(OPERATORS.map((o) => [o.id, o]));

export const SELECT_SUBOPS = ['>', '>=', '<', '<=', '==', '!=', 'match', 'search', 'regex'];
export const SELECTATTR_SUBOPS = [...SELECT_SUBOPS, 'in', 'not in', 'contains', 'not contains'];

export function suggestOperator(type: ValueType, value: unknown): string {
  if (type === 'array') return (value as unknown[]).some((x) => x !== null && typeof x === 'object' && !Array.isArray(x)) ? 'is selectattr' : 'contains';
  if (type === 'boolean') return 'bool';
  if (type === 'object') return 'is defined';
  return '==';
}

export interface ModeDef {
  id: 'single' | 'all' | 'any' | 'not_all';
  label: string;
  help: string;
}

export const MODES: ModeDef[] = [
  { id: 'single', label: 'Single event: avaliar um evento', help: 'Uma expressão sobre o evento atual. and/or combinam atributos do mesmo evento.' },
  { id: 'all', label: 'all: combinar múltiplos eventos', help: 'Cada condição corresponde a um evento distinto e a regra aguarda todas. A ordem de chegada não é garantida. Use aliases (events.nome) e uma chave compartilhada, como o host.' },
  { id: 'any', label: 'any: alternativas de eventos', help: 'A regra dispara quando qualquer uma das condições corresponde. O resultado fica no namespace events.' },
  { id: 'not_all', label: 'not_all: sequência incompleta', help: 'Dispara quando parte das condições correspondeu e o timeout expirou sem as demais. O timer começa no primeiro match parcial; não detecta ausência total de eventos.' },
];

export const ACTIONS: { id: string; label: string; external: boolean; help: string }[] = [
  { id: 'debug', label: 'debug', external: false, help: 'Escreve uma mensagem no log da activation.' },
  { id: 'print_event', label: 'print_event', external: false, help: 'Imprime o evento que correspondeu.' },
  { id: 'run_job_template', label: 'run_job_template', external: true, help: 'Dispara um Job Template no Automation Controller.' },
  { id: 'run_workflow_template', label: 'run_workflow_template', external: true, help: 'Dispara um Workflow Template no Automation Controller.' },
  { id: 'set_fact', label: 'set_fact', external: false, help: 'Grava um fato no ruleset.' },
  { id: 'retract_fact', label: 'retract_fact', external: false, help: 'Remove um fato do ruleset.' },
  { id: 'post_event', label: 'post_event', external: false, help: 'Publica um evento em um ruleset em execução.' },
];

export const DURATION_RE = /^[1-9]\d* (millisecond|second|minute|hour|day)s?$/;

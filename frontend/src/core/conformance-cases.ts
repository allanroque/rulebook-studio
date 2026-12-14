// Matriz de conformidade: cada caso é montado na IR, serializado pelo Studio e
// executado no ansible-rulebook real (backend/runner/conformance.py).
// "expect" é o número de disparos esperado da regra.

import type { ExprNode, Group, Json, Leaf, Operand, Rule } from './ir.ts';
import { lit, newGroup, newLeaf, newMatch, newRaw, newRule, ref } from './ir.ts';

export interface Case {
  id: string;
  group: string;
  rule: Rule;
  events: { delay: number; event: Json }[];
  vars?: Record<string, Json>;
  drain?: number;
  expect: number;
  expectError?: boolean; // o motor deve recusar a expressão
  note?: string;
}

export const BASE: Json = {
  payload: {
    alert_id: 'DD-1042',
    alert: 'disk_full',
    host: 'rhel-prod-01',
    environment: 'production',
    severity: 'critical',
    transition: 'Triggered',
    disk_usage: 96.5,
    used: 96,
    total: 100,
    limit: 90,
    priority: 2,
    filesystem: '/var',
    owner: null,
    maintenance: false,
    message: 'Disk usage exceeded threshold on /var',
    service: { name: 'payments', critical: true },
    tags: ['linux', 'pci'],
    interfaces: [
      { name: 'eth0', status: 'down', speed: 1000, vlans: [10, 20] },
      { name: 'eth1', status: 'up', speed: 100, vlans: [30] },
    ],
    samples: [72, 89, 96.5],
    empty: [],
    labels: { 'app.kubernetes.io/name': 'payments' },
  },
};

const P = 'event.payload.';
const leaf = (lhs: string, op: string, rhs: Operand = lit(''), extra: Partial<Leaf> = {}): Leaf => ({ ...newLeaf(P + lhs, op, rhs), ...extra });
const and = (...c: ExprNode[]): Group => newGroup('and', c);
const or = (...c: ExprNode[]): Group => newGroup('or', c);
const not = (g: Group): Group => ({ ...g, negated: true });

const cases: Case[] = [];

function single(id: string, group: string, node: ExprNode, expect: boolean, opts: { event?: Json; vars?: Record<string, Json>; note?: string } = {}) {
  const rule = newRule(id);
  rule.condition.matches[0].expr = node.kind === 'group' ? node : and(node);
  cases.push({ id, group, rule, events: [{ delay: 0, event: opts.event ?? BASE }], vars: opts.vars, expect: expect ? 1 : 0, note: opts.note });
}

// ---- Comparação ----
single('cmp-eq-str', 'Comparação', leaf('alert', '==', lit('disk_full')), true);
single('cmp-eq-str-neg', 'Comparação', leaf('alert', '==', lit('other')), false);
single('cmp-eq-str-case', 'Comparação', leaf('alert', '==', lit('DISK_FULL')), false);
single('cmp-ne', 'Comparação', leaf('transition', '!=', lit('Recovered')), true);
single('cmp-ne-neg', 'Comparação', leaf('transition', '!=', lit('Triggered')), false);
single('cmp-ne-missing', 'Comparação', leaf('nope', '!=', lit('x')), false, { note: 'Campo ausente não corresponde nem com !=.' });
single('cmp-gt', 'Comparação', leaf('disk_usage', '>', lit(90)), true);
single('cmp-gt-equal', 'Comparação', leaf('disk_usage', '>', lit(96.5)), false);
single('cmp-ge', 'Comparação', leaf('disk_usage', '>=', lit(96.5)), true);
single('cmp-lt', 'Comparação', leaf('disk_usage', '<', lit(70)), false);
single('cmp-lt-pos', 'Comparação', leaf('priority', '<', lit(3)), true);
single('cmp-le', 'Comparação', leaf('priority', '<=', lit(2)), true);
single('cmp-int-float', 'Comparação', leaf('used', '==', lit(96.0)), true);
single('cmp-negative', 'Comparação', leaf('priority', '>', lit(-1)), true);
single('cmp-eq-bool', 'Comparação', leaf('maintenance', '==', lit(false)), true);
single('cmp-eq-null', 'Comparação', leaf('owner', '==', lit(null)), true);
single('cmp-ne-null', 'Comparação', leaf('host', '!=', lit(null)), true);
single('cmp-null-missing', 'Comparação', leaf('nope', '==', lit(null)), false, { note: 'null é diferente de ausente.' });
single('cmp-type-mismatch-eq', 'Comparação', leaf('priority', '==', lit('2')), false, { note: 'Número comparado a texto.' });
single('cmp-type-mismatch-gt', 'Comparação', leaf('host', '>', lit(1)), false, { note: 'Texto em comparação de ordem.' });
single('cmp-str-order', 'Comparação', leaf('severity', '>', lit('a')), true, { note: 'Ordem entre textos.' });
single('cmp-field-field', 'Comparação', leaf('used', '>', ref('event.payload.limit')), true);
single('cmp-single-quote', 'Comparação', leaf('message', '!=', lit('say "hi"')), true, { note: 'Texto com aspas duplas é emitido entre aspas simples.' });

// ---- Caminhos ----
single('path-nested', 'Caminhos', leaf('service.name', '==', lit('payments')), true);
single('path-bracket', 'Caminhos', { ...newLeaf('event.payload.labels["app.kubernetes.io/name"]', '==', lit('payments')) }, true);
single('path-index', 'Caminhos', { ...newLeaf('event.payload.samples[0]', '==', lit(72)) }, true);
single('path-index-neg', 'Caminhos', { ...newLeaf('event.payload.samples[-1]', '>=', lit(95)) }, true);
single('path-index-attr', 'Caminhos', { ...newLeaf('event.payload.interfaces[1].status', '==', lit('up')) }, true);
single('path-index-out', 'Caminhos', { ...newLeaf('event.payload.samples[9]', '==', lit(72)) }, false);
single('path-bracket-missing', 'Caminhos', { ...newLeaf('event.payload.nope["a.b"]', '==', lit('x')) }, false);
single('path-index-neg-missing', 'Caminhos', { ...newLeaf('event.payload.nope[-1]', '>', lit(1)) }, false);
single('path-missing-nested', 'Caminhos', leaf('nope.deep.x', '==', lit(1)), false);

// ---- Booleanos ----
single('bool-direct', 'Booleanos', leaf('service.critical', 'bool'), true);
single('bool-direct-false', 'Booleanos', leaf('maintenance', 'bool'), false);
single('bool-and', 'Booleanos', and(leaf('environment', '==', lit('production')), leaf('disk_usage', '>=', lit(95))), true);
single('bool-and-neg', 'Booleanos', and(leaf('environment', '==', lit('production')), leaf('disk_usage', '>=', lit(99))), false);
single('bool-or', 'Booleanos', or(leaf('severity', '==', lit('error')), leaf('severity', '==', lit('critical'))), true);
single('bool-or-neg', 'Booleanos', or(leaf('severity', '==', lit('error')), leaf('severity', '==', lit('warning'))), false);
single('bool-not-true', 'Booleanos', not(or(leaf('disk_usage', '>', lit(99)), leaf('maintenance', 'bool'))), true);
single('bool-not-false', 'Booleanos', not(or(leaf('disk_usage', '>', lit(90)), leaf('maintenance', 'bool'))), false);
single('bool-not-leaf', 'Booleanos', not(and(leaf('severity', '==', lit('info')))), true);
single('bool-not-missing', 'Booleanos', not(and(leaf('nope', '==', lit('x')))), false, { note: 'Negação de comparação com campo ausente.' });
single('bool-nested', 'Booleanos', or(and(leaf('environment', '==', lit('staging')), leaf('disk_usage', '>', lit(1))), and(leaf('severity', '==', lit('critical')), leaf('priority', '<=', lit(2)))), true);
single('bool-precedence', 'Booleanos', and(or(leaf('severity', '==', lit('critical')), leaf('severity', '==', lit('error'))), leaf('environment', '==', lit('staging'))), false);
single('bool-and-in-not', 'Booleanos', and(leaf('alert', '==', lit('disk_full')), not(and(leaf('maintenance', 'bool'), leaf('service.critical', 'bool')))), true);
single('bool-raw', 'Booleanos', and(newRaw('event.payload.used + 5 >= event.payload.total'), leaf('alert', '==', lit('disk_full'))), true);

// ---- Aritmética ----
const arith = (op: '+' | '-', a: Operand, b: Operand): Operand => ({ kind: 'arith', op, lhs: a, rhs: b });
single('arith-add', 'Aritmética', leaf('total', '<=', arith('+', ref('event.payload.used'), lit(5))), true);
single('arith-sub', 'Aritmética', leaf('limit', '>', arith('-', ref('event.payload.total'), ref('event.payload.used'))), true);
single('arith-add-float', 'Aritmética', leaf('used', '>=', arith('+', ref('event.payload.total'), lit(0.5))), false);
single('arith-sub-lhs-raw', 'Aritmética', newRaw('event.payload.total - event.payload.used < 10'), true);
single('arith-mul-unsupported', 'Aritmética', newRaw('event.payload.used >= event.payload.total * 0.95'), false, { note: 'Multiplicação é recusada por esta versão do motor (Unhandled token).' });
cases[cases.length - 1].expectError = true;
single('list-in-empty-unsupported', 'Listas', newRaw('event.payload.host in []'), false, { note: 'Lista vazia é erro de sintaxe no motor.' });
cases[cases.length - 1].expectError = true;
single('arith-vars', 'Aritmética', leaf('disk_usage', '>', arith('+', ref('vars.disk_limit'), lit(5))), true, { vars: { disk_limit: 90 } });

// ---- Variáveis ----
single('vars-compare', 'Variáveis', leaf('disk_usage', '>', ref('vars.disk_limit')), true, { vars: { disk_limit: 90 } });
single('vars-compare-neg', 'Variáveis', leaf('disk_usage', '>', ref('vars.disk_limit')), false, { vars: { disk_limit: 99 } });
single('vars-string', 'Variáveis', leaf('environment', '==', ref('vars.env')), true, { vars: { env: 'production' } });
single('vars-nested', 'Variáveis', leaf('disk_usage', '>', ref('vars.limits.disk')), true, { vars: { limits: { disk: 80 } } });

// ---- Listas ----
single('list-in', 'Listas', leaf('environment', 'in', lit(['production', 'staging'])), true);
single('list-in-neg', 'Listas', leaf('environment', 'in', lit(['development'])), false);
single('list-in-num', 'Listas', leaf('priority', 'in', lit([1, 2, 3])), true);
single('list-not-in', 'Listas', leaf('environment', 'not in', lit(['development'])), true);
single('list-not-in-neg', 'Listas', leaf('environment', 'not in', lit(['production'])), false);
single('list-not-in-missing', 'Listas', leaf('nope', 'not in', lit(['x'])), false);
single('list-contains', 'Listas', leaf('tags', 'contains', lit('pci')), true);
single('list-contains-neg', 'Listas', leaf('tags', 'contains', lit('windows')), false);
single('list-contains-num', 'Listas', leaf('samples', 'contains', lit(89)), true);
single('list-contains-empty', 'Listas', leaf('empty', 'contains', lit('x')), false);
single('list-not-contains', 'Listas', leaf('tags', 'not contains', lit('maintenance')), true);
single('list-not-contains-neg', 'Listas', leaf('tags', 'not contains', lit('pci')), false);
single('list-not-contains-empty', 'Listas', leaf('empty', 'not contains', lit('x')), true);
single('list-not-contains-missing', 'Listas', leaf('nope', 'not contains', lit('x')), false);

// ---- Existência ----
single('def-defined', 'Existência', leaf('service', 'is defined'), true);
single('def-defined-neg', 'Existência', leaf('incident', 'is defined'), false);
single('def-defined-null', 'Existência', leaf('owner', 'is defined'), true, { note: 'Campo com valor null conta como definido?' });
single('def-not-defined', 'Existência', leaf('incident', 'is not defined'), true);
single('def-not-defined-neg', 'Existência', leaf('host', 'is not defined'), false);
single('def-and', 'Existência', and(leaf('alert', '==', lit('disk_full')), leaf('incident', 'is not defined')), true);

// ---- Strings ----
const pat = (lhs: string, op: string, p: string, ignorecase = false) => leaf(lhs, op, lit(p), { ignorecase });
single('str-match', 'Strings', pat('host', 'is match', 'rhel-prod-'), true);
single('str-match-anchored', 'Strings', pat('host', 'is match', 'prod'), false, { note: 'match só no começo do texto.' });
single('str-match-icase', 'Strings', pat('host', 'is match', 'RHEL-PROD-', true), true);
single('str-match-case', 'Strings', pat('host', 'is match', 'RHEL-PROD-', false), false);
single('str-not-match', 'Strings', pat('host', 'is not match', 'lab-', true), true);
single('str-not-match-neg', 'Strings', pat('host', 'is not match', 'rhel-'), false);
single('str-not-match-missing', 'Strings', pat('nope', 'is not match', 'x'), false);
single('str-search', 'Strings', pat('message', 'is search', 'usage exceeded'), true);
single('str-search-icase', 'Strings', pat('message', 'is search', 'DISK USAGE', true), true);
single('str-search-neg', 'Strings', pat('message', 'is search', 'network'), false);
single('str-not-search', 'Strings', pat('message', 'is not search', 'maintenance', true), true);
single('str-regex', 'Strings', pat('host', 'is regex', '^rhel-prod-[0-9]+$'), true);
single('str-regex-neg', 'Strings', pat('host', 'is regex', '^rhel-prod-[a-z]+$'), false);
single('str-regex-unanchored', 'Strings', pat('host', 'is regex', 'prod'), true, { note: 'regex sem âncora procura em qualquer parte.' });
single('str-regex-digit', 'Strings', pat('host', 'is regex', 'prod-\\d+$'), true, { note: 'Barra invertida passa literal para o regex.' });
single('str-not-regex', 'Strings', pat('host', 'is not regex', '^lab-', true), true);
single('str-match-number', 'Strings', pat('priority', 'is match', '2'), true, { note: 'O motor converte o número para texto.' });
single('str-search-number', 'Strings', pat('priority', 'is search', '2'), true, { note: 'O motor converte o número para texto.' });

// ---- Arrays ----
const sel = (lhs: string, op: string, subop: string, v: Json) => leaf(lhs, op, lit(v), { subop });
const selattr = (lhs: string, op: string, attr: string, subop: string, v: Json) => leaf(lhs, op, lit(v), { subop, attr });
single('sel-ge', 'Arrays', sel('samples', 'is select', '>=', 95), true);
single('sel-ge-neg', 'Arrays', sel('samples', 'is select', '>=', 99), false);
single('sel-gt', 'Arrays', sel('samples', 'is select', '>', 96), true);
single('sel-lt', 'Arrays', sel('samples', 'is select', '<', 73), true);
single('sel-le', 'Arrays', sel('samples', 'is select', '<=', 71), false);
single('sel-eq', 'Arrays', sel('samples', 'is select', '==', 89), true);
single('sel-ne', 'Arrays', sel('samples', 'is select', '!=', 72), true);
single('sel-match', 'Arrays', sel('tags', 'is select', 'match', 'lin'), true);
single('sel-search', 'Arrays', sel('tags', 'is select', 'search', 'nu'), true);
single('sel-regex', 'Arrays', sel('tags', 'is select', 'regex', '^p.i$'), true);
single('sel-empty', 'Arrays', sel('empty', 'is select', '>=', 1), false);
single('sel-not', 'Arrays', sel('samples', 'is not select', '>=', 99), true);
single('sel-not-some-fail', 'Arrays', sel('samples', 'is not select', '>=', 95), true, { note: 'is not select = algum item não satisfaz.' });
single('sel-not-all-satisfy', 'Arrays', sel('samples', 'is not select', '>=', 50), false, { note: 'Todos satisfazem: is not select não corresponde.' });
single('sel-not-empty', 'Arrays', sel('empty', 'is not select', '>=', 1), false, { note: 'Lista vazia não corresponde.' });
single('sel-none-via-not-group', 'Arrays', not(and(sel('samples', 'is select', '>=', 99))), true, { note: 'Forma correta de "nenhum item satisfaz".' });
single('sel-none-via-not-group-neg', 'Arrays', not(and(sel('samples', 'is select', '>=', 95))), false);
single('selattr-eq', 'Arrays', selattr('interfaces', 'is selectattr', 'status', '==', 'down'), true);
single('selattr-eq-neg', 'Arrays', selattr('interfaces', 'is selectattr', 'status', '==', 'error'), false);
single('selattr-ne', 'Arrays', selattr('interfaces', 'is selectattr', 'status', '!=', 'down'), true);
single('selattr-gt', 'Arrays', selattr('interfaces', 'is selectattr', 'speed', '>', 500), true);
single('selattr-le', 'Arrays', selattr('interfaces', 'is selectattr', 'speed', '<=', 50), false);
single('selattr-match', 'Arrays', selattr('interfaces', 'is selectattr', 'name', 'match', 'eth'), true);
single('selattr-search', 'Arrays', selattr('interfaces', 'is selectattr', 'name', 'search', 'h1'), true);
single('selattr-regex', 'Arrays', selattr('interfaces', 'is selectattr', 'name', 'regex', '^eth[0-9]$'), true);
single('selattr-in', 'Arrays', selattr('interfaces', 'is selectattr', 'status', 'in', ['down', 'error']), true);
single('selattr-not-in', 'Arrays', selattr('interfaces', 'is selectattr', 'status', 'not in', ['down', 'up']), false);
single('selattr-contains', 'Arrays', selattr('interfaces', 'is selectattr', 'vlans', 'contains', 20), true);
single('selattr-not-contains', 'Arrays', selattr('interfaces', 'is selectattr', 'vlans', 'not contains', 30), true);
single('selattr-missing-attr', 'Arrays', selattr('interfaces', 'is selectattr', 'nope', '==', 'x'), false);
single('selattr-not', 'Arrays', selattr('interfaces', 'is not selectattr', 'status', '==', 'error'), true);
single('selattr-not-some-fail', 'Arrays', selattr('interfaces', 'is not selectattr', 'status', '==', 'down'), true, { note: 'is not selectattr = algum objeto não satisfaz.' });
single('selattr-not-all-satisfy', 'Arrays', selattr('interfaces', 'is not selectattr', 'name', 'match', 'eth'), false);

// ---- Multi-evento ----
const ev = (alert: string, host: string, extra: Record<string, Json> = {}): Json => ({ payload: { alert, host, ...extra } });

function multi(id: string, mode: 'all' | 'any' | 'not_all', matches: { alias: string; node: Group }[], timeout: string, events: { delay: number; event: Json }[], expect: number, drain = 2, note?: string) {
  const rule = newRule(id);
  rule.condition = { mode, timeout, matches: matches.map((m) => ({ ...newMatch(m.alias), expr: m.node })) };
  cases.push({ id, group: 'Multi-evento', rule, events, drain, expect, note });
}

const disk = and({ ...newLeaf('event.payload.alert', '==', lit('disk_full')) });
const svcSameHost = and({ ...newLeaf('event.payload.alert', '==', lit('service_down')) }, { ...newLeaf('event.payload.host', '==', ref('events.disk.payload.host')) });
const svc = and({ ...newLeaf('event.payload.alert', '==', lit('service_down')) });
const corr = [
  { alias: 'disk', node: disk },
  { alias: 'svc', node: svcSameHost },
];

multi('multi-all-same-host', 'all', corr, '10 seconds', [{ delay: 0, event: ev('disk_full', 'a') }, { delay: 0.3, event: ev('service_down', 'a') }], 1);
multi('multi-all-other-host', 'all', corr, '10 seconds', [{ delay: 0, event: ev('disk_full', 'a') }, { delay: 0.3, event: ev('service_down', 'b') }], 0);
multi('multi-all-reversed', 'all', corr, '10 seconds', [{ delay: 0, event: ev('service_down', 'a') }, { delay: 0.3, event: ev('disk_full', 'a') }], 1, 2, 'Ordem de chegada invertida.');
multi('multi-all-partial', 'all', corr, '10 seconds', [{ delay: 0, event: ev('disk_full', 'a') }], 0);
multi('multi-all-timeout', 'all', corr, '1 seconds', [{ delay: 0, event: ev('disk_full', 'a') }, { delay: 2.5, event: ev('service_down', 'a') }], 0, 2, 'Segundo evento chega depois do timeout.');
multi('multi-all-no-alias', 'all', [{ alias: '', node: disk }, { alias: '', node: svc }], '10 seconds', [{ delay: 0, event: ev('disk_full', 'a') }, { delay: 0.3, event: ev('service_down', 'b') }], 1);
multi('multi-any-first', 'any', [{ alias: 'disk', node: disk }, { alias: 'svc', node: svc }], '', [{ delay: 0, event: ev('disk_full', 'a') }], 1);
multi('multi-any-both', 'any', [{ alias: 'disk', node: disk }, { alias: 'svc', node: svc }], '', [{ delay: 0, event: ev('disk_full', 'a') }, { delay: 0.3, event: ev('service_down', 'a') }], 2);
multi('multi-any-none', 'any', [{ alias: 'disk', node: disk }, { alias: 'svc', node: svc }], '', [{ delay: 0, event: ev('other', 'a') }], 0);
multi('multi-not-all-partial', 'not_all', [{ alias: '', node: disk }, { alias: '', node: svc }], '1 seconds', [{ delay: 0, event: ev('disk_full', 'a') }], 1, 3, 'Só uma das condições chegou; dispara ao expirar.');
multi('multi-not-all-complete', 'not_all', [{ alias: '', node: disk }, { alias: '', node: svc }], '2 seconds', [{ delay: 0, event: ev('disk_full', 'a') }, { delay: 0.3, event: ev('service_down', 'a') }], 0, 4, 'Todas chegaram dentro da janela.');
multi('multi-not-all-none', 'not_all', [{ alias: '', node: disk }, { alias: '', node: svc }], '1 seconds', [{ delay: 0, event: ev('other', 'a') }], 0, 3, 'Nenhum match parcial: o timer não inicia.');

// ---- Throttling ----
function throttled(id: string, mode: 'once_within' | 'once_after' | 'accumulate_within', window: string, groupBy: string[], events: { delay: number; event: Json }[], expect: number, drain = 2, threshold = 3, note?: string) {
  const rule = newRule(id);
  rule.condition.matches[0].expr = and({ ...newLeaf('event.payload.alert', '==', lit('disk_full')) });
  rule.throttle = { mode, window, threshold, groupBy };
  cases.push({ id, group: 'Throttling', rule, events, drain, expect, note });
}
const burst = (hosts: string[]) => hosts.map((h, i) => ({ delay: i === 0 ? 0 : 0.2, event: ev('disk_full', h) }));
throttled('thr-once-within-dup', 'once_within', '10 seconds', ['event.payload.host'], burst(['a', 'a', 'a']), 1);
throttled('thr-once-within-keys', 'once_within', '10 seconds', ['event.payload.host'], burst(['a', 'b', 'a']), 2);
throttled('thr-once-within-expire', 'once_within', '1 seconds', ['event.payload.host'], [{ delay: 0, event: ev('disk_full', 'a') }, { delay: 2.5, event: ev('disk_full', 'a') }], 2, 2, 3, 'Janela expirada: dispara de novo.');
throttled('thr-once-after-dup', 'once_after', '2 seconds', ['event.payload.host'], burst(['a', 'a', 'a']), 1, 4);
throttled('thr-once-after-keys', 'once_after', '2 seconds', ['event.payload.host'], burst(['a', 'b', 'a']), 1, 4, 3, 'Uma entrega com os matches únicos da janela.');
throttled('thr-accumulate-reach', 'accumulate_within', '10 seconds', ['event.payload.host'], burst(['a', 'a', 'a']), 1, 2, 3);
throttled('thr-accumulate-below', 'accumulate_within', '10 seconds', ['event.payload.host'], burst(['a', 'a']), 0, 2, 3);
throttled('thr-accumulate-keys', 'accumulate_within', '10 seconds', ['event.payload.host'], burst(['a', 'b', 'c']), 0, 2, 3, 'Três eventos de hosts distintos não somam para o mesmo grupo.');

export const CASES = cases;

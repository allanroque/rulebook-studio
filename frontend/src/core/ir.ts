// Representação intermediária (IR) do Studio. Fonte única de verdade da regra;
// o YAML é sempre derivado dela por serializer (nunca por concatenação livre).

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

export type Operand =
  | { kind: 'literal'; value: Json }
  | { kind: 'ref'; text: string }
  | { kind: 'arith'; op: '+' | '-'; lhs: Operand; rhs: Operand };

export interface Leaf {
  kind: 'leaf';
  id: string;
  op: string; // id no registry de operadores
  lhs: string; // caminho ou referência, ex. event.payload.host
  rhs: Operand;
  attr?: string; // selectattr
  subop?: string; // select / selectattr
  ignorecase?: boolean; // match / search / regex
}

export interface Group {
  kind: 'group';
  id: string;
  op: 'and' | 'or';
  negated: boolean;
  children: ExprNode[];
}

export interface Raw {
  kind: 'raw';
  id: string;
  text: string;
}

export type ExprNode = Leaf | Group | Raw;

export interface Match {
  id: string;
  alias: string;
  expr: Group;
}

export type Mode = 'single' | 'all' | 'any' | 'not_all';

export interface Condition {
  mode: Mode;
  matches: Match[]; // single usa apenas matches[0]
  timeout: string;
}

export type ThrottleMode = '' | 'once_within' | 'once_after' | 'accumulate_within';

export interface Throttle {
  mode: ThrottleMode;
  window: string;
  threshold: number;
  groupBy: string[];
}

export type ActionType =
  | 'debug'
  | 'print_event'
  | 'run_job_template'
  | 'run_workflow_template'
  | 'set_fact'
  | 'retract_fact'
  | 'post_event';

export interface Action {
  type: ActionType;
  msg: string; // debug
  name: string; // templates
  organization: string;
  data: string; // JSON: extra_vars, fact ou event conforme o tipo
  ruleset: string; // set_fact / retract_fact / post_event
}

export interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  condition: Condition;
  throttle: Throttle;
  action: Action;
}

export interface Ruleset {
  name: string;
  hosts: string;
  source: { host: string; port: number };
  matchMultipleRules: boolean; // match_multiple_rules do ruleset
  rules: Rule[];
}

let counter = 0;
export function uid(prefix = 'n'): string {
  counter += 1;
  return `${prefix}${Date.now().toString(36)}${counter.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

export const lit = (value: Json): Operand => ({ kind: 'literal', value });
export const ref = (text: string): Operand => ({ kind: 'ref', text });

export function newLeaf(lhs = 'event.payload.', op = '==', rhs: Operand = lit('')): Leaf {
  return { kind: 'leaf', id: uid('l'), op, lhs, rhs, subop: '==', attr: '', ignorecase: false };
}

export function newGroup(op: 'and' | 'or' = 'and', children: ExprNode[] = []): Group {
  return { kind: 'group', id: uid('g'), op, negated: false, children };
}

export function newRaw(text = ''): Raw {
  return { kind: 'raw', id: uid('r'), text };
}

export function newMatch(alias = ''): Match {
  return { id: uid('m'), alias, expr: newGroup() };
}

export function newRule(name = 'Nova regra'): Rule {
  return {
    id: uid('rule'),
    name,
    enabled: true,
    condition: { mode: 'single', matches: [newMatch()], timeout: '5 minutes' },
    throttle: { mode: '', window: '30 minutes', threshold: 5, groupBy: [] },
    action: { type: 'debug', msg: 'Regra satisfeita', name: '', organization: 'Default', data: '', ruleset: '' },
  };
}

export function newRuleset(): Ruleset {
  return { name: 'EDA Studio', hosts: 'all', source: { host: '0.0.0.0', port: 5000 }, matchMultipleRules: false, rules: [newRule('Resposta automatizada')] };
}

// ---- atualizações imutáveis da árvore ----

export function mapNode(root: Group, id: string, fn: (n: ExprNode) => ExprNode | null): Group {
  const visit = (n: ExprNode): ExprNode | null => {
    if (n.id === id) return fn(n);
    if (n.kind !== 'group') return n;
    let changed = false;
    const children: ExprNode[] = [];
    for (const c of n.children) {
      const r = visit(c);
      if (r !== c) changed = true;
      if (r) children.push(r);
    }
    return changed ? { ...n, children } : n;
  };
  return (visit(root) as Group) ?? root;
}

export function findNode(root: ExprNode, id: string): ExprNode | null {
  if (root.id === id) return root;
  if (root.kind === 'group') {
    for (const c of root.children) {
      const r = findNode(c, id);
      if (r) return r;
    }
  }
  return null;
}

export function walk(root: ExprNode, fn: (n: ExprNode) => void): void {
  fn(root);
  if (root.kind === 'group') root.children.forEach((c) => walk(c, fn));
}

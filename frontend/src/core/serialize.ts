// IR -> expressão de condição -> documento do rulebook -> YAML (via serializer).

import { stringify } from 'yaml';
import type { Action, ExprNode, Group, Json, Leaf, Operand, Rule, Ruleset } from './ir.ts';
import { OP_BY_ID } from './registry.ts';

export class SerializeError extends Error {}

/** Literal na sintaxe de condição. O motor não possui escape de aspas em strings. */
export function literalExpr(v: Json): string {
  if (v === null) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new SerializeError('Número inválido.');
    return String(v);
  }
  if (typeof v === 'string') {
    if (!v.includes('"')) return `"${v}"`;
    if (!v.includes("'")) return `'${v}'`;
    throw new SerializeError('Texto com aspas simples e duplas não pode ser representado em uma condição.');
  }
  if (Array.isArray(v)) {
    if (v.length === 0) throw new SerializeError('Lista vazia não é aceita pelo motor.');
    return `[${v.map(literalExpr).join(', ')}]`;
  }
  throw new SerializeError('Objetos não são aceitos como valor literal em condições.');
}

export function operandExpr(o: Operand, nested = false): string {
  if (o.kind === 'literal') return literalExpr(o.value);
  if (o.kind === 'ref') {
    const t = o.text.trim();
    if (!t) throw new SerializeError('Referência vazia.');
    return t;
  }
  const s = `${operandExpr(o.lhs, true)} ${o.op} ${operandExpr(o.rhs, true)}`;
  return nested ? `(${s})` : s;
}

const q = (s: string) => literalExpr(s).replace(/^"(.*)"$/s, (_m, inner: string) => (inner.includes("'") ? `"${inner}"` : `'${inner}'`));

export function leafExpr(leaf: Leaf): string {
  const def = OP_BY_ID[leaf.op];
  if (!def) throw new SerializeError(`Operador desconhecido: ${leaf.op}`);
  const lhs = leaf.lhs.trim();
  if (!lhs) throw new SerializeError('Campo vazio.');
  switch (def.rhs) {
    case 'none':
      return def.id === 'bool' ? lhs : `${lhs} ${def.id}`;
    case 'pattern': {
      if (leaf.rhs.kind !== 'literal' || typeof leaf.rhs.value !== 'string') throw new SerializeError('O padrão precisa ser um texto.');
      return `${lhs} ${def.id}(${literalExpr(leaf.rhs.value)}, ignorecase=${leaf.ignorecase ? 'true' : 'false'})`;
    }
    case 'select':
      return `${lhs} ${def.id}(${q(leaf.subop || '==')}, ${selectArg(leaf.rhs)})`;
    case 'selectattr':
      if (!leaf.attr?.trim()) throw new SerializeError('Informe o atributo do objeto.');
      return `${lhs} ${def.id}(${q(leaf.attr.trim())}, ${q(leaf.subop || '==')}, ${selectArg(leaf.rhs)})`;
    default:
      return `${lhs} ${def.id} ${operandExpr(leaf.rhs)}`;
  }
}

// Em select/selectattr a documentação usa aspas simples nos argumentos de texto.
function selectArg(o: Operand): string {
  if (o.kind === 'literal' && typeof o.value === 'string') return q(o.value);
  return operandExpr(o);
}

export function nodeExpr(node: ExprNode): string {
  if (node.kind === 'leaf') return leafExpr(node);
  if (node.kind === 'raw') {
    const t = node.text.trim();
    if (!t) throw new SerializeError('Expressão livre vazia.');
    return t;
  }
  return groupExpr(node);
}

export function groupExpr(g: Group): string {
  if (g.children.length === 0) throw new SerializeError('Grupo sem condições.');
  const parts = g.children.map((c) => {
    const s = nodeExpr(c);
    const needsParens = g.children.length > 1 && ((c.kind === 'group' && c.children.length > 1 && !c.negated) || c.kind === 'raw');
    return needsParens ? `(${s})` : s;
  });
  const body = parts.join(` ${g.op} `);
  return g.negated ? `not (${body})` : body;
}

export function tryExpr(node: ExprNode): { text: string; error?: string } {
  try {
    return { text: nodeExpr(node) };
  } catch (e) {
    return { text: '', error: (e as Error).message };
  }
}

function parseData(text: string, what: string): Record<string, Json> | undefined {
  const t = text.trim();
  if (!t) return undefined;
  let v: unknown;
  try {
    v = JSON.parse(t);
  } catch {
    throw new SerializeError(`${what}: JSON inválido.`);
  }
  if (v === null || typeof v !== 'object' || Array.isArray(v)) throw new SerializeError(`${what}: informe um objeto JSON.`);
  return v as Record<string, Json>;
}

export function actionDoc(a: Action): Record<string, unknown> {
  switch (a.type) {
    case 'debug':
      return { debug: { msg: a.msg } };
    case 'print_event':
      return { print_event: { pretty: true } };
    case 'run_job_template':
    case 'run_workflow_template': {
      const extra = parseData(a.data, 'extra_vars');
      const body: Record<string, unknown> = { name: a.name, organization: a.organization };
      if (extra) body.job_args = { extra_vars: extra };
      return { [a.type]: body };
    }
    case 'set_fact':
    case 'retract_fact': {
      const fact = parseData(a.data, 'fact');
      if (!fact) throw new SerializeError('Informe o fato em JSON.');
      return { [a.type]: a.ruleset.trim() ? { ruleset: a.ruleset.trim(), fact } : { fact } };
    }
    case 'post_event': {
      const event = parseData(a.data, 'event');
      if (!event) throw new SerializeError('Informe o evento em JSON.');
      return { post_event: a.ruleset.trim() ? { ruleset: a.ruleset.trim(), event } : { event } };
    }
  }
}

export function conditionDoc(rule: Rule): unknown {
  const c = rule.condition;
  if (c.mode === 'single') return groupExpr(c.matches[0].expr);
  const list = c.matches.map((m) => {
    const body = groupExpr(m.expr);
    if (!m.alias.trim()) return body;
    const compound = m.expr.children.length > 1 && !m.expr.negated;
    return `events.${m.alias.trim()} << ${compound ? `(${body})` : body}`;
  });
  const doc: Record<string, unknown> = { [c.mode]: list };
  if (c.timeout.trim()) doc.timeout = c.timeout.trim();
  return doc;
}

export function ruleDoc(rule: Rule): Record<string, unknown> {
  const doc: Record<string, unknown> = { name: rule.name };
  if (!rule.enabled) doc.enabled = false;
  doc.condition = conditionDoc(rule);
  const t = rule.throttle;
  if (t.mode && rule.condition.mode === 'single') {
    const throttle: Record<string, unknown> = { [t.mode]: t.window.trim() };
    if (t.mode === 'accumulate_within') throttle.threshold = t.threshold;
    throttle.group_by_attributes = t.groupBy.map((s) => s.trim()).filter(Boolean);
    doc.throttle = throttle;
  }
  doc.action = actionDoc(rule.action);
  return doc;
}

export interface RenderResult {
  yaml: string;
  errors: { ruleId: string; message: string }[];
}

/** Gera o YAML. Regras com erro de serialização ficam de fora e são reportadas. */
export function renderRulebook(rs: Ruleset): RenderResult {
  const errors: RenderResult['errors'] = [];
  const rules: unknown[] = [];
  for (const r of rs.rules) {
    try {
      rules.push(ruleDoc(r));
    } catch (e) {
      errors.push({ ruleId: r.id, message: (e as Error).message });
    }
  }
  const doc = [
    {
      name: rs.name,
      hosts: rs.hosts,
      ...(rs.matchMultipleRules ? { match_multiple_rules: true } : {}),
      sources: [{ 'ansible.eda.webhook': { host: rs.source.host, port: rs.source.port } }],
      rules,
    },
  ];
  return { yaml: '---\n' + stringify(doc, { lineWidth: 0, indentSeq: true }), errors };
}

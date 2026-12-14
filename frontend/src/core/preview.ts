// Quick Preview: avaliação aproximada no navegador. NÃO é o motor.
// Quando a semântica não é conhecida com evidência do motor real, devolve
// REQUIRES_ENGINE em vez de arriscar um falso positivo ou negativo.

import type { ExprNode, Group, Leaf, Operand } from './ir.ts';
import { parsePath, resolve, typeOf } from './paths.ts';
import { OP_BY_ID } from './registry.ts';

export type PreviewState = 'MATCH' | 'NO_MATCH' | 'REQUIRES_ENGINE';

export interface PreviewResult {
  state: PreviewState;
  reason?: string;
  missing?: boolean; // algum campo usado estava ausente no evento
}

export interface PreviewContext {
  event: unknown;
  vars?: Record<string, unknown>;
}

type Val = { ok: true; found: boolean; value?: unknown } | { ok: false; reason: string };

const engine = (reason: string): PreviewResult => ({ state: 'REQUIRES_ENGINE', reason });
const bool = (b: boolean): PreviewResult => ({ state: b ? 'MATCH' : 'NO_MATCH' });

function refValue(text: string, ctx: PreviewContext): Val {
  const p = parsePath(text);
  if (!p) return { ok: false, reason: `"${text}" não é um caminho simples` };
  if (p.ns === 'event') return { ok: true, ...resolve(ctx.event, p.segments) };
  if (p.ns === 'vars') {
    if (!ctx.vars) return { ok: false, reason: 'variáveis não informadas' };
    return { ok: true, ...resolve(ctx.vars, p.segments) };
  }
  return { ok: false, reason: `${p.ns} depende do estado do motor` };
}

function operandValue(o: Operand, ctx: PreviewContext): Val {
  if (o.kind === 'literal') return { ok: true, found: true, value: o.value };
  if (o.kind === 'ref') return refValue(o.text, ctx);
  const a = operandValue(o.lhs, ctx);
  const b = operandValue(o.rhs, ctx);
  if (!a.ok) return a;
  if (!b.ok) return b;
  if (!a.found || !b.found) return { ok: true, found: false };
  if (typeof a.value !== 'number' || typeof b.value !== 'number') return { ok: false, reason: 'aritmética com valor não numérico' };
  const value = o.op === '+' ? a.value + b.value : a.value - b.value;
  return { ok: true, found: true, value };
}

function sameKind(a: unknown, b: unknown): boolean {
  const ta = typeOf(a);
  return ta === typeOf(b) && (ta === 'number' || ta === 'string' || ta === 'boolean' || ta === 'null');
}

function compare(op: string, a: unknown, b: unknown): PreviewResult {
  if (op === '==' || op === '!=') {
    if (!sameKind(a, b)) return engine('comparação entre tipos diferentes');
    return bool((a === b) === (op === '=='));
  }
  if (typeof a !== 'number' || typeof b !== 'number') return engine('ordenação entre valores não numéricos');
  return bool(op === '>' ? a > b : op === '>=' ? a >= b : op === '<' ? a < b : a <= b);
}

function regexTest(kind: string, text: unknown, pattern: unknown, ignorecase: boolean): PreviewResult {
  if (Number.isInteger(text)) text = String(text); // o motor converte números para texto (evidência: str-match-number)
  if (typeof text !== 'string' || typeof pattern !== 'string') return engine('teste de texto com valor que não é string');
  // Só o subconjunto em que Java/Python e JavaScript concordam de forma evidente.
  if (/\(\?|\\[pPkKgGAzZhHRXbBQE]|\[\[|&&|[*+?}][+]/.test(pattern)) return engine('regex com sintaxe que difere entre motores');
  try {
    const re = new RegExp(kind === 'match' ? `^(?:${pattern})` : pattern, ignorecase ? 'i' : '');
    return bool(re.test(text));
  } catch {
    return engine('regex não compilou no navegador');
  }
}

function itemTest(subop: string, item: unknown, arg: unknown): PreviewResult {
  switch (subop) {
    case 'match':
    case 'search':
    case 'regex':
      return regexTest(subop, item, arg, false);
    case 'in':
    case 'not in': {
      if (!Array.isArray(arg)) return engine('in exige uma lista');
      if (arg.some((x) => !sameKind(x, item))) return engine('lista com tipos diferentes do valor');
      return bool(arg.includes(item) === (subop === 'in'));
    }
    case 'contains':
    case 'not contains': {
      if (!Array.isArray(item)) return engine('contains em valor que não é lista');
      if (item.some((x) => !sameKind(x, arg))) return engine('lista com tipos diferentes do valor');
      return bool(item.includes(arg) === (subop === 'contains'));
    }
    default:
      return compare(subop, item, arg);
  }
}

// Forma positiva: algum item satisfaz. Forma "is not": algum item NÃO satisfaz
// (comportamento observado no motor; ver docs/compatibility.md).
function anyItem(results: PreviewResult[], want: PreviewState = 'MATCH'): PreviewResult {
  if (results.some((r) => r.state === want)) return bool(true);
  const unk = results.find((r) => r.state === 'REQUIRES_ENGINE');
  return unk ?? bool(false);
}

const negate = (r: PreviewResult): PreviewResult => (r.state === 'REQUIRES_ENGINE' ? r : bool(r.state !== 'MATCH'));

export function evalLeaf(leaf: Leaf, ctx: PreviewContext): PreviewResult {
  const def = OP_BY_ID[leaf.op];
  if (!def) return engine('operador desconhecido');
  const lhs = refValue(leaf.lhs, ctx);
  if (!lhs.ok) return engine(lhs.reason);
  if (def.id === 'is defined') return bool(lhs.found);
  if (def.id === 'is not defined') return bool(!lhs.found);
  if (!lhs.found) return { state: 'NO_MATCH', missing: true }; // campo ausente não corresponde (inclusive com != e negações)
  const a = lhs.value;
  if (def.id === 'bool') return typeof a === 'boolean' ? bool(a) : engine('campo não booleano usado como condição');

  const rhs = operandValue(leaf.rhs, ctx);
  if (!rhs.ok) return engine(rhs.reason);
  if (!rhs.found) return engine('referência do lado direito ausente');
  const b = rhs.value;
  const negated = def.id.startsWith('is not ') || def.id.startsWith('not ');

  switch (def.rhs) {
    case 'pattern': {
      const kind = def.id.split(' ').pop() as string;
      const r = regexTest(kind, a, b, !!leaf.ignorecase);
      return negated ? negate(r) : r;
    }
    case 'select': {
      if (!Array.isArray(a)) return engine('select em valor que não é lista');
      return anyItem(a.map((x) => itemTest(leaf.subop || '==', x, b)), negated ? 'NO_MATCH' : 'MATCH');
    }
    case 'selectattr': {
      if (!Array.isArray(a)) return engine('selectattr em valor que não é lista');
      const p = parsePath(`event.${leaf.attr ?? ''}`);
      if (!p) return engine('atributo de selectattr não é um caminho simples');
      return anyItem(
        a.map((x) => {
          const v = resolve(x, p.segments);
          if (v.found) return itemTest(leaf.subop || '==', v.value, b);
          return negated ? engine('objeto sem o atributo em is not selectattr') : bool(false);
        }),
        negated ? 'NO_MATCH' : 'MATCH',
      );
    }
    case 'list':
      return itemTest(def.id, a, b);
    default:
      if (def.id === 'contains' || def.id === 'not contains') return itemTest(def.id, a, b);
      return compare(def.id, a, b);
  }
}

export function evalNode(node: ExprNode, ctx: PreviewContext, trace?: Map<string, PreviewResult>): PreviewResult {
  let r: PreviewResult;
  if (node.kind === 'leaf') r = evalLeaf(node, ctx);
  else if (node.kind === 'raw') r = engine('expressão livre só é avaliada pelo motor');
  else r = evalGroup(node, ctx, trace);
  trace?.set(node.id, r);
  return r;
}

function evalGroup(g: Group, ctx: PreviewContext, trace?: Map<string, PreviewResult>): PreviewResult {
  if (g.children.length === 0) return engine('grupo vazio');
  const rs = g.children.map((c) => evalNode(c, ctx, trace));
  const unk = rs.find((r) => r.state === 'REQUIRES_ENGINE');
  let r: PreviewResult;
  if (g.op === 'and') r = rs.some((x) => x.state === 'NO_MATCH') ? bool(false) : unk ?? bool(true);
  else r = rs.some((x) => x.state === 'MATCH') ? bool(true) : unk ?? bool(false);
  const missing = rs.some((x) => x.missing);
  if (!g.negated) return missing ? { ...r, missing } : r;
  // Evidência (bool-not-missing): not (...) com campo ausente não corresponde no motor,
  // mas a regra geral para grupos compostos só o motor confirma.
  return missing ? engine('negação envolvendo campo ausente') : negate(r);
}

// Validação estrutural e de escopo (camadas 1 e 2 da especificação).
// Não substitui a validação pelo motor (camada 4, Engine Test).

import type { Group, Rule, Ruleset } from './ir.ts';
import { walk } from './ir.ts';
import { parsePath } from './paths.ts';
import { DURATION_RE, OP_BY_ID } from './registry.ts';
import { actionDoc, nodeExpr } from './serialize.ts';

export interface Diagnostic {
  level: 'error' | 'warning';
  ruleId: string;
  nodeId?: string;
  message: string;
}

const ALIAS_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

function checkGroup(rule: Rule, g: Group, multi: boolean, out: Diagnostic[]) {
  const push = (level: Diagnostic['level'], message: string, nodeId?: string) => out.push({ level, ruleId: rule.id, nodeId, message });
  if (g.children.length === 0) push('error', 'Grupo sem condições.', g.id);
  walk(g, (n) => {
    if (n.kind === 'group') {
      if (n !== g && n.children.length === 0) push('error', 'Grupo sem condições.', n.id);
      return;
    }
    try {
      nodeExpr(n);
    } catch (e) {
      push('error', (e as Error).message, n.id);
      return;
    }
    if (n.kind === 'raw') return;
    const def = OP_BY_ID[n.op];
    const p = parsePath(n.lhs);
    if (!p) push('warning', `"${n.lhs}" não é um caminho simples; será emitido como está.`, n.id);
    else if (!multi && (p.ns === 'events' || p.ns === 'facts')) push('warning', `${p.ns} só existe em regras com múltiplas condições.`, n.id);
    if (n.rhs.kind === 'ref') {
      const r = parsePath(n.rhs.text);
      if (r && !multi && (r.ns === 'events' || r.ns === 'facts')) push('warning', `${r.ns} só existe em regras com múltiplas condições.`, n.id);
    }
    if (n.rhs.kind === 'literal') {
      const v = n.rhs.value;
      if (['>', '>=', '<', '<='].includes(n.op) && typeof v !== 'number') push('warning', 'Operador de ordem com valor não numérico.', n.id);
      if (def.rhs === 'list' && !Array.isArray(v)) push('error', `${n.op} exige uma lista, por exemplo ["a", "b"].`, n.id);
      if (def.rhs === 'pattern' && typeof v === 'string' && /\\[tnrf]/.test(v)) push('warning', 'O motor converte \\t, \\n, \\r e \\f dentro de textos.', n.id);
    }
  });
}

export function validateRule(rule: Rule, all: Rule[]): Diagnostic[] {
  const out: Diagnostic[] = [];
  const push = (level: Diagnostic['level'], message: string) => out.push({ level, ruleId: rule.id, message });
  const c = rule.condition;
  const multi = c.mode !== 'single';

  if (!rule.name.trim()) push('error', 'A regra precisa de um nome.');
  else if (all.filter((r) => r.name.trim() === rule.name.trim()).length > 1) push('error', 'Nome de regra duplicado no ruleset.');

  const matches = multi ? c.matches : c.matches.slice(0, 1);
  matches.forEach((m) => checkGroup(rule, m.expr, multi, out));

  if (multi) {
    if (c.matches.length < 2) push('warning', `${c.mode} faz sentido com duas ou mais condições.`);
    const aliases = c.matches.map((m) => m.alias.trim()).filter(Boolean);
    aliases.forEach((a) => {
      if (!ALIAS_RE.test(a)) push('error', `Alias inválido: ${a}`);
    });
    if (new Set(aliases).size !== aliases.length) push('error', 'Aliases repetidos na mesma regra.');
    if (c.timeout.trim() && !DURATION_RE.test(c.timeout.trim())) push('error', 'Timeout inválido. Use, por exemplo, "5 minutes".');
    if (c.mode === 'not_all' && !c.timeout.trim()) push('error', 'not_all precisa de timeout.');
    if (c.mode === 'all' && !c.timeout.trim()) push('warning', 'Sem timeout, a correlação aguarda até o TTL padrão dos eventos.');
    if (c.mode === 'all' && c.matches.length > 1) {
      let shared = false;
      c.matches.forEach((m) =>
        walk(m.expr, (n) => {
          if (n.kind === 'leaf' && ((n.rhs.kind === 'ref' && /^(events|facts)\./.test(n.rhs.text.trim())) || /^(events|facts)\./.test(n.lhs.trim()))) shared = true;
          if (n.kind === 'raw' && /\b(events|facts)\./.test(n.text)) shared = true;
        }),
      );
      if (!shared) push('warning', 'Nenhuma chave compartilhada entre as condições (ex.: mesmo host). Eventos de recursos diferentes vão correlacionar.');
    }
  } else {
    const only = c.matches[0].expr;
    if (only.children.length === 1 && only.children[0].kind === 'leaf' && only.children[0].op === 'is not defined' && !only.negated)
      push('warning', 'is not defined sozinho corresponde a todo evento sem o campo.');
  }

  const t = rule.throttle;
  if (t.mode) {
    if (multi) push('error', 'Throttling só vale para regra de condição única; não será emitido.');
    if (!DURATION_RE.test(t.window.trim())) push('error', 'Janela de throttling inválida. Use, por exemplo, "30 minutes".');
    if (t.groupBy.filter((s) => s.trim()).length === 0) push('error', 'Throttling exige group_by_attributes.');
    t.groupBy.filter((s) => s.trim()).forEach((s) => {
      const p = parsePath(s);
      if (!p || p.ns !== 'event') push('error', `group_by_attributes inválido: ${s}`);
    });
    if (t.mode === 'accumulate_within' && !(Number.isInteger(t.threshold) && t.threshold > 0)) push('error', 'Threshold precisa ser um inteiro positivo.');
  }

  try {
    actionDoc(rule.action);
  } catch (e) {
    push('error', (e as Error).message);
  }
  if ((rule.action.type === 'run_job_template' || rule.action.type === 'run_workflow_template') && (!rule.action.name.trim() || !rule.action.organization.trim()))
    push('error', 'Informe o nome do template e a organização.');
  return out;
}

export function validateRuleset(rs: Ruleset): Diagnostic[] {
  const out = rs.rules.flatMap((r) => validateRule(r, rs.rules));
  if (!rs.matchMultipleRules && rs.rules.filter((r) => r.enabled).length > 1)
    out.push({ level: 'warning', ruleId: '', message: 'Por padrão o motor entrega cada evento só à primeira regra que dispara. Para o mesmo evento alimentar várias regras (ex.: uma correlação), ative match_multiple_rules.' });
  if (!rs.name.trim()) out.push({ level: 'error', ruleId: '', message: 'O ruleset precisa de um nome.' });
  if (!(Number.isInteger(rs.source.port) && rs.source.port > 0 && rs.source.port < 65536)) out.push({ level: 'error', ruleId: '', message: 'Porta do webhook inválida.' });
  return out;
}

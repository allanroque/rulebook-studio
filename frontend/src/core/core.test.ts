import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { CASES } from './conformance-cases.ts';
import { lit, newGroup, newLeaf, newRule, newRuleset } from './ir.ts';
import { flatten, formatPath, parsePath, resolve } from './paths.ts';
import { evalNode } from './preview.ts';
import { OPERATORS } from './registry.ts';
import { conditionDoc, literalExpr, renderRulebook } from './serialize.ts';
import { validateRuleset } from './validate.ts';

interface Evidence {
  results: { id: string; fired: number; ok: boolean; condition: unknown }[];
}
const PROFILES = ['upstream-1.3.2', 'aap-2.7-de-supported', 'upstream-1.4.0.dev81'];
const load = (p: string) => JSON.parse(readFileSync(new URL(`../../../tests/conformance/evidence/${p}.json`, import.meta.url), 'utf8')) as Evidence;

describe('paths', () => {
  it('faz round-trip de chaves especiais e índices', () => {
    const text = 'event.payload.labels["app.kubernetes.io/name"][-1].x';
    const p = parsePath(text)!;
    expect(p.segments).toEqual(['payload', 'labels', 'app.kubernetes.io/name', -1, 'x']);
    expect(formatPath(p.ns, p.segments)).toBe(text);
  });
  it('recusa namespaces e sintaxes desconhecidas', () => {
    expect(parsePath('window.location')).toBeNull();
    expect(parsePath('event.payload.a b')).toBeNull();
    expect(parsePath('event.payload.x + 1')).toBeNull();
  });
  it('não resolve propriedades herdadas', () => {
    expect(resolve({ a: 1 }, ['constructor']).found).toBe(false);
    expect(resolve({ a: 1 }, ['__proto__']).found).toBe(false);
    expect(resolve([1, 2], ['length']).found).toBe(false);
  });
  it('diferencia ausente, null, false, 0 e vazio', () => {
    const e = { n: null, f: false, z: 0, s: '' };
    for (const k of ['n', 'f', 'z', 's']) expect(resolve(e, [k]).found).toBe(true);
    expect(resolve(e, ['x']).found).toBe(false);
  });
  it('marca chave com os dois tipos de aspas como não representável', () => {
    const f = flatten({ 'a"\'b': 1 });
    expect(f[1].representable).toBe(false);
  });
});

describe('serializer', () => {
  it('escolhe aspas sem escape e recusa o que o motor não aceita', () => {
    expect(literalExpr('a')).toBe('"a"');
    expect(literalExpr('say "hi"')).toBe(`'say "hi"'`);
    expect(() => literalExpr(`a"b'c`)).toThrow();
    expect(() => literalExpr([])).toThrow();
    expect(() => literalExpr({ a: 1 })).toThrow();
  });
  it('emite parênteses ao misturar and/or', () => {
    const rule = newRule('r');
    rule.condition.matches[0].expr = newGroup('and', [newGroup('or', [newLeaf('event.a', '==', lit(1)), newLeaf('event.b', '==', lit(2))]), newLeaf('event.c', '==', lit(3))]);
    expect(conditionDoc(rule)).toBe('(event.a == 1 or event.b == 2) and event.c == 3');
  });
  it('gera YAML que volta como a mesma estrutura', () => {
    const rs = newRuleset();
    rs.rules[0].condition.matches[0].expr = newGroup('and', [newLeaf('event.payload.host', '==', lit('a: "b" #c'))]);
    const { yaml, errors } = renderRulebook(rs);
    expect(errors).toEqual([]);
    const doc = parse(yaml) as { rules: { condition: string }[] }[];
    expect(doc[0].rules[0].condition).toBe(`event.payload.host == 'a: "b" #c'`);
  });
  it('bloqueia throttling em regra multi-evento', () => {
    const rs = newRuleset();
    const r = rs.rules[0];
    r.condition.matches[0].expr = newGroup('and', [newLeaf('event.a', '==', lit(1))]);
    r.condition.mode = 'all';
    r.throttle = { mode: 'once_within', window: '5 minutes', threshold: 1, groupBy: ['event.a'] };
    expect(validateRuleset(rs).some((d) => d.level === 'error' && d.message.includes('Throttling'))).toBe(true);
    expect(renderRulebook(rs).yaml).not.toContain('throttle');
  });
});

describe.each(PROFILES)('catálogo x evidência do motor (%s)', (profile) => {
  const evidence = load(profile);
  const byId = new Map(evidence.results.map((r) => [r.id, r]));
  it('toda a matriz foi executada e está conforme', () => {
    expect(evidence.results.length).toBe(CASES.length);
    expect(evidence.results.filter((r) => !r.ok).map((r) => r.id)).toEqual([]);
  });
  it('a evidência corresponde ao que o serializer emite hoje', () => {
    for (const c of CASES) expect(conditionDoc(c.rule), c.id).toEqual(byId.get(c.id)!.condition);
  });
  it('todo operador do catálogo tem caso positivo comprovado no motor', () => {
    for (const op of OPERATORS) {
      const used = CASES.filter((c) => c.expect > 0 && JSON.stringify(c.rule.condition).includes(`"op":"${op.id}"`));
      expect(used.length, op.id).toBeGreaterThan(0);
    }
  });
  it('o Quick Preview nunca contradiz o motor', () => {
    let definite = 0;
    for (const c of CASES) {
      if (c.rule.condition.mode !== 'single' || c.rule.throttle.mode || c.expectError) continue;
      const r = evalNode(c.rule.condition.matches[0].expr, { event: c.events[0].event, vars: c.vars ?? {} });
      if (r.state === 'REQUIRES_ENGINE') continue;
      definite += 1;
      expect(r.state === 'MATCH', `${c.id}: preview ${r.state}`).toBe(byId.get(c.id)!.fired > 0);
    }
    expect(definite).toBeGreaterThan(100);
  });
});

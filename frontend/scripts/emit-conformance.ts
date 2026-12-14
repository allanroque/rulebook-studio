// Compila a matriz de conformidade (IR -> rulebook YAML) para o runner Python.
import { writeFileSync } from 'node:fs';
import { stringify } from 'yaml';
import { CASES } from '../src/core/conformance-cases.ts';
import { ruleDoc } from '../src/core/serialize.ts';

const out = CASES.map((c) => {
  const doc = ruleDoc(c.rule);
  const rulebook = stringify([{ name: 'conformance', hosts: 'all', sources: [{ 'ansible.eda.webhook': { host: '0.0.0.0', port: 5000 } }], rules: [doc] }], { lineWidth: 0 });
  return { id: c.id, group: c.group, condition: doc.condition, throttle: doc.throttle ?? null, rulebook, events: c.events, vars: c.vars ?? {}, drain: c.drain ?? 1, expect: c.expect, expectError: c.expectError ?? false, note: c.note ?? null };
});
const target = new URL('../../tests/conformance/compiled.json', import.meta.url);
writeFileSync(target, JSON.stringify(out, null, 1) + '\n');
console.log(`${out.length} casos em tests/conformance/compiled.json`);

import { useEffect, useMemo, useState } from 'react';
import type { Group, Rule } from '../core/ir.ts';
import { findNode, mapNode, newRule, ref } from '../core/ir.ts';
import type { FieldInfo } from '../core/paths.ts';
import { flatten } from '../core/paths.ts';
import type { PreviewResult } from '../core/preview.ts';
import { evalNode } from '../core/preview.ts';
import { DOCS_CONDITIONS } from '../core/registry.ts';
import { renderRulebook } from '../core/serialize.ts';
import { validateRuleset } from '../core/validate.ts';
import { EventExplorer } from './EventExplorer.tsx';
import { RuleBuilder } from './RuleBuilder.tsx';
import type { Workspace } from './state.ts';
import { duplicateRule, leafFromField, loadWorkspace, parseEvent, sampleWorkspace, saveWorkspace } from './state.ts';
import type { Health } from './TestLab.tsx';
import { TestLab } from './TestLab.tsx';

function download(name: string, text: string, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function App() {
  const [ws, setWsRaw] = useState<Workspace>(loadWorkspace);
  const [selected, setSelected] = useState<FieldInfo | null>(null);
  const [targetGroupId, setTarget] = useState('');
  const [selectedLeafId, setSelectedLeaf] = useState('');
  const [health, setHealth] = useState<Health | null>(null);
  const [copied, setCopied] = useState(false);

  const setWs = (fn: (w: Workspace) => Workspace) => setWsRaw(fn);
  useEffect(() => saveWorkspace(ws), [ws]);
  useEffect(() => { document.documentElement.dataset.theme = ws.theme; }, [ws.theme]);
  useEffect(() => {
    let alive = true;
    let timer = 0;
    const check = (left: number) =>
      fetch('/api/health')
        .then((r) => (r.ok ? (r.json() as Promise<Health>) : null))
        .catch(() => null)
        .then((h) => {
          if (!alive) return;
          setHealth(h);
          if (!h?.engine_available && left > 0) timer = window.setTimeout(() => void check(left - 1), 4000);
        });
    void check(5);
    return () => { alive = false; clearTimeout(timer); };
  }, []);

  const rule = ws.ruleset.rules.find((r) => r.id === ws.activeRuleId) ?? ws.ruleset.rules[0];
  const setRule = (r: Rule) => setWs((w) => ({ ...w, ruleset: { ...w.ruleset, rules: w.ruleset.rules.map((x) => (x.id === r.id ? r : x)) } }));
  const multi = rule.condition.mode !== 'single';

  const currentEvent = ws.events.find((e) => e.id === ws.selectedEventId) ?? ws.events[0];
  const parsed = useMemo(() => parseEvent(currentEvent.text), [currentEvent.text]);
  const vars = useMemo(() => { try { const v: unknown = JSON.parse(ws.varsText || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined; } catch { return undefined; } }, [ws.varsText]);

  const knownPaths = useMemo(() => {
    const set = new Set<string>();
    for (const e of ws.events) { const p = parseEvent(e.text); if (p.ok) flatten(p.value).forEach((f) => f.depth > 0 && f.representable && set.add(f.path)); }
    return [...set];
  }, [ws.events]);

  const diagnostics = useMemo(() => validateRuleset(ws.ruleset), [ws.ruleset]);
  const rendered = useMemo(() => renderRulebook(ws.ruleset), [ws.ruleset]);
  const errors = diagnostics.filter((d) => d.level === 'error');
  const warnings = diagnostics.filter((d) => d.level === 'warning');

  const { trace, preview } = useMemo(() => {
    const trace = new Map<string, PreviewResult>();
    const preview = ws.ruleset.rules.map((r) => {
      const ms = r.condition.mode === 'single' ? r.condition.matches.slice(0, 1) : r.condition.matches;
      const parts = ms.map((m, i) => ({
        label: r.condition.mode === 'single' ? '' : m.alias || `evento ${i + 1}`,
        result: parsed.ok ? evalNode(m.expr, { event: parsed.value, vars }, trace) : ({ state: 'REQUIRES_ENGINE', reason: 'evento com JSON inválido' } as PreviewResult),
      }));
      return { ruleId: r.id, name: r.name, parts };
    });
    return { trace, preview };
  }, [ws.ruleset, parsed, vars]);

  // Grupo que recebe os campos clicados: o marcado, ou a raiz da primeira condição.
  const targetMatch = rule.condition.matches.find((m) => findNode(m.expr, targetGroupId)) ?? rule.condition.matches[0];
  const effectiveTarget = findNode(targetMatch.expr, targetGroupId) ? targetGroupId : targetMatch.expr.id;
  const leafMatch = rule.condition.matches.find((m) => findNode(m.expr, selectedLeafId)?.kind === 'leaf');

  const setExpr = (matchId: string, fn: (g: Group) => Group) =>
    setRule({ ...rule, condition: { ...rule.condition, matches: rule.condition.matches.map((m) => (m.id === matchId ? { ...m, expr: fn(m.expr) } : m)) } });

  const actions = {
    canUseAsValue: !!leafMatch,
    canCorrelate: multi,
    addCondition: (f: FieldInfo) => {
      const leaf = leafFromField(f);
      setExpr(targetMatch.id, (g) => mapNode(g, effectiveTarget, (n) => (n.kind === 'group' ? { ...n, children: [...n.children, leaf] } : n)));
      setSelectedLeaf(leaf.id);
    },
    useAsValue: (f: FieldInfo) => {
      if (leafMatch) setExpr(leafMatch.id, (g) => mapNode(g, selectedLeafId, (n) => (n.kind === 'leaf' ? { ...n, rhs: ref(f.path) } : n)));
    },
    addThrottle: (f: FieldInfo) => {
      const t = rule.throttle;
      setRule({ ...rule, throttle: { ...t, mode: t.mode || 'once_within', groupBy: [...new Set([...t.groupBy.filter((s) => s.trim()), f.path])] } });
    },
    correlate: (f: FieldInfo) => {
      const [first, ...rest] = rule.condition.matches;
      const alias = first.alias.trim() || 'primeiro';
      const target = `events.${alias}${f.path.slice('event'.length)}`;
      setRule({
        ...rule,
        condition: {
          ...rule.condition,
          matches: [{ ...first, alias }, ...rest.map((m) => ({ ...m, expr: { ...m.expr, children: [...m.expr.children, { ...leafFromField(f), op: '==', rhs: ref(target) }] } }))],
        },
      });
    },
  };

  const addRule = (r: Rule) => setWs((w) => ({ ...w, ruleset: { ...w.ruleset, rules: [...w.ruleset.rules, r] }, activeRuleId: r.id }));
  const blocked = rendered.errors.length || errors.length ? 'Corrija os erros do rulebook antes de testar.' : '';

  return (
    <>
      <header>
        <b><span className="brand">◆</span> EDA Rulebook Studio</b>
        <span className="tag">PROTÓTIPO · v0.2</span>
        <small className="grow">Do evento à regra testada no motor real</small>
        <span className={'chip ' + (health?.engine_available ? 'good' : 'warn')}>{health?.engine_available ? `● motor ${health.engine_version}` : '○ motor indisponível (só preview)'}</span>
        <a href={DOCS_CONDITIONS} target="_blank" rel="noreferrer">Conditions ↗</a>
        <button onClick={() => setWs((w) => ({ ...w, theme: w.theme === 'dark' ? 'light' : 'dark' }))}>{ws.theme === 'dark' ? 'Tema claro' : 'Tema escuro'}</button>
        <button onClick={() => { if (confirm('Descartar o workspace atual e voltar ao exemplo?')) { setWsRaw(sampleWorkspace()); setSelected(null); } }}>Restaurar exemplo</button>
      </header>
      <datalist id="known-paths">{knownPaths.map((p) => <option key={p} value={p} />)}</datalist>
      <main>
        <EventExplorer ws={ws} setWs={setWs} selected={selected} onSelect={setSelected} actions={actions} />

        <section className="panel">
          <div className="head">
            <span>02 · Rule Builder</span>
            <small>{ws.ruleset.rules.length} regra(s)</small>
          </div>
          <div className="body">
            <div className="tabs" role="tablist" aria-label="Regras">
              {ws.ruleset.rules.map((r) => {
                const bad = diagnostics.some((d) => d.ruleId === r.id && d.level === 'error');
                return (
                  <button key={r.id} role="tab" aria-selected={r.id === rule.id} className={'tab' + (r.id === rule.id ? ' active' : '') + (r.enabled ? '' : ' off')} onClick={() => setWs((w) => ({ ...w, activeRuleId: r.id }))}>
                    {bad && <span className="bad">✗ </span>}{r.name || '(sem nome)'}
                  </button>
                );
              })}
              <button className="tab" onClick={() => addRule(newRule(`Nova regra ${ws.ruleset.rules.length + 1}`))}>+ Regra</button>
            </div>
            <div className="row">
              <span className="grow" />
              <button onClick={() => addRule(duplicateRule(rule))}>Duplicar regra</button>
              <button disabled={ws.ruleset.rules.length < 2} onClick={() => setWs((w) => { const rules = w.ruleset.rules.filter((r) => r.id !== rule.id); return { ...w, ruleset: { ...w.ruleset, rules }, activeRuleId: rules[0].id }; })}>Excluir regra</button>
            </div>
            <RuleBuilder key={rule.id} rule={rule} onChange={setRule} ui={{ targetGroupId: effectiveTarget, selectedLeafId, setTarget, setSelectedLeaf, knownPaths, trace, diagnostics: diagnostics.filter((d) => d.ruleId === rule.id) }} />
          </div>
        </section>

        <div className="col">
          <section className="panel">
            <div className="head">
              <span>03 · Generated Rulebook</span>
              <span className="row tight">
                <button onClick={() => { void navigator.clipboard?.writeText(rendered.yaml); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? 'Copiado ✓' : 'Copiar YAML'}</button>
                <button onClick={() => download('rulebook.yml', rendered.yaml, 'text/yaml')}>Exportar .yml</button>
                <button title="Eventos e intervalos do replay, para repetir o teste" onClick={() => download('fixtures.json', JSON.stringify(ws.events.filter((e) => e.include).flatMap((e) => { const p = parseEvent(e.text); return p.ok ? [{ name: e.name, delay: e.delay, event: p.value }] : []; }), null, 2), 'application/json')}>Exportar fixtures</button>
              </span>
            </div>
            <div className="body">
              <div className="row">
                <label className="inline" htmlFor="rsname">Ruleset</label>
                <input id="rsname" className="grow" value={ws.ruleset.name} onChange={(e) => setWs((w) => ({ ...w, ruleset: { ...w.ruleset, name: e.target.value } }))} />
                <label className="inline" htmlFor="port">Porta do webhook</label>
                <input id="port" type="number" style={{ width: 90 }} value={ws.ruleset.source.port} onChange={(e) => setWs((w) => ({ ...w, ruleset: { ...w.ruleset, source: { ...w.ruleset.source, port: Number(e.target.value) } } }))} />
              </div>
              <div className="row">
                <label className="check" title="Sem isso, o evento é consumido pela primeira regra que dispara (comportamento comprovado no motor)">
                  <input type="checkbox" checked={ws.ruleset.matchMultipleRules} onChange={(e) => setWs((w) => ({ ...w, ruleset: { ...w.ruleset, matchMultipleRules: e.target.checked } }))} /> match_multiple_rules: o mesmo evento pode disparar várias regras
                </label>
              </div>
              {diagnostics.filter((d) => !d.ruleId).map((d, i) => <div key={i} className={(d.level === 'error' ? 'bad' : 'warn') + ' small'}>{d.level === 'error' ? '✗' : '⚠'} {d.message}</div>)}
              <div className="row">
                {errors.length === 0 && rendered.errors.length === 0 ? <span className="chip good">✓ Estrutura válida</span> : <span className="chip bad">✗ {errors.length} erro(s)</span>}
                {warnings.length > 0 && <span className="chip warn">⚠ {warnings.length} aviso(s)</span>}
                <span className="muted small">Validação estrutural do Studio. A palavra final é do motor (Engine Test).</span>
              </div>
              {rendered.errors.length > 0 && <div className="help errbox">Regras fora do YAML por erro: {rendered.errors.map((e) => ws.ruleset.rules.find((r) => r.id === e.ruleId)?.name).join(', ')}</div>}
              <pre className="yaml">{rendered.yaml}</pre>
            </div>
          </section>
          <TestLab ws={ws} setWs={setWs} yaml={rendered.yaml} blocked={blocked} health={health} preview={preview} previewEventName={currentEvent.name} />
        </div>
      </main>
      <footer>Projeto independente, sem vínculo oficial com produtos Red Hat. Amostras sintéticas. Nenhum evento sai desta máquina.</footer>
    </>
  );
}

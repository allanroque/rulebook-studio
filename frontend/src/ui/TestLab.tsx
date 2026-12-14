import { useState } from 'react';
import type { PreviewResult } from '../core/preview.ts';
import { Badge } from './RuleBuilder.tsx';
import type { Workspace } from './state.ts';
import { parseEvent } from './state.ts';

export interface Health {
  engine_available: boolean;
  engine_version: string;
  runner: string;
}

interface RuleMeta { index: number; name: string; match_multiple: boolean; enabled: boolean; removed_actions: string[]; multi: boolean; throttle: boolean; fired: number }
interface RunResult {
  status: 'completed' | 'error' | 'timeout';
  mode: string;
  image: string;
  engine_version: string;
  rulebook_sha256: string;
  duration_ms: number;
  rules: RuleMeta[];
  firings: { rule: number; event_seqs: number[]; delay_ms: number | null }[];
  events: { seq: number; matched_rules: number[] }[];
  errors: string[];
  log: string;
}

interface Props {
  ws: Workspace;
  setWs: (fn: (ws: Workspace) => Workspace) => void;
  yaml: string;
  blocked: string; // motivo que impede o teste, ou ''
  health: Health | null;
  preview: { ruleId: string; name: string; parts: { label: string; result: PreviewResult }[] }[];
  previewEventName: string;
}

export function TestLab({ ws, setWs, yaml, blocked, health, preview, previewEventName }: Props) {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<RunResult | null>(null);
  const [names, setNames] = useState<string[]>([]);
  const [error, setError] = useState('');

  const included = ws.events.filter((e) => e.include);
  const invalid = included.filter((e) => !parseEvent(e.text).ok);
  let vars: Record<string, unknown> | null = null;
  let varsError = '';
  try {
    const v: unknown = JSON.parse(ws.varsText.trim() || '{}');
    if (v === null || typeof v !== 'object' || Array.isArray(v)) varsError = 'vars precisa ser um objeto JSON.';
    else vars = v as Record<string, unknown>;
  } catch {
    varsError = 'vars: JSON inválido.';
  }
  const reason = blocked || (included.length === 0 ? 'Inclua ao menos um evento.' : invalid.length ? `JSON inválido em: ${invalid.map((e) => e.name).join(', ')}` : varsError);
  const total = included.reduce((s, e) => s + (e.delay || 0), 0) + ws.drain;

  const move = (id: string, dir: -1 | 1) => setWs((w) => {
    const i = w.events.findIndex((e) => e.id === id);
    const j = i + dir;
    if (j < 0 || j >= w.events.length) return w;
    const events = [...w.events];
    [events[i], events[j]] = [events[j], events[i]];
    return { ...w, events };
  });

  const run = async () => {
    setRunning(true);
    setError('');
    setResult(null);
    try {
      const body = { rulebook: yaml, vars, drain: ws.drain, events: included.map((e) => ({ delay: e.delay || 0, event: (parseEvent(e.text) as { value: unknown }).value })) };
      const res = await fetch('/api/test-runs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data: unknown = await res.json();
      if (!res.ok) throw new Error(typeof (data as { detail?: unknown }).detail === 'string' ? (data as { detail: string }).detail : `HTTP ${res.status}`);
      setNames(included.map((e) => e.name));
      setResult(data as RunResult);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
    }
  };

  const cell = (r: RuleMeta, matched: boolean, consumed: boolean) => {
    if (!r.enabled) return <span className="muted" title="Regra desabilitada">–</span>;
    if (matched) return <span className="chip good" title="Observado: a regra disparou com este evento">✓ MATCH</span>;
    if (consumed && !r.match_multiple) return <span className="chip warn" title="O evento disparou outra regra e, sem match_multiple_rules, não fica disponível para esta">· CONSUMIDO POR OUTRA REGRA</span>;
    if (r.multi) return <span className="chip" title="Regra multi-evento: sem disparo não dá para saber se o evento ficou aguardando">· NOT_OBSERVABLE</span>;
    if (r.throttle) return <span className="chip" title="Regra com throttling: pode não ter correspondido ou ter sido suprimida">· NO_MATCH / THROTTLED</span>;
    return <span className="chip bad" title="Observado: a regra não disparou com este evento">✗ NO_MATCH</span>;
  };

  return (
    <section className="panel">
      <div className="head">
        <span>04 · Test Lab</span>
        <small>{health?.engine_available ? `motor ${health.engine_version} · ${health.runner}` : 'motor indisponível'}</small>
      </div>
      <div className="body">
        <h3>Quick Preview <span className="chip warn">aproximado · não é o motor</span></h3>
        <div className="muted small">Evento selecionado: {previewEventName}</div>
        {preview.map((p) => (
          <div key={p.ruleId} className="prow">
            <span className="grow">{p.name}</span>
            {p.parts.map((x, i) => (
              <span key={i} className="ppart">{x.label && <span className="muted small">{x.label} </span>}<Badge r={x.result} /></span>
            ))}
          </div>
        ))}

        <h3>Engine Test <span className="chip good">ansible-rulebook real · match-only</span></h3>
        <div className="muted small">Roda uma cópia do rulebook em ambiente isolado e sem rede. As sources viram um replay destes eventos e as ações externas são removidas: nenhum job é disparado.</div>
        <table className="timeline">
          <thead>
            <tr><th></th><th>Evento</th><th title="Segundos após o evento anterior">Espera (s)</th><th></th></tr>
          </thead>
          <tbody>
            {ws.events.map((e, i) => (
              <tr key={e.id} className={e.include ? '' : 'off'}>
                <td><input type="checkbox" aria-label={`Incluir ${e.name}`} checked={e.include} onChange={(x) => setWs((w) => ({ ...w, events: w.events.map((y) => (y.id === e.id ? { ...y, include: x.target.checked } : y)) }))} /></td>
                <td>{e.name}</td>
                <td><input type="number" min={0} max={300} step={0.5} aria-label={`Espera antes de ${e.name}`} value={e.delay} style={{ width: 70 }} onChange={(x) => setWs((w) => ({ ...w, events: w.events.map((y) => (y.id === e.id ? { ...y, delay: Math.max(0, Number(x.target.value) || 0) } : y)) }))} /></td>
                <td className="nowrap">
                  <button className="icon" aria-label="Subir" disabled={i === 0} onClick={() => move(e.id, -1)}>↑</button>
                  <button className="icon" aria-label="Descer" disabled={i === ws.events.length - 1} onClick={() => move(e.id, 1)}>↓</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="row">
          <label className="inline" htmlFor="drain" title="Tempo que o motor fica ativo depois do último evento, para timeouts e once_after">Espera final (s)</label>
          <input id="drain" type="number" min={0} max={120} value={ws.drain} style={{ width: 70 }} onChange={(e) => setWs((w) => ({ ...w, drain: Math.min(120, Math.max(0, Number(e.target.value) || 0)) }))} />
          <label className="inline" htmlFor="vars">vars</label>
          <input id="vars" className="grow mono" spellCheck={false} value={ws.varsText} aria-invalid={!!varsError} onChange={(e) => setWs((w) => ({ ...w, varsText: e.target.value }))} />
        </div>
        <div className="row">
          <button className="primary" disabled={running || !!reason || !health?.engine_available} onClick={() => void run()}>{running ? 'Executando no motor…' : '▶ Executar no motor real'}</button>
          <span className="muted small">duração estimada: ~{Math.round(total + 4)}s</span>
          {reason && <span className="bad small">{reason}</span>}
          {!health?.engine_available && <span className="warn small">Backend ou motor indisponível: só o Quick Preview funciona.</span>}
        </div>
        {error && <div className="help errbox">✗ {error}</div>}
        {result && (
          <div className="result">
            <div className={'help ' + (result.status === 'completed' && !result.errors.length ? 'okbox' : 'errbox')}>
              {result.status === 'completed' ? (result.errors.length ? '⚠ Concluído com erros do motor' : '✓ Concluído') : result.status === 'timeout' ? '✗ Tempo esgotado' : '✗ O motor recusou o rulebook'} · motor {result.engine_version} · {(result.duration_ms / 1000).toFixed(1)}s · sha256 {result.rulebook_sha256.slice(0, 12)}
            </div>
            {result.errors.map((e, i) => <pre key={i} className="bad small">{e}</pre>)}
            {result.rules.some((r) => r.removed_actions.length) && (
              <div className="muted small">Ações removidas no teste: {result.rules.filter((r) => r.removed_actions.length).map((r) => `${r.name} (${r.removed_actions.join(', ')})`).join('; ')}</div>
            )}
            <div className="scroll">
              <table className="matrix">
                <thead>
                  <tr><th>#</th><th>Evento</th>{result.rules.map((r) => <th key={r.index}>{r.name}<div className="muted small">{r.fired} disparo(s)</div></th>)}</tr>
                </thead>
                <tbody>
                  {result.events.map((e) => (
                    <tr key={e.seq}><td>{e.seq}</td><td>{names[e.seq]}</td>{result.rules.map((r) => <td key={r.index}>{cell(r, e.matched_rules.includes(r.index), e.matched_rules.length > 0)}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
            {result.firings.length > 0 && (
              <>
                <h3>Disparos</h3>
                <ol className="firings">
                  {result.firings.map((f, i) => (
                    <li key={i}>
                      <b>{result.rules[f.rule]?.name}</b> com evento(s) {f.event_seqs.map((s) => `#${s} ${names[s] ?? ''}`).join(' + ') || 'derivado'}
                      {f.delay_ms !== null && <span className="muted"> · {f.delay_ms} ms após o último evento envolvido</span>}
                    </li>
                  ))}
                </ol>
              </>
            )}
            <details>
              <summary>Log do motor</summary>
              <pre className="log">{result.log}</pre>
            </details>
          </div>
        )}
      </div>
    </section>
  );
}

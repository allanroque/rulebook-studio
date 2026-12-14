import { useEffect, useState } from 'react';
import type { ExprNode, Group, Json, Leaf, Match, Operand, Rule } from '../core/ir.ts';
import { lit, mapNode, newGroup, newLeaf, newMatch, newRaw, ref } from '../core/ir.ts';
import type { PreviewResult } from '../core/preview.ts';
import { ACTIONS, DOCS_CONDITIONS, MODES, OPERATORS, OP_BY_ID, SELECTATTR_SUBOPS, SELECT_SUBOPS } from '../core/registry.ts';
import { tryExpr } from '../core/serialize.ts';
import type { Diagnostic } from '../core/validate.ts';

export interface BuilderUi {
  targetGroupId: string;
  selectedLeafId: string;
  setTarget: (id: string) => void;
  setSelectedLeaf: (id: string) => void;
  knownPaths: string[];
  trace: Map<string, PreviewResult>;
  diagnostics: Diagnostic[];
}

const CATEGORIES = ['Comparação', 'Listas', 'Existência', 'Strings', 'Arrays', 'Booleano'] as const;

export function Badge({ r }: { r?: PreviewResult }) {
  if (!r) return null;
  const map = { MATCH: ['good', '✓ MATCH'], NO_MATCH: ['bad', '✗ NO_MATCH'], REQUIRES_ENGINE: ['warn', '? MOTOR'] } as const;
  const [cls, text] = map[r.state];
  return (
    <span className={'chip ' + cls} title={r.reason ? `Requer o motor: ${r.reason}` : 'Quick Preview (aproximado)'}>
      {text}
    </span>
  );
}

type LitType = 'texto' | 'número' | 'booleano' | 'null' | 'lista';
const litType = (v: Json): LitType => (v === null ? 'null' : Array.isArray(v) ? 'lista' : typeof v === 'number' ? 'número' : typeof v === 'boolean' ? 'booleano' : 'texto');

function LiteralEditor({ value, onChange, types }: { value: Json; onChange: (v: Json) => void; types?: LitType[] }) {
  const t = litType(value);
  const [draft, setDraft] = useState(() => (t === 'lista' ? JSON.stringify(value) : t === 'número' ? String(value) : ''));
  const [error, setError] = useState('');
  useEffect(() => {
    if (t === 'lista') setDraft((d) => { try { return JSON.stringify(JSON.parse(d)) === JSON.stringify(value) ? d : JSON.stringify(value); } catch { return d; } });
    if (t === 'número') setDraft((d) => (Number(d) === value ? d : String(value)));
  }, [value, t]);
  const allowed = types ?? ['texto', 'número', 'booleano', 'null', 'lista'];
  const changeType = (n: LitType) => {
    setError('');
    if (n === 'texto') onChange(typeof value === 'string' ? value : value === null ? '' : Array.isArray(value) ? '' : String(value));
    else if (n === 'número') { const x = Number(value); const v = Number.isFinite(x) && typeof value !== 'boolean' && value !== null && value !== '' ? x : 0; setDraft(String(v)); onChange(v); }
    else if (n === 'booleano') onChange(true);
    else if (n === 'null') onChange(null);
    else { const v = Array.isArray(value) ? value : value === null || value === '' ? ['valor'] : [value]; setDraft(JSON.stringify(v)); onChange(v); }
  };
  return (
    <>
      <select aria-label="Tipo do valor" value={t} onChange={(e) => changeType(e.target.value as LitType)}>
        {allowed.map((x) => <option key={x}>{x}</option>)}
      </select>
      {t === 'texto' && <input className="grow" aria-label="Valor" value={value as string} onChange={(e) => onChange(e.target.value)} />}
      {t === 'número' && (
        <input className="grow" aria-label="Valor numérico" inputMode="decimal" value={draft} aria-invalid={!!error}
          onChange={(e) => { setDraft(e.target.value); const x = Number(e.target.value); if (e.target.value.trim() !== '' && Number.isFinite(x)) { setError(''); onChange(x); } else setError('Número inválido'); }} />
      )}
      {t === 'booleano' && (
        <select aria-label="Valor booleano" value={String(value)} onChange={(e) => onChange(e.target.value === 'true')}>
          <option>true</option>
          <option>false</option>
        </select>
      )}
      {t === 'lista' && (
        <input className="grow mono" aria-label="Lista em JSON" value={draft} aria-invalid={!!error} placeholder='["production", "staging"]'
          onChange={(e) => { setDraft(e.target.value); try { const v = JSON.parse(e.target.value) as Json; if (!Array.isArray(v)) throw new Error(); setError(''); onChange(v); } catch { setError('Use uma lista JSON'); } }} />
      )}
      {error && <span className="bad">{error}</span>}
    </>
  );
}

function OperandEditor({ value, onChange, listOnly }: { value: Operand; onChange: (o: Operand) => void; listOnly?: boolean }) {
  const side = (o: Operand, set: (o: Operand) => void) =>
    o.kind === 'literal' ? (
      <input className="grow" aria-label="Número" inputMode="decimal" defaultValue={String(o.value)} onChange={(e) => { const x = Number(e.target.value); if (Number.isFinite(x) && e.target.value.trim()) set(lit(x)); }} />
    ) : (
      <input className="grow mono" aria-label="Referência" list="known-paths" value={o.kind === 'ref' ? o.text : ''} onChange={(e) => set(ref(e.target.value))} />
    );
  return (
    <>
      <select aria-label="Origem do valor" value={value.kind} onChange={(e) => {
        const k = e.target.value;
        if (k === 'literal') onChange(lit(listOnly ? ['valor'] : ''));
        else if (k === 'ref') onChange(ref('event.payload.'));
        else onChange({ kind: 'arith', op: '+', lhs: ref('event.payload.'), rhs: lit(0) });
      }}>
        <option value="literal">Valor</option>
        <option value="ref">Campo / referência</option>
        {!listOnly && <option value="arith">Aritmética</option>}
      </select>
      {value.kind === 'literal' && <LiteralEditor value={value.value} onChange={(v) => onChange(lit(v))} types={listOnly ? ['lista'] : undefined} />}
      {value.kind === 'ref' && <input className="grow mono" aria-label="Campo ou referência" list="known-paths" value={value.text} placeholder="event.payload.limit, vars.disk_limit, events.alias.payload.host" onChange={(e) => onChange(ref(e.target.value))} />}
      {value.kind === 'arith' && (
        <>
          {side(value.lhs, (o) => onChange({ ...value, lhs: o }))}
          <select aria-label="Operação" value={value.op} onChange={(e) => onChange({ ...value, op: e.target.value as '+' | '-' })}>
            <option>+</option>
            <option>-</option>
          </select>
          <select aria-label="Tipo do segundo termo" value={value.rhs.kind} onChange={(e) => onChange({ ...value, rhs: e.target.value === 'literal' ? lit(0) : ref('vars.') })}>
            <option value="literal">número</option>
            <option value="ref">referência</option>
          </select>
          {side(value.rhs, (o) => onChange({ ...value, rhs: o }))}
        </>
      )}
    </>
  );
}

function LeafEditor({ leaf, ui, onChange, onRemove }: { leaf: Leaf; ui: BuilderUi; onChange: (l: Leaf) => void; onRemove: () => void }) {
  const def = OP_BY_ID[leaf.op];
  const expr = tryExpr(leaf);
  const selected = ui.selectedLeafId === leaf.id;
  const diags = ui.diagnostics.filter((d) => d.nodeId === leaf.id);
  const changeOp = (op: string) => {
    const nd = OP_BY_ID[op];
    let rhs = leaf.rhs;
    if (nd.rhs === 'list' && !(rhs.kind === 'literal' && Array.isArray(rhs.value))) rhs = lit(rhs.kind === 'literal' && rhs.value !== null && rhs.value !== '' && !Array.isArray(rhs.value) ? [rhs.value] : ['valor']);
    if (nd.rhs === 'pattern' && !(rhs.kind === 'literal' && typeof rhs.value === 'string')) rhs = lit(rhs.kind === 'literal' && typeof rhs.value === 'number' ? String(rhs.value) : '');
    if ((nd.rhs === 'value' || nd.rhs === 'select' || nd.rhs === 'selectattr') && rhs.kind === 'literal' && Array.isArray(rhs.value)) rhs = lit((rhs.value[0] ?? '') as Json);
    onChange({ ...leaf, op, rhs });
  };
  return (
    <div className={'leaf' + (selected ? ' sel' : '')} onFocusCapture={() => ui.setSelectedLeaf(leaf.id)} onClick={() => ui.setSelectedLeaf(leaf.id)}>
      <div className="row">
        <input className="grow mono" aria-label="Campo" list="known-paths" value={leaf.lhs} onChange={(e) => onChange({ ...leaf, lhs: e.target.value })} />
        <select aria-label="Operador" value={leaf.op} onChange={(e) => changeOp(e.target.value)}>
          {CATEGORIES.map((c) => (
            <optgroup key={c} label={c}>
              {OPERATORS.filter((o) => o.category === c).map((o) => (
                <option key={o.id} value={o.id}>{o.label}{o.id !== 'bool' ? ` · ${o.id}` : ''}</option>
              ))}
            </optgroup>
          ))}
        </select>
        <button className="icon" aria-label="Remover condição" title="Remover condição" onClick={onRemove}>×</button>
      </div>
      {def.rhs !== 'none' && (
        <div className="row">
          {def.rhs === 'selectattr' && <input aria-label="Atributo do objeto" placeholder="atributo" value={leaf.attr ?? ''} style={{ width: 110 }} onChange={(e) => onChange({ ...leaf, attr: e.target.value })} />}
          {(def.rhs === 'select' || def.rhs === 'selectattr') && (
            <select aria-label="Teste aplicado a cada item" value={leaf.subop || '=='} onChange={(e) => {
              const s = e.target.value;
              const wantList = s === 'in' || s === 'not in';
              const isList = leaf.rhs.kind === 'literal' && Array.isArray(leaf.rhs.value);
              onChange({ ...leaf, subop: s, rhs: wantList && !isList ? lit(['valor']) : !wantList && isList ? lit('') : leaf.rhs });
            }}>
              {(def.rhs === 'select' ? SELECT_SUBOPS : SELECTATTR_SUBOPS).map((s) => <option key={s}>{s}</option>)}
            </select>
          )}
          {def.rhs === 'pattern' ? (
            <>
              <input className="grow mono" aria-label="Padrão (regex)" placeholder="padrão" value={leaf.rhs.kind === 'literal' && typeof leaf.rhs.value === 'string' ? leaf.rhs.value : ''} onChange={(e) => onChange({ ...leaf, rhs: lit(e.target.value) })} />
              <label className="check"><input type="checkbox" checked={!!leaf.ignorecase} onChange={(e) => onChange({ ...leaf, ignorecase: e.target.checked })} /> ignorar maiúsculas</label>
            </>
          ) : def.rhs === 'select' || def.rhs === 'selectattr' ? (
            <LiteralEditor value={leaf.rhs.kind === 'literal' ? leaf.rhs.value : ''} onChange={(v) => onChange({ ...leaf, rhs: lit(v) })} types={leaf.subop === 'in' || leaf.subop === 'not in' ? ['lista'] : ['texto', 'número', 'booleano']} />
          ) : (
            <OperandEditor value={leaf.rhs} onChange={(rhs) => onChange({ ...leaf, rhs })} listOnly={def.rhs === 'list'} />
          )}
        </div>
      )}
      <div className="row exprline">
        <code className="grow">{expr.error ? <span className="bad">{expr.error}</span> : expr.text}</code>
        <Badge r={ui.trace.get(leaf.id)} />
      </div>
      {diags.map((d, i) => <div key={i} className={d.level === 'error' ? 'bad small' : 'warn small'}>{d.level === 'error' ? '✗' : '⚠'} {d.message}</div>)}
      {selected && (
        <div className="help">
          <b>{def.label}</b>: {def.description} <span className="muted">Uso: {def.benefit}</span>
          {def.restrictions && <div className="warn">Atenção: {def.restrictions}</div>}
          <div>Exemplo: <code>{def.example}</code> · <a href={DOCS_CONDITIONS} target="_blank" rel="noreferrer">referência ↗</a></div>
        </div>
      )}
    </div>
  );
}

function GroupEditor({ group, root, ui, onChange, onRemove }: { group: Group; root: boolean; ui: BuilderUi; onChange: (g: Group) => void; onRemove?: () => void }) {
  const isTarget = ui.targetGroupId === group.id;
  const setChild = (id: string, n: ExprNode | null) => onChange({ ...group, children: group.children.flatMap((c) => (c.id === id ? (n ? [n] : []) : [c])) });
  const add = (n: ExprNode) => { onChange({ ...group, children: [...group.children, n] }); ui.setTarget(group.id); if (n.kind === 'leaf') ui.setSelectedLeaf(n.id); };
  return (
    <div className={'group' + (isTarget ? ' target' : '') + (root ? ' root' : '')}>
      <div className="row grouphead" onClick={() => ui.setTarget(group.id)}>
        <div className="seg" role="group" aria-label="Operador lógico do grupo">
          <button className={group.op === 'and' ? 'on' : ''} aria-pressed={group.op === 'and'} onClick={() => onChange({ ...group, op: 'and' })}>and</button>
          <button className={group.op === 'or' ? 'on' : ''} aria-pressed={group.op === 'or'} onClick={() => onChange({ ...group, op: 'or' })}>or</button>
        </div>
        <label className="check"><input type="checkbox" checked={group.negated} onChange={(e) => onChange({ ...group, negated: e.target.checked })} /> not (…)</label>
        <span className="grow" />
        {isTarget && <span className="chip" title="Campos clicados no evento entram neste grupo">◎ destino dos cliques</span>}
        <Badge r={ui.trace.get(group.id)} />
        {!root && <button className="icon" aria-label="Remover grupo" title="Remover grupo" onClick={onRemove}>×</button>}
      </div>
      {group.children.length === 0 && <div className="muted small">Grupo vazio. Clique em um campo do evento ou adicione uma condição.</div>}
      {group.children.map((c, i) => (
        <div key={c.id}>
          {i > 0 && <div className="joiner">{group.op}</div>}
          {c.kind === 'leaf' && <LeafEditor leaf={c} ui={ui} onChange={(l) => setChild(c.id, l)} onRemove={() => setChild(c.id, null)} />}
          {c.kind === 'group' && <GroupEditor group={c} root={false} ui={ui} onChange={(g) => setChild(c.id, g)} onRemove={() => setChild(c.id, null)} />}
          {c.kind === 'raw' && (
            <div className="leaf">
              <div className="row">
                <textarea className="grow mono" rows={2} aria-label="Expressão livre" spellCheck={false} placeholder="event.payload.total - event.payload.used < vars.min_free" value={c.text} onChange={(e) => setChild(c.id, { ...c, text: e.target.value })} />
                <button className="icon" aria-label="Remover expressão" onClick={() => setChild(c.id, null)}>×</button>
              </div>
              <div className="row"><span className="muted small grow">Expressão livre: emitida como está e avaliada só pelo motor.</span><Badge r={ui.trace.get(c.id)} /></div>
            </div>
          )}
        </div>
      ))}
      <div className="row">
        <button onClick={() => add(newLeaf('event.payload.', '==', lit('')))}>+ Condição</button>
        <button onClick={() => add(newGroup(group.op === 'and' ? 'or' : 'and'))}>+ Grupo</button>
        <button onClick={() => add(newRaw(''))}>+ Expressão livre</button>
      </div>
    </div>
  );
}

interface Props {
  rule: Rule;
  onChange: (r: Rule) => void;
  ui: BuilderUi;
}

export function RuleBuilder({ rule, onChange, ui }: Props) {
  const c = rule.condition;
  const multi = c.mode !== 'single';
  const setMatch = (id: string, fn: (m: Match) => Match | null) => onChange({ ...rule, condition: { ...c, matches: c.matches.flatMap((m) => (m.id === id ? (fn(m) ? [fn(m) as Match] : []) : [m])) } });
  const ruleDiags = ui.diagnostics.filter((d) => !d.nodeId);
  const t = rule.throttle;
  const a = rule.action;
  const actionDef = ACTIONS.find((x) => x.id === a.type)!;
  const visible = multi ? c.matches : c.matches.slice(0, 1);

  return (
    <div>
      <div className="row">
        <input className="grow" aria-label="Nome da regra" value={rule.name} onChange={(e) => onChange({ ...rule, name: e.target.value })} />
        <label className="check"><input type="checkbox" checked={rule.enabled} onChange={(e) => onChange({ ...rule, enabled: e.target.checked })} /> habilitada</label>
      </div>

      <label htmlFor="mode">Modo de avaliação</label>
      <select id="mode" style={{ width: '100%' }} value={c.mode} onChange={(e) => {
        const mode = e.target.value as Rule['condition']['mode'];
        const matches = mode !== 'single' && c.matches.length < 2 ? [...c.matches, newMatch()] : c.matches;
        onChange({ ...rule, condition: { ...c, mode, matches, timeout: mode === 'any' ? '' : c.timeout || '5 minutes' } });
      }}>
        {MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
      </select>
      <div className="help">{MODES.find((m) => m.id === c.mode)!.help}</div>

      {visible.map((m, i) => (
        <div key={m.id} className={multi ? 'match' : ''}>
          {multi && (
            <div className="row">
              <b>Evento {i + 1}</b>
              <span className="muted mono">events.</span>
              <input aria-label={`Alias do evento ${i + 1}`} placeholder="alias (opcional)" value={m.alias} style={{ width: 150 }} onChange={(e) => setMatch(m.id, (x) => ({ ...x, alias: e.target.value }))} />
              <span className="grow" />
              <button disabled={c.matches.length <= 2} onClick={() => setMatch(m.id, () => null)}>Remover evento</button>
            </div>
          )}
          <GroupEditor group={m.expr} root ui={ui} onChange={(g) => setMatch(m.id, (x) => ({ ...x, expr: g }))} />
        </div>
      ))}
      {multi && (
        <div className="row">
          <button onClick={() => onChange({ ...rule, condition: { ...c, matches: [...c.matches, newMatch()] } })}>+ Evento</button>
          <label className="inline" htmlFor="timeout">Timeout</label>
          <input id="timeout" placeholder="5 minutes" value={c.timeout} style={{ width: 130 }} onChange={(e) => onChange({ ...rule, condition: { ...c, timeout: e.target.value } })} />
        </div>
      )}

      {ruleDiags.length > 0 && (
        <div className="diags">
          {ruleDiags.map((d, i) => <div key={i} className={d.level === 'error' ? 'bad' : 'warn'}>{d.level === 'error' ? '✗ Erro' : '⚠ Aviso'}: {d.message}</div>)}
        </div>
      )}

      <details open={!!t.mode}>
        <summary>Throttling {t.mode && <span className="chip">{t.mode}</span>}</summary>
        <div className="row">
          <select aria-label="Modo de throttling" className="grow" value={t.mode} disabled={multi} onChange={(e) => onChange({ ...rule, throttle: { ...t, mode: e.target.value as typeof t.mode } })}>
            <option value="">Desativado</option>
            <option value="once_within">once_within: reage na hora e suprime repetições na janela</option>
            <option value="once_after">once_after: aguarda a janela e entrega os matches únicos</option>
            <option value="accumulate_within">accumulate_within: dispara ao atingir o threshold</option>
          </select>
        </div>
        {multi && <div className="muted small">Disponível só para regra de condição única.</div>}
        {t.mode && !multi && (
          <>
            <div className="row">
              <label className="inline" htmlFor="window">Janela</label>
              <input id="window" value={t.window} style={{ width: 130 }} onChange={(e) => onChange({ ...rule, throttle: { ...t, window: e.target.value } })} />
              {t.mode === 'accumulate_within' && (
                <>
                  <label className="inline" htmlFor="threshold">Threshold</label>
                  <input id="threshold" type="number" min={1} value={t.threshold} style={{ width: 80 }} onChange={(e) => onChange({ ...rule, throttle: { ...t, threshold: Number(e.target.value) } })} />
                </>
              )}
            </div>
            <label htmlFor="groups">group_by_attributes (um caminho por linha; use "+ Throttling" no evento)</label>
            <textarea id="groups" rows={2} className="mono" spellCheck={false} value={t.groupBy.join('\n')} onChange={(e) => onChange({ ...rule, throttle: { ...t, groupBy: e.target.value.split('\n') } })} />
            <div className="muted small">Throttling não garante exactly-once nem idempotência. Unidades: milliseconds, seconds, minutes, hours, days.</div>
          </>
        )}
      </details>

      <details open>
        <summary>Ação <span className="chip">{a.type}</span></summary>
        <div className="row">
          <select aria-label="Tipo de ação" value={a.type} onChange={(e) => onChange({ ...rule, action: { ...a, type: e.target.value as typeof a.type } })}>
            {ACTIONS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
          <span className="muted small grow">{actionDef.help}</span>
        </div>
        {a.type === 'debug' && <input style={{ width: '100%' }} aria-label="Mensagem" value={a.msg} onChange={(e) => onChange({ ...rule, action: { ...a, msg: e.target.value } })} />}
        {(a.type === 'run_job_template' || a.type === 'run_workflow_template') && (
          <div className="row">
            <input className="grow" aria-label="Nome do template" placeholder="Nome do template" value={a.name} onChange={(e) => onChange({ ...rule, action: { ...a, name: e.target.value } })} />
            <input className="grow" aria-label="Organização" placeholder="Organização" value={a.organization} onChange={(e) => onChange({ ...rule, action: { ...a, organization: e.target.value } })} />
          </div>
        )}
        {(a.type === 'set_fact' || a.type === 'retract_fact' || a.type === 'post_event') && (
          <input style={{ width: '100%' }} aria-label="Ruleset de destino" placeholder="ruleset de destino (vazio = este)" value={a.ruleset} onChange={(e) => onChange({ ...rule, action: { ...a, ruleset: e.target.value } })} />
        )}
        {a.type !== 'debug' && a.type !== 'print_event' && (
          <>
            <label htmlFor="adata">{a.type.startsWith('run_') ? 'extra_vars (objeto JSON, opcional)' : a.type === 'post_event' ? 'event (objeto JSON)' : 'fact (objeto JSON)'}</label>
            <textarea id="adata" rows={2} className="mono" spellCheck={false} placeholder='{"target_host": "{{ event.payload.host }}"}' value={a.data} onChange={(e) => onChange({ ...rule, action: { ...a, data: e.target.value } })} />
          </>
        )}
        {actionDef.external && <div className="muted small">Ação externa: no Engine Test ela é removida e nenhum job é disparado.</div>}
      </details>
    </div>
  );
}

export { mapNode };

import { useMemo, useRef, useState } from 'react';
import type { FieldInfo } from '../core/paths.ts';
import { fieldStats, flatten } from '../core/paths.ts';
import type { StudioEvent, Workspace } from './state.ts';
import { importEvents, isSecretKey, parseEvent } from './state.ts';

interface Props {
  ws: Workspace;
  setWs: (fn: (ws: Workspace) => Workspace) => void;
  selected: FieldInfo | null;
  onSelect: (f: FieldInfo | null) => void;
  actions: {
    addCondition: (f: FieldInfo) => void;
    useAsValue: (f: FieldInfo) => void;
    addThrottle: (f: FieldInfo) => void;
    correlate: (f: FieldInfo) => void;
    canUseAsValue: boolean;
    canCorrelate: boolean;
  };
}

function shortValue(f: FieldInfo): string {
  if (f.type === 'object') return '{…}';
  if (f.type === 'array') return `[${(f.value as unknown[]).length} itens]`;
  if (isSecretKey(f.key) && f.type === 'string') return '"••••••"';
  const s = JSON.stringify(f.value);
  return s.length > 80 ? s.slice(0, 77) + '…' : s;
}

export function EventExplorer({ ws, setWs, selected, onSelect, actions }: Props) {
  const [importing, setImporting] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState('');
  const [filter, setFilter] = useState('');
  const [copied, setCopied] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const current = ws.events.find((e) => e.id === ws.selectedEventId) ?? ws.events[0];
  const parsed = useMemo(() => parseEvent(current.text), [current.text]);
  const fields = useMemo(() => (parsed.ok ? flatten(parsed.value) : []), [parsed]);
  const samples = useMemo(() => ws.events.map((e) => parseEvent(e.text)).flatMap((p) => (p.ok ? [p.value] : [])), [ws.events]);
  const shown = filter.trim() ? fields.filter((f) => f.path.toLowerCase().includes(filter.toLowerCase()) || JSON.stringify(f.value ?? null).toLowerCase().includes(filter.toLowerCase())) : fields;

  const patch = (id: string, p: Partial<StudioEvent>) => setWs((w) => ({ ...w, events: w.events.map((e) => (e.id === id ? { ...e, ...p } : e)) }));

  const doImport = (text: string) => {
    const r = importEvents(text);
    if (r.error) return setImportError(r.error);
    setWs((w) => ({ ...w, events: [...w.events, ...r.events], selectedEventId: r.events[0].id }));
    setImporting(false);
    setImportText('');
    setImportError('');
  };

  const copy = (text: string, what: string) => {
    void navigator.clipboard?.writeText(text);
    setCopied(what);
    setTimeout(() => setCopied(''), 1500);
  };

  const stats = selected ? fieldStats(samples, selected.segments) : null;

  return (
    <section className="panel">
      <div className="head">
        <span>01 · Event Explorer</span>
        <small>{ws.events.length} amostras</small>
      </div>
      <div className="body">
        <div className="event-list" role="listbox" aria-label="Amostras de eventos">
          {ws.events.map((e) => {
            const ok = parseEvent(e.text).ok;
            return (
              <button key={e.id} role="option" aria-selected={e.id === current.id} className={'event-item' + (e.id === current.id ? ' active' : '')} onClick={() => { setWs((w) => ({ ...w, selectedEventId: e.id })); onSelect(null); }}>
                <span>{e.name}</span>
                {!ok && <span className="chip bad">JSON inválido</span>}
              </button>
            );
          })}
        </div>
        <div className="row">
          <input className="grow" aria-label="Nome da amostra" value={current.name} onChange={(e) => patch(current.id, { name: e.target.value })} />
          <button onClick={() => setWs((w) => { const n = { ...current, id: 'e' + Date.now().toString(36), name: current.name + ' (cópia)' }; return { ...w, events: [...w.events, n], selectedEventId: n.id }; })}>Duplicar</button>
          <button disabled={ws.events.length < 2} onClick={() => setWs((w) => { const events = w.events.filter((e) => e.id !== current.id); return { ...w, events, selectedEventId: events[0].id }; })}>Remover</button>
          <button onClick={() => setImporting((v) => !v)}>Importar</button>
        </div>
        {importing && (
          <div className="import">
            <label htmlFor="imp">Cole um objeto JSON, uma lista ou NDJSON (um evento por linha)</label>
            <textarea id="imp" rows={5} spellCheck={false} value={importText} onChange={(e) => setImportText(e.target.value)} />
            <div className="row">
              <button className="primary" onClick={() => doImport(importText)}>Adicionar eventos</button>
              <button onClick={() => fileRef.current?.click()}>Abrir arquivo…</button>
              <input ref={fileRef} type="file" accept=".json,.ndjson,.jsonl,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void f.text().then(doImport); e.target.value = ''; }} />
              {importError && <span className="bad">{importError}</span>}
            </div>
          </div>
        )}
        <label htmlFor="payload">Evento como o motor o enxerga (JSON)</label>
        <textarea id="payload" rows={8} spellCheck={false} value={current.text} onChange={(e) => { patch(current.id, { text: e.target.value }); onSelect(null); }} aria-invalid={!parsed.ok} />
        <div className="row">
          {parsed.ok ? <span className="chip good">✓ JSON válido</span> : <span className="chip bad">✗ {parsed.error}</span>}
          {parsed.ok && <button onClick={() => patch(current.id, { text: JSON.stringify(parsed.value, null, 2) })}>Formatar</button>}
          <input className="grow" placeholder="Filtrar campos ou valores" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
        {!parsed.ok ? (
          <div className="help warnbox">Corrija o JSON para explorar os campos. Preview e testes ficam bloqueados para este evento.</div>
        ) : (
          <div className="tree" role="tree" aria-label="Campos do evento">
            {shown.map((f) => (
              <button
                key={f.path}
                role="treeitem"
                aria-selected={selected?.path === f.path}
                className={'node' + (selected?.path === f.path ? ' sel' : '')}
                style={{ paddingLeft: 6 + f.depth * 14 }}
                title={`${f.path} · ${f.type}`}
                onClick={() => onSelect(f)}
                onDoubleClick={() => f.depth > 0 && f.representable && actions.addCondition(f)}
              >
                <span className="key">{f.key}</span>
                <span className="type">: </span>
                <span className={'value t-' + f.type}>{shortValue(f)}</span>
              </button>
            ))}
          </div>
        )}
        {selected ? (
          <div className="detail">
            <code>{selected.path}</code>
            <div className="muted">
              tipo <b>{selected.type}</b>
              {stats && <> · presente em {stats.present}/{stats.total} amostras{stats.types.length > 1 && <> · <span className="warn">tipos mistos: {stats.types.join(', ')}</span></>}</>}
            </div>
            {!selected.representable ? (
              <div className="bad">A chave tem aspas simples e duplas; o motor não consegue referenciá-la.</div>
            ) : (
              <div className="row">
                <button className="primary" disabled={selected.depth === 0} onClick={() => actions.addCondition(selected)}>+ Condição</button>
                <button disabled={!actions.canUseAsValue} title="Usa este campo como lado direito da condição selecionada" onClick={() => actions.useAsValue(selected)}>Comparar com a condição selecionada</button>
                <button onClick={() => actions.addThrottle(selected)}>+ Throttling</button>
                <button disabled={!actions.canCorrelate} title="Exige o mesmo valor deste campo entre os eventos da regra (all/any/not_all)" onClick={() => actions.correlate(selected)}>Chave de correlação</button>
                <button onClick={() => copy(selected.path, 'caminho')}>Copiar caminho</button>
                <button onClick={() => copy(JSON.stringify(selected.value), 'valor')}>Copiar valor</button>
                {copied && <span className="good">{copied} copiado</span>}
              </div>
            )}
          </div>
        ) : (
          <div className="help">Clique em um campo para ver caminho, tipo e ações. Duplo clique adiciona a condição direto.</div>
        )}
      </div>
    </section>
  );
}

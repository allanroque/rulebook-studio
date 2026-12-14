import type { ExprNode, Group, Json, Leaf, Rule, Ruleset } from '../core/ir.ts';
import { lit, newGroup, newLeaf, newMatch, newRule, ref, uid } from '../core/ir.ts';
import type { FieldInfo } from '../core/paths.ts';
import { suggestOperator } from '../core/registry.ts';

export interface StudioEvent {
  id: string;
  name: string;
  text: string; // JSON como digitado; o evento válido é derivado
  delay: number; // segundos após o evento anterior no replay
  include: boolean;
}

export interface Workspace {
  version: 1;
  ruleset: Ruleset;
  events: StudioEvent[];
  selectedEventId: string;
  activeRuleId: string;
  varsText: string;
  drain: number;
  theme: 'dark' | 'light';
}

export type Parsed = { ok: true; value: Record<string, unknown> } | { ok: false; error: string };

export function parseEvent(text: string): Parsed {
  try {
    const v: unknown = JSON.parse(text);
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return { ok: false, error: 'O evento precisa ser um objeto JSON.' };
    return { ok: true, value: v as Record<string, unknown> };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

const ev = (name: string, body: Json, delay = 0): StudioEvent => ({ id: uid('e'), name, text: JSON.stringify(body, null, 2), delay, include: true });

// Amostras sintéticas. Não são contratos oficiais de Datadog, ServiceNow ou Zabbix.
function sampleEvents(): StudioEvent[] {
  return [
    ev('Datadog · disco cheio', {
      payload: {
        alert_id: 'DD-1042', alert: 'disk_full', host: 'rhel-prod-01', environment: 'production', severity: 'critical', transition: 'Triggered',
        disk_usage: 96.5, filesystem: '/var', maintenance: false, service: { name: 'payments', critical: true }, tags: ['linux', 'pci'],
        samples: [72, 89, 96.5], labels: { 'app.kubernetes.io/name': 'payments' }, message: 'Disk usage exceeded threshold on /var',
      },
    }),
    ev('Datadog · serviço fora', { payload: { alert_id: 'DD-1043', alert: 'service_down', host: 'rhel-prod-01', environment: 'production', severity: 'critical', service: { name: 'payments', critical: true } } }, 2),
    ev('ServiceNow · incidente', { payload: { number: 'INC001234', host: 'rhel-prod-02', priority: 2, state: 'new', category: 'infrastructure', ci: { name: 'payments', criticality: 'high' }, tags: ['production', 'linux'] } }, 1),
    ev('Zabbix · rede', { payload: { host: 'switch-01', severity: 4, interfaces: [{ name: 'eth0', status: 'down' }, { name: 'eth1', status: 'up' }], message: 'Link down', recovered: false } }, 1),
  ];
}

export function sampleWorkspace(): Workspace {
  const disk = newRule('Disco crítico em produção');
  disk.condition.matches[0].expr = newGroup('and', [
    newLeaf('event.payload.alert', '==', lit('disk_full')),
    newLeaf('event.payload.environment', '==', lit('production')),
    newLeaf('event.payload.disk_usage', '>=', lit(95)),
  ]);
  disk.action = { type: 'run_job_template', msg: '', name: 'Remediar disco cheio', organization: 'Default', data: '{"target_host": "{{ event.payload.host }}"}', ruleset: '' };

  const corr = newRule('Disco e serviço no mesmo host');
  corr.condition = {
    mode: 'all',
    timeout: '10 seconds',
    matches: [
      { ...newMatch('disk'), expr: newGroup('and', [newLeaf('event.payload.alert', '==', lit('disk_full'))]) },
      { ...newMatch('svc'), expr: newGroup('and', [newLeaf('event.payload.alert', '==', lit('service_down')), newLeaf('event.payload.host', '==', ref('events.disk.payload.host'))]) },
    ],
  };
  corr.action = { type: 'debug', msg: 'Disco e serviço afetados em {{ events.disk.payload.host }}', name: '', organization: 'Default', data: '', ruleset: '' };

  const events = sampleEvents();
  return {
    version: 1,
    ruleset: { name: 'EDA Studio', hosts: 'all', source: { host: '0.0.0.0', port: 5000 }, matchMultipleRules: true, rules: [disk, corr] },
    events,
    selectedEventId: events[0].id,
    activeRuleId: disk.id,
    varsText: '{}',
    drain: 2,
    theme: 'dark',
  };
}

const KEY = 'eda-rulebook-studio:v1';

export function loadWorkspace(): Workspace {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const ws = JSON.parse(raw) as Workspace;
      if (ws.version === 1 && ws.ruleset?.rules?.length && ws.events?.length) return { ...ws, ruleset: { ...ws.ruleset, matchMultipleRules: !!ws.ruleset.matchMultipleRules } };
    }
  } catch {
    /* estado salvo ilegível: volta ao exemplo */
  }
  return sampleWorkspace();
}

export function saveWorkspace(ws: Workspace): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(ws));
  } catch {
    /* sem armazenamento disponível */
  }
}

/** Aceita um objeto, uma lista de objetos ou NDJSON. */
export function importEvents(text: string): { events: StudioEvent[]; error?: string } {
  const t = text.trim();
  if (!t) return { events: [], error: 'Nada para importar.' };
  let items: unknown[];
  try {
    const v: unknown = JSON.parse(t);
    items = Array.isArray(v) ? v : [v];
  } catch {
    try {
      items = t.split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l) as unknown);
    } catch (e) {
      return { events: [], error: 'JSON/NDJSON inválido: ' + (e as Error).message };
    }
  }
  const bad = items.findIndex((x) => x === null || typeof x !== 'object' || Array.isArray(x));
  if (bad >= 0) return { events: [], error: `O item ${bad + 1} não é um objeto JSON.` };
  if (items.length > 200) return { events: [], error: 'Máximo de 200 eventos por importação.' };
  return { events: items.map((x, i) => ev(`Importado ${i + 1}`, x as Json)) };
}

/** Monta a condição sugerida a partir de um campo clicado. */
export function leafFromField(f: FieldInfo): Leaf {
  const op = suggestOperator(f.type, f.value);
  const leaf = newLeaf(f.path, op, lit(''));
  if (op === 'is selectattr') {
    const first = (f.value as unknown[]).find((x) => x !== null && typeof x === 'object' && !Array.isArray(x)) as Record<string, unknown>;
    const attr = Object.keys(first).find((k) => ['string', 'number', 'boolean'].includes(typeof first[k])) ?? Object.keys(first)[0] ?? '';
    leaf.attr = attr;
    const v = first[attr];
    leaf.rhs = lit(['string', 'number', 'boolean'].includes(typeof v) ? (v as Json) : '');
  } else if (op === 'contains') {
    const v = (f.value as unknown[])[0];
    leaf.rhs = lit(['string', 'number', 'boolean'].includes(typeof v) ? (v as Json) : '');
  } else if (f.type === 'string' || f.type === 'number' || f.type === 'null') {
    leaf.rhs = lit(f.value as Json);
  }
  return leaf;
}

export function cloneWithNewIds<T extends ExprNode>(node: T): T {
  if (node.kind === 'group') return { ...node, id: uid('g'), children: node.children.map(cloneWithNewIds) } as T;
  return { ...node, id: uid(node.kind === 'leaf' ? 'l' : 'r') } as T;
}

export function duplicateRule(r: Rule): Rule {
  return {
    ...r,
    id: uid('rule'),
    name: r.name + ' (cópia)',
    condition: { ...r.condition, matches: r.condition.matches.map((m) => ({ ...m, id: uid('m'), expr: cloneWithNewIds(m.expr) as Group })) },
    throttle: { ...r.throttle, groupBy: [...r.throttle.groupBy] },
    action: { ...r.action },
  };
}

const SECRET_KEY = /pass(word)?|token|secret|authorization|cookie|api[_-]?key|credential/i;
export const isSecretKey = (k: string) => SECRET_KEY.test(k);

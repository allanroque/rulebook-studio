// Caminhos de atributos no formato aceito pelas condições do ansible-rulebook:
// event.payload.host, event.payload.labels["app.kubernetes.io/name"], event.payload.samples[-1]

export type Segment = string | number;
export interface PathRef {
  ns: string;
  segments: Segment[];
}

export const NAMESPACES = ['event', 'events', 'fact', 'facts', 'vars'] as const;
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Uma chave pode ser escrita como texto entre aspas? O motor não tem escape de aspas. */
export function keyIsRepresentable(key: string): boolean {
  return !(key.includes('"') && key.includes("'"));
}

export function formatSegment(seg: Segment): string {
  if (typeof seg === 'number') return `[${seg}]`;
  if (IDENT.test(seg)) return `.${seg}`;
  if (!seg.includes('"')) return `["${seg}"]`;
  return `['${seg}']`;
}

export function formatPath(ns: string, segments: Segment[]): string {
  return ns + segments.map(formatSegment).join('');
}

/** Parser estrito. Retorna null quando o texto não é um caminho simples. */
export function parsePath(text: string): PathRef | null {
  const s = text.trim();
  const head = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s);
  if (!head) return null;
  const ns = head[0];
  if (!(NAMESPACES as readonly string[]).includes(ns)) return null;
  const segments: Segment[] = [];
  let i = ns.length;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '.') {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i + 1));
      if (!m) return null;
      segments.push(m[0]);
      i += 1 + m[0].length;
    } else if (ch === '[') {
      const rest = s.slice(i + 1);
      const num = /^(-?\d+)\]/.exec(rest);
      if (num) {
        segments.push(Number(num[1]));
        i += 1 + num[0].length;
        continue;
      }
      const q = rest[0];
      if (q !== '"' && q !== "'") return null;
      const end = rest.indexOf(q, 1);
      if (end < 0 || rest[end + 1] !== ']') return null;
      segments.push(rest.slice(1, end));
      i += 1 + end + 2;
    } else {
      return null;
    }
  }
  return { ns, segments };
}

export interface Resolved {
  found: boolean;
  value?: unknown;
}

const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/** Resolve segmentos usando apenas propriedades próprias (nada herdado do protótipo). */
export function resolve(root: unknown, segments: Segment[]): Resolved {
  let cur: unknown = root;
  for (const seg of segments) {
    if (Array.isArray(cur)) {
      if (typeof seg !== 'number') return { found: false };
      const idx = seg < 0 ? cur.length + seg : seg;
      if (idx < 0 || idx >= cur.length) return { found: false };
      cur = cur[idx];
    } else if (cur !== null && typeof cur === 'object') {
      const key = String(seg);
      if (typeof seg === 'number' || !own(cur, key)) return { found: false };
      cur = (cur as Record<string, unknown>)[key];
    } else {
      return { found: false };
    }
  }
  return { found: true, value: cur };
}

export type ValueType = 'null' | 'array' | 'object' | 'string' | 'number' | 'boolean';
export function typeOf(v: unknown): ValueType {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  return typeof v as ValueType;
}

export interface FieldInfo {
  path: string;
  segments: Segment[];
  key: string;
  depth: number;
  type: ValueType;
  value: unknown;
  representable: boolean;
}

/** Achata o evento em uma lista de campos, na ordem da árvore. */
export function flatten(event: unknown, ns = 'event'): FieldInfo[] {
  const out: FieldInfo[] = [];
  const visit = (v: unknown, segments: Segment[], key: string, depth: number, ok: boolean) => {
    out.push({ path: formatPath(ns, segments), segments, key, depth, type: typeOf(v), value: v, representable: ok });
    if (Array.isArray(v)) v.forEach((x, i) => visit(x, [...segments, i], String(i), depth + 1, ok));
    else if (v !== null && typeof v === 'object')
      for (const k of Object.keys(v)) visit((v as Record<string, unknown>)[k], [...segments, k], k, depth + 1, ok && keyIsRepresentable(k));
  };
  visit(event, [], ns, 0, true);
  return out;
}

export interface FieldStats {
  present: number;
  total: number;
  types: ValueType[];
}

/** Presença e tipos observados de um caminho entre as amostras informadas. */
export function fieldStats(samples: unknown[], segments: Segment[]): FieldStats {
  const types = new Set<ValueType>();
  let present = 0;
  for (const s of samples) {
    const r = resolve(s, segments);
    if (r.found) {
      present += 1;
      types.add(typeOf(r.value));
    }
  }
  return { present, total: samples.length, types: [...types] };
}

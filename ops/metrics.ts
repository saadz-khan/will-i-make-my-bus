// Just enough of the Prometheus text format. No package needed.
const BUCKETS = [0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 1, 5];
const counters = new Map<string, number>(), gauges = new Map<string, () => number | null>(), help = new Map<string, [string, string]>();
const times = new Map<string, { n: number[]; sum: number; count: number }>();

export function describe(name: string, type: "counter" | "gauge" | "histogram", text: string) { help.set(name, [type, text]); }
const key = (name: string, labels?: Record<string, string>) => labels ? `${name}{${Object.entries(labels).map(([k, v]) => `${k}="${v}"`).join(",")}}` : name;
export function add(name: string, labels?: Record<string, string>, by = 1) { const k = key(name, labels); counters.set(k, (counters.get(k) ?? 0) + by); }
export function gauge(name: string, read: () => number | null) { gauges.set(name, read); }
export function observe(name: string, seconds: number) {
  let h = times.get(name);
  if (!h) times.set(name, h = { n: BUCKETS.map(() => 0), sum: 0, count: 0 });
  h.sum += seconds; h.count++;
  for (let i = BUCKETS.length - 1; i >= 0 && seconds <= BUCKETS[i]; i--) h.n[i]++;
}
export function text(): string {
  const out: string[] = [], of = (k: string) => k.split("{")[0];
  for (const [name, [type, words]] of help) {
    out.push(`# HELP ${name} ${words}`, `# TYPE ${name} ${type}`);
    for (const [k, v] of counters) if (of(k) === name) out.push(`${k} ${v}`);
    const g = gauges.get(name)?.();
    if (g !== undefined) out.push(`${name} ${g ?? "NaN"}`);
    const h = times.get(name);
    if (h) out.push(...BUCKETS.map((b, i) => `${name}_bucket{le="${b}"} ${h.n[i]}`), `${name}_bucket{le="+Inf"} ${h.count}`, `${name}_sum ${h.sum}`, `${name}_count ${h.count}`);
  }
  return out.join("\n") + "\n";
}

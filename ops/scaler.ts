// Tells Kubernetes' autoscaler two numbers: how busy each pod is, and how many warnings are waiting.
// Stands in for metrics-server and a queue adapter such as KEDA, so scaling can be tested with nothing extra installed.
// It reads the same place metrics-server does: the kubelet's /metrics/resource. On a real cluster, install those two instead.
import { readFileSync } from "node:fs";
import { createServer, request } from "node:https";
import { open } from "./db.ts";

const SA = "/var/run/secrets/kubernetes.io/serviceaccount/", inside = !!process.env.TLS, ca = inside ? readFileSync(SA + "ca.crt") : undefined, db = open(process.env.DATABASE_URL ?? "", 1);
const kube = (path: string) => new Promise<string>((ok, no) => {
  const q = request({ host: "kubernetes.default.svc", path, ca, timeout: 4000, headers: { authorization: "Bearer " + readFileSync(SA + "token", "utf8") } }, r => { let b = ""; r.on("data", d => b += d); r.on("end", () => r.statusCode === 200 ? ok(b) : no(new Error(`${path}: ${r.statusCode}`))); });
  q.on("timeout", () => q.destroy(new Error("slow"))); q.on("error", no); q.end();
});
type Sample = { at: number; cpu: number; memory: number };
const seen = new Map<string, Sample[]>(); // "namespace/pod/container" -> last few readings

/** Two readings of a counter make a speed. The kubelet refreshes its own numbers about every 10 to 15 seconds. */
export function read(text: string, into: Map<string, Sample[]>) {
  const memory = new Map<string, number>();
  for (const m of text.matchAll(/^container_memory_working_set_bytes\{container="([^"]*)",namespace="([^"]*)",pod="([^"]*)"\} (\S+)/gm)) memory.set(`${m[2]}/${m[3]}/${m[1]}`, +m[4]);
  for (const m of text.matchAll(/^container_cpu_usage_seconds_total\{container="([^"]*)",namespace="([^"]*)",pod="([^"]*)"\} (\S+) (\d+)/gm)) {
    const k = `${m[2]}/${m[3]}/${m[1]}`, l = into.get(k) ?? [], at = +m[5] / 1000;
    if (l.length && l.at(-1)!.at >= at) continue;
    if (l.length && l.at(-1)!.cpu > +m[4]) l.length = 0; // restarted: start again
    l.push({ at, cpu: +m[4], memory: memory.get(k) ?? 0 }); if (l.length > 3) l.shift(); into.set(k, l);
  }
}
export function cores(l: Sample[]): number | null { const a = l.at(-2), b = l.at(-1); return a && b ? (b.cpu - a.cpu) / (b.at - a.at) : null; }

let fresh = 0;
async function look() {
  const nodes = JSON.parse(await kube("/api/v1/nodes")).items.map((n: any) => n.metadata.name);
  for (const n of nodes) read(await kube(`/api/v1/nodes/${n}/proxy/metrics/resource`), seen);
  for (const [k, l] of seen) if (Date.now() / 1000 - l.at(-1)!.at > 90) seen.delete(k); // pod is gone
  fresh = Date.now();
}
const kind = (group: string, resources: object[]) => ({ kind: "APIResourceList", apiVersion: "v1", groupVersion: group + "/v1beta1", resources });
async function answer(url: URL): Promise<object | null> {
  const p = url.pathname, inPods = /^\/apis\/metrics\.k8s\.io\/v1beta1\/namespaces\/([\w-]+)\/pods$/.exec(p);
  if (p === "/apis/metrics.k8s.io/v1beta1") return kind("metrics.k8s.io", [{ name: "pods", singularName: "", namespaced: true, kind: "PodMetrics", verbs: ["get", "list"] }]);
  if (p === "/apis/external.metrics.k8s.io/v1beta1") return kind("external.metrics.k8s.io", [{ name: "warnings_waiting", singularName: "", namespaced: true, kind: "ExternalMetricValueList", verbs: ["get"] }]);
  if (inPods) {
    if (Date.now() - fresh > 45_000) throw new Error("no recent readings"); // better no answer than an old one: the autoscaler then holds still
    const pods = JSON.parse(await kube(`/api/v1/namespaces/${inPods[1]}/pods?labelSelector=${encodeURIComponent(url.searchParams.get("labelSelector") ?? "")}`)).items;
    return { kind: "PodMetricsList", apiVersion: "metrics.k8s.io/v1beta1", metadata: {}, items: pods.flatMap((pod: any) => {
      const cs = pod.spec.containers.map((c: any) => ({ name: c.name, l: seen.get(`${inPods[1]}/${pod.metadata.name}/${c.name}`) ?? [] }));
      if (cs.some((c: any) => cores(c.l) === null)) return []; // too new to judge
      return [{ metadata: { name: pod.metadata.name, namespace: inPods[1], labels: pod.metadata.labels }, timestamp: new Date(cs[0].l.at(-1).at * 1000).toISOString(), window: Math.round(cs[0].l.at(-1).at - cs[0].l.at(-2).at) + "s",
        containers: cs.map((c: any) => ({ name: c.name, usage: { cpu: Math.round(cores(c.l)! * 1e9) + "n", memory: Math.round(c.l.at(-1).memory / 1024) + "Ki" } })) }];
    }) };
  }
  if (/^\/apis\/external\.metrics\.k8s\.io\/v1beta1\/namespaces\/[\w-]+\/warnings_waiting$/.test(p)) {
    const n = (await db.query("select count(*)::int as n from outbox where state = 'due' and good_until > now()")).rows[0].n;
    return { kind: "ExternalMetricValueList", apiVersion: "external.metrics.k8s.io/v1beta1", metadata: {}, items: [{ metricName: "warnings_waiting", metricLabels: {}, timestamp: new Date().toISOString(), value: String(n) }] };
  }
  return null;
}
if (inside) {
  const again = async () => { await look().catch(e => console.error(JSON.stringify({ event: "could not read", why: String(e).slice(0, 200) }))); setTimeout(again, 5000); }; void again();
  createServer({ cert: readFileSync(process.env.TLS + "/tls.crt"), key: readFileSync(process.env.TLS + "/tls.key") }, async (q, r) => {
    const send = (code: number, body: object) => { r.writeHead(code, { "content-type": "application/json" }); r.end(JSON.stringify(body)); };
    if (q.url === "/healthz") return send(Date.now() - fresh < 45_000 ? 200 : 503, {});
    try { const a = await answer(new URL(q.url!, "https://x")); a ? send(200, a) : send(404, { kind: "Status", apiVersion: "v1", status: "Failure", code: 404 }); }
    catch (e) { send(503, { kind: "Status", apiVersion: "v1", status: "Failure", message: String(e).slice(0, 200), code: 503 }); }
  }).listen(8443);
}

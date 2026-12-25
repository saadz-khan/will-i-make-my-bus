// Alerts and dashboards rot quietly when a metric is renamed. This fails instead.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { cores, read as readKubelet } from "../ops/scaler.ts";
const read = (p: string) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const code = ["api/server.ts", "notifier/planner.ts", "notifier/worker.ts"].map(read).join("\n");
const real = new Map([...code.matchAll(/describe\("(\w+)", "(\w+)"/g)].map(x => [x[1], x[2]]));
const used = (s: string) => [...s.matchAll(/\b([a-z]+(?:_[a-z]+)+|watches)\b(?=[{)\[ ]|$)/gm)].map(x => x[1].replace(/_bucket$/, "")).filter(n => !["histogram_quantile", "alert_name", "job_name"].includes(n));

test("every metric in the alerts and dashboard exists", () => {
  const exprs = [...read("deploy/monitoring/alerts.yml").matchAll(/expr: (.*)/g)].map(x => x[1]).concat(JSON.parse(read("deploy/monitoring/grafana/dashboards/willimakeit.json")).panels.flatMap((p: any) => p.targets.map((t: any) => t.expr)));
  const names = new Set(exprs.flatMap(used)); assert.ok(names.size >= 8, [...names].join());
  for (const n of names) assert.ok(real.has(n), "nothing reports " + n);
});
test("every alert has a runbook entry", () => {
  const book = read("docs/runbook.md").toLowerCase(); assert.ok(existsSync(new URL("../docs/runbook.md", import.meta.url)));
  for (const [, a] of read("deploy/monitoring/alerts.yml").matchAll(/alert: (\w+)/g)) assert.ok(book.includes("## " + a.toLowerCase()), a);
});
test("the autoscaler's numbers: two readings make a speed, a restart starts again", () => {
  const seen = new Map(), at = (cpu: number, ms: number) => readKubelet(`container_cpu_usage_seconds_total{container="api",namespace="w",pod="a-1"} ${cpu} ${ms}\ncontainer_memory_working_set_bytes{container="api",namespace="w",pod="a-1"} 1048576 ${ms}\n`, seen);
  at(10, 1_000_000); assert.equal(cores(seen.get("w/a-1/api")), null, "one reading says nothing");
  at(10, 1_000_000); assert.equal(seen.get("w/a-1/api").length, 1, "the same reading twice is one reading");
  at(15, 1_010_000); assert.equal(cores(seen.get("w/a-1/api")), 0.5);
  at(1, 1_020_000); assert.equal(cores(seen.get("w/a-1/api")), null, "the counter went back: a new process");
});
test("the autoscaler alone decides how many copies run", () => {
  const app = read("deploy/k8s/app.yaml").split("\n---\n"), scaled = app.filter(d => /kind: HorizontalPodAutoscaler/.test(d)).map(d => /kind: Deployment, name: (\w+)/.exec(d)![1]);
  assert.deepEqual(scaled.sort(), ["api", "warnings"]);
  for (const n of scaled) assert.ok(!/^  replicas:/m.test(app.find(d => /kind: Deployment\n/.test(d) && d.includes(`metadata: { name: ${n},`))!), n + " has a fixed number: every release would shrink it");
});

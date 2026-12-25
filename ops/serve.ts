// A tiny /metrics and /healthz for programs that otherwise have no address.
import { createServer } from "node:http";
import { text } from "./metrics.ts";
export function serve(port = Number(process.env.METRICS_PORT ?? 9100)) {
  createServer((q, r) => { if (q.url === "/metrics") { r.writeHead(200, { "content-type": "text/plain; version=0.0.4" }); r.end(text()); } else { r.writeHead(q.url === "/healthz" ? 200 : 404); r.end(); } })
    .on("error", () => {}).listen(port).unref();
}

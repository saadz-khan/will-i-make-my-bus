// Builds web/dist. Every file name carries a hash of its content, so old copies can be cached forever.
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
const at = p => new URL(p, import.meta.url).pathname, out = at("dist");
mkdirSync(out, { recursive: true }); for (const f of readdirSync(out)) rmSync(out + "/" + f, { recursive: true }); mkdirSync(out + "/a"); // keep the folder itself: a running container has it mounted
const common = { bundle: true, minify: true, target: ["es2022", "safari16.4"], legalComments: "none", define: { "process.env.NODE_ENV": '"production"' } };
const r = await build({ ...common, entryPoints: { app: at("src/app.tsx"), styles: at("src/styles.css") }, format: "esm", outdir: out + "/a", entryNames: "[name]-[hash]", metafile: true, jsx: "automatic", sourcemap: "linked" });
const names = readdirSync(out + "/a").filter(f => !f.endsWith(".map")), css = "/a/" + names.find(f => f.endsWith(".css")), js = "/a/" + names.find(f => f.endsWith(".js"));
writeFileSync(out + "/index.html", readFileSync(at("index.html"), "utf8").replace("%CSS%", css).replace("%JS%", js));
cpSync(at("public"), out, { recursive: true });
const shell = ["/", css, js, "/manifest.webmanifest", "/icon.svg", "/icon-192.png"], id = createHash("sha256").update(readFileSync(out + "/index.html")).update(css + js).digest("hex").slice(0, 10);
await build({ ...common, entryPoints: [at("src/sw.ts")], outfile: out + "/sw.js", format: "iife", define: { SHELL: JSON.stringify(shell), BUILD: JSON.stringify(id) } });
const { gzipSync } = await import("node:zlib"), kb = f => (gzipSync(readFileSync(out + f)).length / 1024).toFixed(1) + " KB";
console.log(`js ${kb(js)}  css ${kb(css)}  sw ${kb("/sw.js")} (gzipped)`);
if (gzipSync(readFileSync(out + js)).length > 80 * 1024) { console.error("The script is over its 80 KB budget."); process.exit(1); }

import { createRequire } from "node:module";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
const require = createRequire(import.meta.url);
const root = dirname(require.resolve("pdfjs-dist/package.json"));
const dirs = ["cmaps", "standard_fonts", "wasm", "iccs"];
const prefix = "pdfjs-assets/";
const files = new Map(dirs.flatMap(dir => readdirSync(join(root, dir), {withFileTypes:true})
  .filter(entry => entry.isFile() && !entry.name.startsWith("quickjs-eval"))
  .map(entry => [prefix + dir + "/" + entry.name, join(root, dir, entry.name)])));
files.set(prefix + "LICENSE", join(root, "LICENSE"));
files.set(prefix + "pdf.worker.min.js", join(root, "build", "pdf.worker.min.mjs"));
const mime = path => path.endsWith(".wasm") ? "application/wasm" : path.endsWith(".js") ? "text/javascript" : "application/octet-stream";
export default function pdfjsAssets() {
  return {
    name: "checkupino:pdfjs-assets",
    configureServer(server) {
      server.middlewares.use((req,res,next) => {
        const pathname = (req.url || "").split("?")[0].replace(/^\/panel\//, "/").replace(/^\//,"");
        const file = files.get(pathname);
        if (!file || !["GET","HEAD"].includes(req.method)) return next();
        res.setHeader("Content-Type", mime(pathname));
        res.setHeader("X-Content-Type-Options","nosniff");
        res.end(req.method === "HEAD" ? undefined : readFileSync(file));
      });
    },
    generateBundle() {
      for (const [fileName, path] of files) this.emitFile({ type:"asset", fileName, source:readFileSync(path) });
    },
  };
}
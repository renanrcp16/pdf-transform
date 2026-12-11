import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const output = "out";
const assetPath = "_next/static/inline";
const assets = join(output, assetPath);
const deployment = JSON.parse(await readFile("vercel.json", "utf8"));
const policy = deployment.headers[0].headers.find(({ key }) => key === "Content-Security-Policy").value;
const digest = (source) => createHash("sha256").update(source);
await mkdir(assets, { recursive: true });

for (const file of await readdir(output, { recursive: true, withFileTypes: true })) {
  if (!file.isFile() || !file.name.endsWith(".html")) continue;
  const path = join(file.parentPath, file.name);
  const html = await readFile(path, "utf8");
  // Next's static 404 uses one style block and four style attributes.
  for (const [pattern, directive] of [
    [/<style>([\s\S]*?)<\/style>/gi, "style-src-elem"],
    [/\sstyle="([^"]*)"/gi, "style-src-attr"],
  ]) {
    const allowed = policy.split("; ").find((entry) => entry.startsWith(directive + " "));
    for (const [, text] of html.matchAll(pattern)) {
      const hash = digest(text.replaceAll("&quot;", '"')).digest("base64");
      if (!allowed?.includes(`'sha256-${hash}'`)) {
        throw new Error(`Unapproved inline CSS in ${path} (${directive} 'sha256-${hash}')`);
      }
    }
  }

  const scripts = new Map();
  // Next emits classic bootstrap scripts. Preserve their order and execution timing.
  const rewritten = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi, (tag, attributes, source) => {
    if (/\bsrc\s*=/i.test(attributes)) return tag;
    if (attributes.trim()) throw new Error(`Unexpected inline script attributes in ${path}`);
    const hash = digest(source);
    const name = hash.copy().digest("hex") + ".js";
    scripts.set(name, source);
    return `<script src="/${assetPath}/${name}" integrity="sha256-${hash.digest("base64")}"></script>`;
  });
  for (const [name, source] of scripts) await writeFile(join(assets, name), source);
  await writeFile(path, rewritten);
}

import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

/** Top-level paths that must load the SPA even when the host rewrite is ignored. */
export const spaFallbackPaths = ["masuk", "kegiatan"];

export function writeSpaFallbacks(distDir: string, paths: readonly string[] = spaFallbackPaths): void {
  const indexPath = join(distDir, "index.html");
  if (!existsSync(indexPath)) {
    throw new Error(`missing ${indexPath}`);
  }
  copyFileSync(indexPath, join(distDir, "404.html"));
  for (const route of paths) {
    const nested = join(distDir, route, "index.html");
    mkdirSync(dirname(nested), { recursive: true });
    copyFileSync(indexPath, nested);
    copyFileSync(indexPath, join(distDir, `${route}.html`));
  }
}

const isDirectRun = process.argv[1]?.endsWith("spa-fallback.ts") === true;
if (isDirectRun) {
  writeSpaFallbacks(join(process.cwd(), "dist"));
}

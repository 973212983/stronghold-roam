// The plugin as an installed one is: its sources without `node_modules` (whose Pi Roam holds the built-in plugins, which
// a test server refuses inside a plugin) and without its tests, in a temporary folder removed by `remove`.
import { appendFile, cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const LEFT_OUT = new Set(["node_modules", "test", "tsconfig.json", "biome.json", "package.json"]);

/** `from`: a plugin's folder, this one's when left out. */
export async function pluginCopy(from = ROOT): Promise<{ readonly root: string; remove(): Promise<void> }> {
	const parent = await mkdtemp(join(tmpdir(), "roam-plugin-"));
	const root = join(parent, basename(from));
	await cp(from, root, { recursive: true, filter: (each) => !LEFT_OUT.has(basename(each)) });
	return { root, remove: () => rm(parent, { recursive: true, force: true }) };
}

/** Changes the copy's code on every side of it, as an update would; the server takes it with its next `apply`. */
export async function updated(root: string): Promise<void> {
	// Something that is left in the built code: a comment would change nothing.
	for (const file of ["server.ts", "desk.ts", "reader-server.ts", "web.tsx", "page/squad.tsx", "reader/page.ts"])
		await appendFile(join(root, file), `\nObject.assign(globalThis, { strongholdUpdated: ${Date.now()} });\n`);
}

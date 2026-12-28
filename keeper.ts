// Keeps the season's files (`StrongholdKeeper`): asks the game's server for its version now and then, and has `work.ts`
// make the files anew when it changed. What is there stays in use until the new ones are whole, so a table nobody can
// read yet, or a server that doesn't answer, takes nothing away.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { pluginFile } from "@earendil-works/chord/plugins";
import {
	type Context,
	epochNow,
	type FacetHost,
	method,
	type PiRoamPrincipal,
	sleep,
	until,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { DataStatus } from "./contract.ts";
import { currentRelease, getUntil, type Release } from "./core/official.ts";
import { strongholdPlugin } from "./plugin.ts";
import type { Told, Work } from "./work.ts";

const MINUTE = 60_000;
/** Between two looks; sooner after one that failed. */
const LOOK = 30 * MINUTE;
const AGAIN = 10 * MINUTE;
/** Between two tries for pictures the mirror hasn't got yet. */
const PICTURES = 180 * MINUTE;
/** Raised when `work.ts` makes files otherwise than before. */
const FORMAT = 7;
/** The game's pictures, unpacked and public; `STRONGHOLD_MIRROR` names another place that has them. */
const MIRROR = process.env.STRONGHOLD_MIRROR ?? "https://raw.githubusercontent.com/ArknightsAssets/ArknightsAssets2/cn";

export const StrongholdKeeper = strongholdPlugin.local("keeper", {
	version: 1,
	params: {},
	members: { status: DataStatus, check: method() },
});

/** What is in the folder, whole. */
interface Ready {
	readonly key: string;
	readonly version: string;
	readonly season: string;
	readonly missing: number;
}

/** Where the files are, below Pi's cache folder: they can always be made again. `STRONGHOLD_FILES` names another place. */
export const filesIn = (cacheDir: string) => process.env.STRONGHOLD_FILES ?? join(cacheDir, "stronghold");

export const keyOf = (version: string) => `${version.replace(/[^\w-]/g, "_")}-${FORMAT}`;

/** Runs `work.ts`; `heard` gets what it tells. */
async function made(work: Work, heard: (told: Told) => void, context: Context): Promise<void> {
	const { abortSignal: signal } = context;
	const child = spawn(process.execPath, ["--max-old-space-size=2500", pluginFile("work.ts"), JSON.stringify(work)], {
		stdio: ["ignore", "pipe", "pipe"],
		...(signal === undefined ? {} : { signal }),
	});
	let said = "";
	child.stderr.setEncoding("utf8").on("data", (text: string) => {
		said = (said + text).slice(-500);
	});
	const ended = Promise.withResolvers<number | null>();
	child.once("error", ended.reject);
	child.once("close", ended.resolve);
	// Its lines are read to the end, whatever ends it.
	const lines = (async () => {
		for await (const line of createInterface({ input: child.stdout })) heard(JSON.parse(line) as Told);
	})();
	const [code] = await Promise.all([ended.promise, lines]);
	if (code !== 0) throw new Error(said || `the data couldn't be made (${code})`);
}

export function serveKeeper(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(StrongholdKeeper, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		const status = self.writable<DataStatus>({
			key: null,
			looks: false,
			version: null,
			season: null,
			checkedAt: null,
			progress: null,
			problem: null,
		});
		/** How often people asked for a look, and up to which of these it was answered. */
		const asked = self.writable(0);
		const answered = self.writable(0);
		let ready: Ready | undefined;
		let picturesAt = 0;
		const say = (part: Partial<DataStatus>) => status.set({ ...status.value, ...part });

		const start = async (dir: string) => {
			const file = join(dir, "ready.json");
			if (!existsSync(file)) return;
			const there = JSON.parse(await readFile(file, "utf8")) as Ready;
			if (!existsSync(join(dir, there.key, "looks.json"))) return;
			ready = there;
			say({ key: there.key, looks: true, version: there.version, season: there.season });
		};

		const make = async (dir: string, release: Release, context: Context) => {
			const key = keyOf(release.version);
			let season = ready?.season ?? "";
			let missing = 0;
			await mkdir(dir, { recursive: true });
			await made(
				{ dir, key, release, mirror: MIRROR },
				(told) => {
					if (told.step === "season") {
						season = told.name;
						// The page has all but the reading of screens already; an older season's reading goes on until then.
						if (ready === undefined) say({ key, version: release.version, season });
					} else if (told.step === "looks") say({ progress: told.all === 0 ? 0 : told.done / told.all });
					else missing = told.missing;
				},
				context,
			);
			ready = { key, version: release.version, season, missing };
			await writeFile(join(dir, "ready.json.new"), JSON.stringify(ready));
			await rename(join(dir, "ready.json.new"), join(dir, "ready.json"));
			picturesAt = Date.now();
			say({ key, looks: true, version: release.version, season });
		};

		const look = async (dir: string, isAsked: boolean, context: Context) => {
			const release = await currentRelease(getUntil(context.abortSignal));
			const isNew = ready?.key !== keyOf(release.version);
			const wantsPictures = (ready?.missing ?? 0) > 0 && (isAsked || Date.now() - picturesAt > PICTURES);
			if (!isNew && !wantsPictures) return;
			say({ progress: 0 });
			await make(dir, release, context);
		};

		self.onLive(async (ctx) => {
			const dir = filesIn(runtime.value.cacheDir);
			await start(dir);
			for (;;) {
				const ask = asked.value;
				let wait = LOOK;
				try {
					await look(dir, ask !== answered.value, ctx);
					say({ checkedAt: epochNow(), progress: null, problem: null });
				} catch (error) {
					ctx.abortSignal?.throwIfAborted();
					say({ progress: null, problem: error instanceof Error ? error.message : String(error) });
					wait = AGAIN;
				}
				answered.set(ask);
				const { context, cancel } = withCancel(ctx);
				await Promise.race([sleep(wait, context), until(asked, (now) => now !== ask, context)]).finally(cancel);
			}
		});

		return {
			status: self.derive([status], ([now]) => now),
			check: async (ctx) => {
				const mine = asked.value + 1;
				asked.set(mine);
				await until(answered, (now) => now >= mine, ctx);
				return null;
			},
		};
	});
}

// What the operators on a player's board do to the leader (`SquadDamage`): asked by their page, worked out by
// `dps/worker.ts` in a process of its own, one after another. The same question is answered from memory.
import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { pluginFile } from "@earendil-works/chord/plugins";
import {
	type Context,
	type FacetHost,
	forbidden,
	invalid,
	method,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { admitSquad } from "./admit.ts";
import { DamageAsk, DamageDone, SquadDamage } from "./contract.ts";
import type { DamageWork } from "./dps/worker.ts";
import { filesIn, StrongholdKeeper } from "./keeper.ts";
import { strongholdPlugin } from "./plugin.ts";

const run = promisify(execFile);
/** All of a board takes a second or two. */
const LONGEST_MS = 60_000;
const KEPT = 40;

const Damage = strongholdPlugin.local("damage-work", {
	version: 1,
	params: {},
	members: { reckon: method(DamageAsk, DamageDone) },
});

async function reckoned(work: DamageWork, { abortSignal }: Context): Promise<DamageDone> {
	const { stdout } = await run(
		process.execPath,
		[
			"--disable-warning=ExperimentalWarning",
			"--max-old-space-size=600",
			pluginFile("dps/worker.ts"),
			JSON.stringify(work),
		],
		{ timeout: LONGEST_MS, maxBuffer: 8 << 20, ...(abortSignal === undefined ? {} : { signal: abortSignal }) },
	);
	return JSON.parse(stdout) as DamageDone;
}

export function serveDamage(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Damage, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		const keeper = self.get(StrongholdKeeper, {});
		const kept = new Map<string, DamageDone>();
		let last: Promise<unknown> = Promise.resolve();
		return {
			reckon: async (ask, ctx) => {
				const { key } = keeper.status.value;
				if (key === null) throw invalid("args", "stronghold: the season's data isn't there yet");
				const work: DamageWork = { season: join(filesIn(runtime.value.cacheDir), key, "season.json"), ask };
				const name = JSON.stringify(work);
				const before = last;
				const mine = (async () => {
					await before.catch(() => undefined);
					ctx.abortSignal?.throwIfAborted();
					const done = kept.get(name) ?? (await reckoned(work, ctx));
					kept.delete(name);
					kept.set(name, done);
					if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
					return done;
				})();
				last = mine;
				return mine;
			},
		};
	});
	host.serve(
		SquadDamage,
		(_place, principal, { plays }, self) => {
			const damage = self.get(Damage, {});
			return {
				reckon: (ask, ctx) => {
					if (principal.kind !== "person" || !plays) throw forbidden("stronghold: only who plays at the squad");
					return damage.reckon(ask, ctx);
				},
			};
		},
		{ admit: admitSquad },
	);
}

// The records as they are stored: those the first version wrote, matches from before there were any, and a match that is
// read about when its season is over.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type EpochMs,
	type FacetHost,
	type Host,
	method,
	obj,
	openStore,
	type PersonId,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
	str,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import type { DataStatus, Now, SquadId } from "../contract.ts";
import { keyOf, StrongholdKeeper } from "../keeper.ts";
import { strongholdPlugin } from "../plugin.ts";
import { GamesV1, RoundsV1, serveKept, TheRecords } from "../records.ts";
import { SEASON } from "./world.ts";

const squad = "squad" as SquadId;
const ann = "ann" as PersonId;
const AT = 1_800_000_000_000 as EpochMs;
const NUMBERS = { life: 20, funds: 3, level: 2, bonds: [] };
const NOW: Now = { round: 9, life: 7, funds: 2, level: 4, upgrade: 6, cards: [], bonds: [] };
const later = { ...SEASON, version: "27-01-01-00-00-00-test", operators: SEASON.operators.slice(3) };

let dir = "";
before(async () => {
	dir = await mkdtemp(join(tmpdir(), "stronghold-kept-"));
	process.env.STRONGHOLD_FILES = dir;
	for (const season of [SEASON, later]) {
		await mkdir(join(dir, keyOf(season.version)));
		await writeFile(join(dir, keyOf(season.version), "season.json"), JSON.stringify(season));
	}
});
after(async () => {
	delete process.env.STRONGHOLD_FILES;
	await rm(dir, { recursive: true, force: true });
});

/** A host on the store at `path` with `facet` loaded, for `work`; closed after it. */
async function on<T>(
	path: string,
	facet: (host: FacetHost<PiRoamPrincipal>) => void,
	work: (host: Host<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: "local.stronghold", facet: defineFacet(facet) }], context);
		return await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}
/** The records, with a keeper that has the season's files of `version`. */
const records = (version: string) => (host: FacetHost<PiRoamPrincipal>) => {
	host.serve(StrongholdKeeper, (_params, self) => {
		const status = self.writable<DataStatus>({
			key: keyOf(version),
			looks: true,
			version,
			season: "",
			checkedAt: null,
			progress: null,
			problem: null,
		});
		return { status: self.derive([status], ([now]) => now), check: async () => null };
	});
	serveKept(host, () => () => dir);
};
const facts = { match: "one", at: AT, alone: false, mode: "mode_hard", leader: "boss_0", off: ["core1"], foes: [] };

it("reads the rounds the first version wrote", async () => {
	const Old = strongholdPlugin.local("records-kept", {
		version: 1,
		params: {},
		members: { put: method(obj({ squad: str<SquadId>() })) },
	});
	const path = join(dir, "old.db");
	await on(
		path,
		(host) =>
			host.serve(Old, (_params, self) => {
				const games = self.table(GamesV1);
				const rounds = self.table(RoundsV1);
				return {
					put: (_args, ctx) =>
						self.tx(async (tx) => {
							const people = [{ person: ann, name: "Ann" }];
							const old = { mode: "mode_hard", leader: null, people };
							tx.put(games, { squad, match: "one", at: AT, changes: 4, rounds: 3, alone: false, facts: old });
							const kept = {
								round: 3,
								at: AT,
								first: NUMBERS,
								last: NUMBERS,
								steps: [],
								board: null,
								battle: null,
							};
							tx.put(rounds, { squad, match: "one", person: ann, round: 3, kept });
							return null;
						}, ctx),
				};
			}),
		async (host) => (await host.get(Old, {}, context)).put({ squad }, context),
	);
	await on(path, records(SEASON.version), async (host) => {
		const kept = await host.get(TheRecords, {}, context);
		const { players } = await kept.rounds({ squad, match: "one" }, context);
		assert.deepEqual(players[0]!.rounds[0]!.hand, []);
		assert.deepEqual(players[0]!.rounds[0]!.first, NUMBERS);
		// The next look goes on with it.
		const seen = { from: null, before: null, now: { ...NOW, round: 4 }, had: [], has: [], how: null };
		await kept.seat({ squad, person: ann, name: "Ann", of: facts, ...seen }, context);
		const [game] = (await kept.games.ofSquad.page({ squad }, 9, context)).items;
		assert.deepEqual([game!.mode!.name, game!.rounds, game!.version, game!.off], ["绝境模拟", 4, 5, ["core1"]]);
	});
});

it("takes in what is still there of a match from before the records, once", async () => {
	const path = join(dir, "adopt.db");
	await on(path, records(SEASON.version), async (host) => {
		const kept = await host.get(TheRecords, {}, context);
		const seat = { person: ann, name: "Ann", at: (AT + 60_000) as EpochMs, hand: [{ operator: "x", count: 2 }] };
		// The hidden round was read as 99 then.
		const seats = [{ ...seat, now: { ...NOW, round: 99 } }];
		await kept.adopt({ squad, matches: [{ of: facts, seats }] }, context);
		await kept.adopt({ squad, matches: [{ of: facts, seats: [{ ...seat, now: NOW }] }] }, context);
		const { players } = await kept.rounds({ squad, match: "one" }, context);
		assert.deepEqual(
			players[0]!.rounds.map(({ round, hand, steps }) => [round, hand, steps]),
			[[15, seat.hand, []]],
		);
		const [game] = (await kept.games.ofSquad.page({ squad }, 9, context)).items;
		assert.deepEqual([game!.people[0]!.round, game!.people[0]!.life, game!.people[0]!.until], [15, 7, AT + 60_000]);
	});
});

it("knows the names of a season that is over", async () => {
	const path = join(dir, "names.db");
	const seat = { person: ann, name: "Ann", at: AT, now: NOW, hand: [] };
	await on(path, records(SEASON.version), async (host) => {
		const kept = await host.get(TheRecords, {}, context);
		await kept.adopt({ squad, matches: [{ of: facts, seats: [seat] }] }, context);
		assert.deepEqual((await kept.rounds({ squad, match: "one" }, context)).names, []);
	});
	await on(path, records(later.version), async (host) => {
		const { names } = await (await host.get(TheRecords, {}, context)).rounds({ squad, match: "one" }, context);
		const gone = SEASON.operators[0]!;
		assert.equal(names.find(({ id }) => id === gone.id)?.name, gone.name);
	});
});

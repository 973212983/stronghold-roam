// What is remembered of the squad's matches, round by round (`TheRecords`), and what its page has of it
// (`SquadRecords`). It is kept beside the matches: those hold only how things stand, and are gone after half a day. The
// steps are worked out by the rules (`rules/record.ts`); nothing here may get in the way of the match itself.
import {
	and,
	arr,
	bool,
	type Context,
	EpochMs,
	epochNow,
	eq,
	evolveTable,
	type FacetHost,
	forbidden,
	int,
	json,
	method,
	nullable,
	obj,
	oneOf,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	type Reference,
	type Static,
	type StoreSelf,
	str,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { admitSquad } from "./admit.ts";
import {
	Battle,
	Copies,
	Game,
	GamePlayer,
	type Match,
	Named,
	Now,
	Placed,
	Remembered,
	Round,
	RoundV1,
	type Seat,
	type SquadId,
	SquadRecords,
} from "./contract.ts";
import { seasonFile } from "./files.ts";
import { filesIn, StrongholdKeeper } from "./keeper.ts";
import { TheMatches } from "./matches.ts";
import { strongholdPlugin } from "./plugin.ts";
import { HIDDEN_ROUND } from "./read/shop.ts";
import type { Player } from "./rules/match.ts";
import { seatOf } from "./rules/match.ts";
import { battleSeen, boardSeen, handChanged, lastSeen, lookedOn } from "./rules/record.ts";
import type { Season } from "./season.ts";

const Squad = str<SquadId>();
/** The matches a squad's records go back. */
const GAMES_MAX = 200;
/** More rounds than a match has. */
const ROUNDS_MAX = 40;
/** How long a card that is gone from the shop may have been bought: hand and shop are told one after the other. */
const BOUGHT_MS = 10_000;

export const GamesV1 = strongholdPlugin.table("games", {
	version: 1,
	columns: {
		squad: Squad,
		match: str(),
		at: EpochMs,
		/** Counts up with everything that is added to its rounds. */
		changes: int(),
		rounds: int(),
		alone: bool(),
		facts: json(
			obj({
				mode: nullable(str()),
				leader: nullable(str()),
				people: arr(obj({ person: PersonId, name: str() })),
			}),
			{ version: 1 },
		),
	},
	key: ["squad", "match"],
	indexes: { by_time: ["squad", "at", "match"] },
});
const Facts = obj({
	mode: nullable(Named),
	leader: nullable(Named),
	off: arr(str()),
	foes: arr(str()),
	/** The game's resources of then: whose names are known by it (`Names`). */
	data: nullable(str()),
	people: arr(GamePlayer),
});
type Facts = Static<typeof Facts>;
interface FactsV1 {
	readonly mode: string | null;
	readonly leader: string | null;
	readonly people: readonly { readonly person: PersonId; readonly name: string }[];
}
const asNamed = (id: string | null) => (id === null ? null : { id, name: id });
/** Version 2: enough to tell a match by long after it. */
const Games = evolveTable(GamesV1, (t) =>
	t.json(
		"facts",
		json(Facts, {
			version: 2,
			migrate: (old) => {
				const { mode, leader, people } = old as unknown as FactsV1;
				const more = { round: 0, life: null, until: 0 as EpochMs };
				return {
					mode: asNamed(mode),
					leader: asNamed(leader),
					off: [],
					foes: [],
					data: null,
					people: people.map((one) => ({ ...one, ...more })),
				};
			},
		}),
	),
);
export const RoundsV1 = strongholdPlugin.table("rounds", {
	version: 1,
	columns: { squad: Squad, match: str(), person: PersonId, round: int(), kept: json(RoundV1, { version: 1 }) },
	key: ["squad", "match", "person", "round"],
});
/** Version 2: with what the player held. */
const Rounds = evolveTable(RoundsV1, (t) =>
	t.json(
		"kept",
		json(Round, { version: 2, migrate: (old) => ({ ...(old as unknown as Omit<Round, "hand">), hand: [] }) }),
	),
);
/** A season's names by the game's resources: matches are read about when the page has only a later season's. */
const Names = strongholdPlugin.table("names", {
	version: 1,
	columns: { data: str(), names: json(arr(Named), { version: 1 }) },
	key: ["data"],
});

const Of = obj({
	match: str(),
	at: EpochMs,
	alone: bool(),
	mode: nullable(str()),
	leader: nullable(str()),
	off: arr(str()),
	foes: arr(str()),
});
/** Whose record of which match something goes to. */
const Whose = { squad: Squad, person: PersonId, name: str(), of: Of } as const;

export const TheRecords = strongholdPlugin.local("records-kept", {
	version: 2,
	params: {},
	members: {
		games: queries(Game, { ofSquad: obj({ squad: Squad }) }),
		rounds: method(obj({ squad: Squad, match: str() }), Remembered),
		/** Matches played before there were records, or while none could be written: how each was seen last. */
		adopt: method(
			obj({
				squad: Squad,
				matches: arr(
					obj({
						of: Of,
						seats: arr(obj({ person: PersonId, name: str(), at: EpochMs, now: Now, hand: arr(Copies) })),
					}),
				),
			}),
		),
		/** The player's seat, before and now; `from`: the match they had it in before, where that is another one. */
		seat: method(
			obj({
				...Whose,
				from: nullable(str()),
				before: nullable(Now),
				now: nullable(Now),
				had: arr(Copies),
				has: arr(Copies),
				how: nullable(oneOf("bought", "given")),
			}),
		),
		board: method(obj({ ...Whose, placed: Placed })),
		battle: method(obj({ ...Whose, battle: Battle })),
		clear: method(obj({ squad: Squad })),
	},
});
type Records = Static<typeof Of>;

/** What the records say of a match itself. */
export const factsOf = ({ id, at, brief: { alone, mode, leader, off, foes } }: Match): Records => ({
	match: id,
	at,
	alone,
	mode,
	leader,
	off: [...off],
	foes: [...foes],
});

/** Everything of a season that a record may speak of. */
const namesOf = ({ operators, bonds, leaders, foes, modes }: Season): Named[] =>
	[operators, bonds, leaders, foes, modes].flatMap((all) => all.map(({ id, name }) => ({ id, name })));

/** Pi's cache folder, as an object of the server's asks for it. */
type CacheDir = (self: StoreSelf<PiRoamPrincipal>) => () => string;
const cacheDirOf: CacheDir = (self) => {
	const runtime = self.registry(ServerRuntime);
	return () => runtime.value.cacheDir;
};

export function serveKept(host: FacetHost<PiRoamPrincipal>, cacheDir = cacheDirOf): void {
	host.serve(TheRecords, (_params, self) => {
		const games = self.table(Games);
		const rounds = self.table(Rounds);
		const names = self.table(Names);
		const keeper = self.get(StrongholdKeeper, {});
		const cache = cacheDir(self);
		/** The names of the season just now, read once for each. */
		let current: { readonly data: string; readonly names: ReadonlyMap<string, string> } | undefined;
		const readNames = async () => {
			const { key, version } = keeper.status.value;
			if (key === null || version === null || current?.data === version) return;
			const file = await seasonFile(filesIn(cache()), `${key}/season.json`);
			if (file === undefined) return;
			const found = namesOf(JSON.parse(file.body.toString()) as Season);
			current = { data: version, names: new Map(found.map(({ id, name }) => [id, name])) };
		};
		/** The match's row with `person` as they stand after `last`. */
		const putGame = async (
			tx: Tx,
			{ squad, person, name, of }: { squad: SquadId; person: PersonId; name: string; of: Records },
			last: Round,
			until: EpochMs,
		) => {
			const game = await tx.get(games, { squad, match: of.match });
			const named = (id: string | null, known: Named | null | undefined) =>
				id === null ? null : { id, name: current?.names.get(id) ?? (known?.id === id ? known.name : id) };
			const own = { person, name, round: last.round, life: last.last.life, until };
			const people = game?.facts.people.map((one) => ({ ...one })) ?? [];
			const facts: Facts = {
				mode: named(of.mode, game?.facts.mode),
				leader: named(of.leader, game?.facts.leader),
				off: [...of.off],
				foes: [...of.foes],
				data: current?.data ?? game?.facts.data ?? null,
				people: people.some((one) => one.person === person)
					? people.map((one) => (one.person === person ? own : one))
					: [...people, own],
			};
			tx.put(games, {
				squad,
				match: of.match,
				at: of.at,
				changes: (game?.changes ?? 0) + 1,
				rounds: Math.max(...facts.people.map(({ round }) => round)),
				alone: of.alone,
				facts,
			});
			if (current !== undefined && facts.data !== game?.facts.data)
				tx.put(names, { data: current.data, names: [...current.names].map(([id, name]) => ({ id, name })) });
			if (game === undefined) await forgetOld(tx, squad);
		};
		type Tx = Parameters<Parameters<typeof self.tx>[0]>[0];
		type Key = { readonly squad: SquadId; readonly match: string; readonly person: PersonId };

		const roundsOf = async (tx: Tx, { squad, match, person }: Key): Promise<Round[]> => {
			const own = query(Rounds)
				.where((row) => and(eq(row.squad, squad), eq(row.match, match), eq(row.person, person)))
				.orderBy((row) => row.round);
			return (await tx.page(rounds, own, ROUNDS_MAX)).items.map(({ kept }) => kept);
		};
		/** Changes a player's rounds in a match, and the match's own row with them. */
		const change = (
			{ squad, person, name, of }: { squad: SquadId; person: PersonId; name: string; of: Records },
			step: (now: readonly Round[]) => readonly Round[],
			ctx: Parameters<typeof self.tx>[1],
			from: string | null = null,
		) =>
			readNames().then(() =>
				self.tx(async (tx) => {
					const key = { squad, match: of.match, person };
					let before = await roundsOf(tx, key);
					const old = from === null ? [] : await roundsOf(tx, { ...key, match: from });
					if (from !== null) await leave(tx, { ...key, match: from }, old);
					const isMoved = old.length > 0;
					// What they did there before goes with them; a round of both is the one they were in longer.
					if (isMoved) {
						const there = new Map(before.map((one) => [one.round, one]));
						for (const one of old)
							if ((there.get(one.round)?.steps.length ?? -1) < one.steps.length) there.set(one.round, one);
						before = [...there.values()].toSorted((a, b) => a.round - b.round);
					}
					const after = step(before);
					if (after === before && !isMoved) return null;
					for (const one of before)
						if (!after.some(({ round }) => round === one.round)) tx.delete(rounds, { ...key, round: one.round });
					for (const one of after)
						if (isMoved || !before.includes(one)) tx.put(rounds, { ...key, round: one.round, kept: one });
					if (after.length === 0) return null;
					await putGame(tx, { squad, person, name, of }, after.at(-1)!, epochNow());
					return null;
				}, ctx),
			);
		/** The player's rounds are no longer of this match. */
		const leave = async (tx: Tx, { squad, match, person }: Key, own: readonly Round[]) => {
			for (const { round } of own) tx.delete(rounds, { squad, match, person, round });
			const game = await tx.get(games, { squad, match });
			if (game === undefined) return;
			const people = game.facts.people.filter((one) => one.person !== person).map((one) => ({ ...one }));
			if (people.length === 0) tx.delete(games, { squad, match });
			else tx.put(games, { ...game, changes: game.changes + 1, facts: { ...game.facts, people } });
		};
		const forgetOld = async (tx: Tx, squad: SquadId) => {
			const all = query(Games)
				.where((row) => eq(row.squad, squad))
				.orderBy((row) => row.at, "desc");
			// The new one isn't among them yet.
			for (const { match } of (await tx.page(games, all, GAMES_MAX + 20)).items.slice(GAMES_MAX - 1)) {
				tx.delete(games, { squad, match });
				tx.deleteWhere(rounds, (row) => and(eq(row.squad, squad), eq(row.match, match)));
			}
		};
		/** The cards just gone from a player's shop. */
		const gone = new Map<string, { readonly cards: readonly string[]; readonly at: number }>();

		return {
			games: self.queries(
				games,
				{
					map: ({ match, at, changes, rounds: count, alone, facts }) => ({
						match,
						at,
						version: changes,
						rounds: count,
						alone,
						mode: facts.mode,
						leader: facts.leader,
						off: [...facts.off],
						foes: [...facts.foes],
						people: facts.people.map((one) => ({ ...one })),
					}),
					reads: ["match", "at", "changes", "rounds", "alone", "facts"],
				},
				{
					ofSquad: ({ squad }: { squad: SquadId }) =>
						query(Games)
							.where((row) => eq(row.squad, squad))
							.orderBy((row) => row.at, "desc"),
				},
			),
			rounds: ({ squad, match }, ctx) =>
				self.tx(async (tx) => {
					const game = await tx.get(games, { squad, match });
					const players: { person: PersonId; rounds: Round[] }[] = [];
					for (const { person } of game?.facts.people ?? [])
						players.push({ person, rounds: await roundsOf(tx, { squad, match, person }) });
					const data = game?.facts.data ?? null;
					const isOld = data !== null && data !== keeper.status.value.version;
					const old = isOld ? await tx.get(names, { data }) : undefined;
					return { players, names: old?.names.map((one) => ({ ...one })) ?? [] };
				}, ctx),
			adopt: async ({ squad, matches }, ctx) => {
				await readNames();
				return self.tx(async (tx) => {
					for (const { of, seats } of matches) {
						if ((await tx.get(games, { squad, match: of.match })) !== undefined) continue;
						for (const { person, name, at, now, hand } of seats) {
							if (now.round === null) continue;
							// Two question marks in place of the hidden round were once read as a number.
							const last = lastSeen(Math.min(now.round, HIDDEN_ROUND), now, hand, at);
							tx.put(rounds, { squad, match: of.match, person, round: last.round, kept: last });
							await putGame(tx, { squad, person, name, of }, last, at);
						}
					}
					return null;
				}, ctx);
			},
			seat: async ({ from, before, now, had, has, how, ...whose }, ctx) => {
				const at = epochNow();
				const key = `${whose.squad} ${whose.person}`;
				if (before !== null && now !== null) {
					const cards = before.cards.filter((card, k) => card !== null && (now.cards[k] ?? null) === null);
					if (cards.length > 0) gone.set(key, { cards: cards as string[], at });
				}
				const last = gone.get(key);
				const isBought = (operator: string) =>
					how === null
						? (last !== undefined && at - last.at < BOUGHT_MS && last.cards.includes(operator)) ||
							(now?.cards.includes(operator) ?? false)
						: how === "bought";
				await change(
					whose,
					(rounds) => {
						const isNew = now !== null && JSON.stringify(now) !== JSON.stringify(before);
						const looked =
							isNew || (rounds.length === 0 && now !== null) ? lookedOn(rounds, before, now, at) : rounds;
						return handChanged(looked, had, has, isBought, at);
					},
					ctx,
					from,
				);
				return null;
			},
			board: async ({ placed, ...whose }, ctx) => {
				await change(whose, (rounds) => boardSeen(rounds, placed), ctx);
				return null;
			},
			battle: async ({ battle, ...whose }, ctx) => {
				await change(whose, (rounds) => battleSeen(rounds, battle, epochNow()), ctx);
				return null;
			},
			clear: ({ squad }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(rounds, (row) => eq(row.squad, squad));
					tx.deleteWhere(games, (row) => eq(row.squad, squad));
					return null;
				}, ctx),
		};
	});
}

export function serveRecords(host: FacetHost<PiRoamPrincipal>): void {
	serveKept(host);
	host.serve(
		SquadRecords,
		({ squad }, principal, { plays }, self) => {
			const records = self.get(TheRecords, {});
			const matches = TheMatches.at(self, squad);
			self.onLive(async (ctx) => {
				const seen = matches.value.value.flatMap((match) => {
					const seats = match.seats.flatMap(({ person, name, at, now, hand }) =>
						now === null ? [] : [{ person, name, at, now, hand }],
					);
					return seats.length === 0 ? [] : [{ of: factsOf(match), seats }];
				});
				if (seen.length > 0) await kept(records.adopt({ squad, matches: seen }, ctx));
			});
			const games = self.liveQuery(records.games.ofSquad, { squad }, { first: GAMES_MAX });
			return {
				games: self.derive([games], ([{ rows }]) => [...rows]),
				rounds: ({ match }, ctx) => records.rounds({ squad, match }, ctx),
				fight: async ({ match: id, battle }, ctx) => {
					if (principal.kind !== "person" || !plays) throw forbidden("stronghold: only who plays at the squad");
					const { person, name } = principal;
					const match = matches.value.value.find((one) => one.id === id);
					// Only who sits in the match has rounds in it.
					if (match === undefined || seatOf(match, person) === undefined) return null;
					await records.battle({ squad, person, name, of: factsOf(match), battle }, ctx);
					return null;
				},
			};
		},
		{ admit: admitSquad },
	);
}

const HOUR = 3_600_000;
/**
 * What a change of the matches did to a player's seat, for the records; nothing where they have none. Who stepped into
 * a room, or whose match turned out to be one that was known, takes their rounds along.
 */
export function seatChange(before: readonly Match[], after: readonly Match[], player: Player, now: number) {
	const sat = before.filter((match) => seatOf(match, player.person) !== undefined && now - match.at < HOUR);
	const match = after.find((one) => {
		const seat = seatOf(one, player.person);
		if (seat === undefined) return false;
		const was = before.find(({ id }) => id === one.id);
		return was === undefined || JSON.stringify(seatOf(was, player.person)) !== JSON.stringify(seat);
	});
	if (match === undefined) return undefined;
	const old = before.find(({ id }) => id === match.id);
	const left = sat.find(({ id }) => {
		const still = after.find((one) => one.id === id);
		return id !== match.id && (still === undefined || seatOf(still, player.person) === undefined);
	});
	const seat = seatOf(match, player.person)!;
	const was = (old && seatOf(old, player.person)) ?? (left && seatOf(left, player.person));
	return { match, from: left?.id ?? null, seat, was: was as Seat | undefined };
}

/** Puts what a change of the matches did to a player's seat on record. It never fails the change itself. */
export async function keepSeat(
	records: Reference<typeof TheRecords>,
	squad: SquadId,
	{ before, after }: { readonly before: readonly Match[]; readonly after: readonly Match[] },
	player: Player,
	how: "bought" | "given" | null,
	ctx: Context,
): Promise<void> {
	const change = seatChange(before, after, player, Date.now());
	if (change === undefined) return;
	const { match, from, seat, was } = change;
	const seen = { from, before: was?.now ?? null, now: seat.now, had: was?.hand ?? [], has: seat.hand, how };
	await kept(records.seat({ squad, ...player, of: factsOf(match), ...seen }, ctx));
}

/** A record that can't be written is a gap in the records, and nothing more. */
export const kept = (write: Promise<unknown>): Promise<void> =>
	write.then(
		() => undefined,
		(error: unknown) => console.error("stronghold: not on record", error),
	);

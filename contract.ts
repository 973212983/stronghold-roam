// What the page sees: the season's data as the server has it (`StrongholdSeason`, its files served by `files.ts`), the
// squad (`SquadKind`): one thing in Pi whose people see each other's matches, and a player's way to the reading page
// (`ReaderDesk`). Data only: every facet imports it.
import {
	arr,
	bool,
	EpochMs,
	type IdOf,
	int,
	lit,
	method,
	nullable,
	num,
	obj,
	oneOf,
	PersonId,
	participant,
	Server,
	type Static,
	str,
	union,
	viewer,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { strongholdPlugin } from "./plugin.ts";

/** An id of the game's: a bond, an operator, a leader, a mode. */
export const GameId = str({ min: 1, max: 60 });
export const SEATS_MAX = 4;
export const BONDS_MAX = 60;
const HAND_MAX = 80;
export const CARDS_MAX = 10;

/** What a match begins with: the same for the four who play it, so it also tells who plays with whom. */
export const Brief = obj({
	/** The bonds left out. */
	off: arr(GameId, { max: BONDS_MAX }),
	/** `null` while it isn't known. */
	mode: nullable(GameId),
	/** Played alone (独立模拟). */
	alone: bool(),
	leader: nullable(GameId),
	foes: arr(GameId, { max: 6 }),
});
export type Brief = Static<typeof Brief>;

/** One of a player's bonds as the top of their screen shows it. */
export const Layers = obj({
	bond: GameId,
	active: bool(),
	/** `null` for a bond that has no layers. */
	count: nullable(int({ min: 0, max: 99_999 })),
});
export type Layers = Static<typeof Layers>;

/** What a player's screen shows just now, as their page read it. */
export const Now = obj({
	round: nullable(int({ min: 1, max: 99 })),
	life: nullable(int({ min: 0, max: 999 })),
	funds: nullable(int({ min: 0, max: 999 })),
	level: nullable(int({ min: 1, max: 9 })),
	upgrade: nullable(int({ min: 0, max: 99 })),
	/** The operators the shop shows, the rightmost first; `null` for anything else. */
	cards: arr(nullable(GameId), { max: CARDS_MAX }),
	bonds: arr(Layers, { max: BONDS_MAX }),
});
export type Now = Static<typeof Now>;

/** Copies taken out of the shared pool. */
export const Copies = obj({ operator: GameId, count: int({ min: 1, max: 99 }) });
export type Copies = Static<typeof Copies>;

export const Seat = obj({
	person: PersonId,
	name: str(),
	/** The operators they hold, as far as their page saw them buy. */
	hand: arr(Copies),
	now: nullable(Now),
	at: EpochMs,
});
export type Seat = Static<typeof Seat>;

/**
 * Who stands where on a player's board in a rest: columns count to the right, rows away from the player; `null` for one
 * nobody knows by their look yet, or a thing.
 */
export const Placed = obj({
	field: arr(
		obj({
			operator: nullable(GameId),
			col: int({ min: -20, max: 20 }),
			row: int({ min: 0, max: 20 }),
			faces: nullable(oneOf("right", "up", "left", "down")),
		}),
		{ max: 60 },
	),
	/** Beside the board (整备区). */
	bench: arr(nullable(GameId), { max: 30 }),
});
export type Placed = Static<typeof Placed>;

export const Match = obj({
	id: str({ max: 40 }),
	at: EpochMs,
	brief: Brief,
	seats: arr(Seat),
});
export type Match = Static<typeof Match>;

/** Who plays together, match after match. */
export const Room = obj({
	id: str({ min: 1, max: 9 }),
	/** What people call it: four digits. */
	number: int({ min: 0, max: 99_999 }),
	/** When it was opened, or a match last began in it. */
	at: EpochMs,
	/** Who opened it first. */
	people: arr(obj({ person: PersonId, name: str() })),
});
export type Room = Static<typeof Room>;

/** The newest first. */
export const Matches = arr(Match);
export type Matches = Static<typeof Matches>;

const MatchId = str({ min: 1, max: 40 });

export const SquadView = strongholdPlugin.view("squad");
export const StrongholdApp = strongholdPlugin.app("app");

/** One squad in Pi: friends are invited to it, and whoever plays the same match is put together by what they saw. */
export const SquadKind = strongholdPlugin.thing("squad", {
	version: 1,
	state: { matches: Matches },
	methods: {
		/** What the caller's match begins with; they are in that match from now on. Answers its id. */
		begin: method(Brief, str()),
		/** Puts one bond of a match right: read wrongly, or tapped in. */
		setBond: method(obj({ match: MatchId, bond: GameId, off: bool() })),
		setLeader: method(obj({ match: MatchId, leader: nullable(GameId) })),
		setMode: method(obj({ match: MatchId, mode: nullable(GameId) })),
		/** Steps into the room a match is of, and out of the caller's own. */
		join: method(obj({ match: MatchId })),
		leave: method(obj({ match: MatchId })),
		/** Copies the caller got or gave up: what changed, so that two of their pages never undo each other. */
		hold: method(
			obj({
				match: MatchId,
				changes: arr(obj({ operator: GameId, by: int({ min: -99, max: 99 }) }), { max: HAND_MAX }),
			}),
		),
		/** What the caller's screen shows. */
		look: method(obj({ match: MatchId, now: Now })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), for: "people", gives: ["matches"], atLeast: viewer },
		play: {
			label: messages.message("tickPlay"),
			for: "people",
			gives: ["read", "begin", "setBond", "setLeader", "setMode", "join", "leave", "hold", "look"],
			atLeast: participant,
		},
	},
	input: obj({}),
	seed: { name: "卫戍协议", input: {} },
});
export type SquadId = IdOf<typeof SquadKind>;

export const DataStatus = obj({
	/** Which files to fetch, below the plugin's address; `null` until the first are there. */
	key: nullable(str()),
	/** What a screen is read with is there too. */
	looks: bool(),
	/** The game's resources they were made of. */
	version: nullable(str()),
	/** The season's own name: 规程. */
	season: nullable(str()),
	checkedAt: nullable(EpochMs),
	/** Newer files are being made: how far, up to `1`. */
	progress: nullable(num()),
	/** Why the last look failed. */
	problem: nullable(str()),
});
export type DataStatus = Static<typeof DataStatus>;

export const StrongholdData = strongholdPlugin.remote("data", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { status: DataStatus },
	methods: {
		/** Looks for a newer version now. */
		check: method(),
	},
});

/** The squad's rooms: who plays at the squad opens, enters and leaves them; everybody of the squad may look on. */
export const SquadRooms = strongholdPlugin.remote("rooms", {
	version: 1,
	params: { workspace: WorkspaceId, squad: str<SquadId>() },
	hostAddress: () => Server(),
	admission: obj({ plays: bool() }),
	state: { rooms: arr(Room) },
	methods: {
		/** Opens one for the caller, who leaves any other. */
		open: method(),
		enter: method(obj({ room: str({ min: 1, max: 9 }) })),
		leave: method(),
	},
});

/** A player's board in one match. */
export const Standing = obj({ person: PersonId, match: MatchId, placed: Placed });
export type Standing = Static<typeof Standing>;

/** Who stands where on the boards of a squad's players just now. It is never stored: a rest is over in a minute. */
export const SquadStanding = strongholdPlugin.remote("standing", {
	version: 2,
	params: { workspace: WorkspaceId, squad: str<SquadId>() },
	hostAddress: () => Server(),
	admission: obj({ plays: bool() }),
	state: { standings: arr(Standing) },
	methods: {
		/** What the caller's screen shows. */
		stand: method(obj({ match: MatchId, placed: Placed })),
	},
});

const Hundredth = int({ min: 0, max: 100 });
const Enemies = int({ min: 0, max: 999 });

/** What a player's screen shows of a battle just now. */
export const Battle = obj({
	/** Since it came into sight, in seconds. */
	since: int({ min: 0, max: 9_999 }),
	round: nullable(int({ min: 1, max: 99 })),
	life: nullable(int({ min: 0, max: 999 })),
	/** So many of so many enemies are gone: beaten, or come through. */
	down: nullable(Enemies),
	of: nullable(Enemies),
	/** What is left of the leader, where there is one. */
	leader: nullable(Hundredth),
	bonds: arr(Layers, { max: BONDS_MAX }),
});
export type Battle = Static<typeof Battle>;

const Moment = {
	at: EpochMs,
	/** Before the battle, in it, or found as the next round began. */
	when: oneOf("rest", "battle", "after"),
	/** So many seconds into the battle. */
	sec: nullable(int()),
};
/** One thing that happened to a player in a round. */
export const Step = union([
	/** `has`: how many copies they hold with it. */
	obj({ ...Moment, kind: lit("got"), operator: str(), by: int(), has: int(), how: oneOf("bought", "given") }),
	obj({ ...Moment, kind: lit("gone"), operator: str(), by: int(), has: int() }),
	obj({ ...Moment, kind: lit("refresh"), cost: nullable(int()) }),
	obj({ ...Moment, kind: lit("level"), to: int() }),
	obj({ ...Moment, kind: lit("layers"), bond: str(), from: int(), to: int() }),
	obj({ ...Moment, kind: lit("active"), bond: str(), on: bool() }),
	obj({ ...Moment, kind: lit("life"), from: int(), to: int() }),
	obj({ ...Moment, kind: lit("leader"), left: int() }),
]);
export type Step = Static<typeof Step>;

/** A player's numbers at one time. */
export const Numbers = obj({
	life: nullable(int()),
	funds: nullable(int()),
	level: nullable(int()),
	bonds: arr(obj({ bond: str(), active: bool(), count: nullable(int()) })),
});
export type Numbers = Static<typeof Numbers>;

const RoundFields = {
	round: int(),
	at: EpochMs,
	first: Numbers,
	last: Numbers,
	steps: arr(Step),
	/** Who stood on the board, as last seen before the battle. */
	board: nullable(
		obj({
			field: arr(
				obj({
					operator: nullable(str()),
					col: int(),
					row: int(),
					faces: nullable(oneOf("right", "up", "left", "down")),
				}),
			),
			bench: arr(nullable(str())),
		}),
	),
	battle: nullable(
		obj({ at: EpochMs, seconds: int(), down: nullable(int()), of: nullable(int()), leader: nullable(int()) }),
	),
};
/** As the first version of the records kept it. */
export const RoundV1 = obj(RoundFields);
/** A player's round as it is remembered: what it began and ended with, and what happened between. */
export const Round = obj({
	...RoundFields,
	/** What they held at its end. */
	hand: arr(obj({ operator: str(), count: int() })),
});
export type Round = Static<typeof Round>;

/** Something of the game's by its name, for who reads of it when its season is long over. */
export const Named = obj({ id: str(), name: str() });
export type Named = Static<typeof Named>;

/** Who played a match, how far they were seen to come, and when last. */
export const GamePlayer = obj({
	person: PersonId,
	name: str(),
	round: int(),
	life: nullable(int()),
	until: EpochMs,
});

/** A match whose rounds are remembered. */
export const Game = obj({
	match: str(),
	at: EpochMs,
	/** Counts up with everything that is added. */
	version: int(),
	rounds: int(),
	alone: bool(),
	mode: nullable(Named),
	leader: nullable(Named),
	/** The bonds it left out, and its trained foes. */
	off: arr(str()),
	foes: arr(str()),
	people: arr(GamePlayer),
});
export type Game = Static<typeof Game>;

/** All that is remembered of a match. */
export const Remembered = obj({
	players: arr(obj({ person: PersonId, rounds: arr(Round) })),
	/** The names of its season, where that isn't the one the page has. */
	names: arr(Named),
});
export type Remembered = Static<typeof Remembered>;

/** What happened round by round, also in matches long over; everybody of the squad may read it. */
export const SquadRecords = strongholdPlugin.remote("records", {
	version: 2,
	params: { workspace: WorkspaceId, squad: str<SquadId>() },
	hostAddress: () => Server(),
	admission: obj({ plays: bool() }),
	state: {
		/** The newest first. */
		games: arr(Game),
	},
	methods: {
		rounds: method(obj({ match: MatchId }), Remembered),
		/** What the caller's screen shows of a battle. */
		fight: method(obj({ match: MatchId, battle: Battle })),
	},
});

/** How far a player raised their own operators: 未精英化, 精英一, 精英二, and that from level 60 on. */
export const Training = oneOf("none", "one", "two", "two60");
export type Training = Static<typeof Training>;

const PIECES_MAX = 60;
const Count = int({ min: 0, max: 99_999 });
/** A board against the match's leader, for the calculator. */
export const DamageAsk = obj({
	leader: GameId,
	mode: GameId,
	training: Training,
	potential: int({ min: 0, max: 5 }),
	/** The active ones, with their layers and how many different members stand there. */
	bonds: arr(obj({ bond: GameId, layers: Count, members: Count }), { max: BONDS_MAX }),
	pieces: arr(
		obj({
			operator: GameId,
			elite: bool(),
			/** Beside one of 灵巧. */
			isNear: bool(),
			/** Whom an 阿戈尔 operator swallows as the battle begins. */
			eats: nullable(obj({ operator: GameId, elite: bool() })),
		}),
		{ max: PIECES_MAX },
	),
});
export type DamageAsk = Static<typeof DamageAsk>;

/** What each asked about does with each of its skills, in their order; none for who can't be reckoned. Damage a second. */
export const DamageDone = obj({
	/** `null`: nothing is known of the leader in this mode. */
	target: nullable(obj({ name: str(), def: num(), res: num() })),
	pieces: arr(
		obj({
			operator: GameId,
			elite: bool(),
			skills: arr(
				obj({
					id: str(),
					name: str(),
					/** The one the mode gives them at first. */
					isUsual: bool(),
					/** Over the first three minutes; while the skill lasts (`null`: it has no such time); before it. */
					average: num(),
					during: nullable(num()),
					before: num(),
					/** Seconds: until the skill is ready again, and how long it lasts. */
					every: nullable(num()),
					lasts: nullable(num()),
					/** Something of it could only be come near to. */
					isNear: bool(),
					attack: num(),
					interval: num(),
					/** The attack as a sum. */
					from: str(),
					parts: arr(
						obj({ name: str(), kind: oneOf("physical", "arts", "true", "elemental"), hit: num(), dps: num() }),
					),
					/** What was taken for granted, in the calculator's words. */
					notes: arr(str()),
				}),
			),
		}),
	),
});
export type DamageDone = Static<typeof DamageDone>;

export const SquadDamage = strongholdPlugin.remote("damage", {
	version: 1,
	params: { workspace: WorkspaceId, squad: str<SquadId>() },
	hostAddress: () => Server(),
	admission: obj({ plays: bool() }),
	state: {},
	methods: { reckon: method(DamageAsk, DamageDone) },
});

/** What a player's reading page is at: it watches, found nothing of the game for long, or sees part of a briefing. */
export const ReadPhase = oneOf("watching", "lost", "part");
export type ReadPhase = Static<typeof ReadPhase>;

/**
 * The caller's way to the reading page of a squad: a page of its own, outside Pi, for a Pi shown where no window can be
 * shared (Radius's frame). `reader-server.ts` serves it on a port of this machine; a port forward gives it its address.
 */
export const ReaderDesk = strongholdPlugin.remote("reader", {
	version: 1,
	params: { workspace: WorkspaceId, squad: str<SquadId>() },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		/** The port it is on; `null` while another program has it. */
		port: nullable(int()),
		/** Its address for the owner signed in, and the one anybody can open. */
		own: nullable(str()),
		open: nullable(str()),
		/** What lets the page tell of the caller, and of nobody else. */
		key: nullable(str()),
		/** The caller's reading page, while one reads. */
		phase: nullable(ReadPhase),
		/** Three operators, one of which the caller took. */
		gift: nullable(arr(GameId)),
	},
	methods: {
		took: method(obj({ operator: nullable(GameId) })),
	},
});

// The match, the shared pool and what the page makes of them.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EpochMs, PersonId } from "@earendil-works/pi-roam/v1";
import type { Brief, Match, Now, Room } from "../contract.ts";
import { boardOf, effectAt, holdersOf } from "../rules/board.ts";
import { isWhole } from "../rules/brief.ts";
import { fieldOf } from "../rules/field.ts";
import {
	begun,
	bondSet,
	briefSet,
	brought,
	handWith,
	isNext,
	lookedAt,
	mayChange,
	playedIn,
	seated,
	seatOf,
	shownTo,
	taken,
	UNKNOWN,
} from "../rules/match.ts";
import { filledIn, layersOf, roundOf, specialRounds } from "../rules/now.ts";
import { chanceOf, copiesOf, leftOf } from "../rules/pool.ts";
import { entered, idIn, leftRoom, opened, roomOf, usedRoom } from "../rules/rooms.ts";
import { OPERATORS, SEASON } from "./world.ts";

const player = (name: string) => ({ person: name.toLowerCase() as PersonId, name });
const [ANN, BO, CY, DEE, EVE] = ["Ann", "Bo", "Cy", "Dee", "Eve"].map(player) as [
	ReturnType<typeof player>,
	ReturnType<typeof player>,
	ReturnType<typeof player>,
	ReturnType<typeof player>,
	ReturnType<typeof player>,
];
const at = (minutes: number) => (minutes * 60_000) as EpochMs;
const BRIEF: Brief = { off: ["core1", "other0"], mode: "mode_hard", alone: false, leader: "boss_0", foes: ["FOE0"] };
const NOW: Now = { round: 3, life: 20, funds: 4, level: 2, upgrade: 6, cards: [], bonds: [] };
const id = (name: string) => OPERATORS.find((one) => one.name === name)!.id;

const inRoom = (...people: readonly ReturnType<typeof player>[]): Room => ({
	id: "r1",
	number: 1234,
	at: at(0),
	people: [...people],
});
const ALL = inRoom(ANN, BO, CY, DEE);

describe("a match", () => {
	it("is the room's: one for who saw the same briefing there, and another for the next", () => {
		const first = begun([], ANN, BRIEF, at(0), "m1", ALL);
		assert.equal(first.id, "r1.m1");
		// Bo's screen read less of the page: what he misses is known, and nothing of it is lost.
		const less = { ...BRIEF, off: BRIEF.off.toReversed(), mode: null, foes: [] };
		const second = begun(first.matches, BO, less, at(1), "m2", ALL);
		assert.equal(second.id, "r1.m1");
		assert.deepEqual(second.matches[0]!.brief, BRIEF);
		assert.deepEqual(
			second.matches[0]!.seats.map(({ name }) => name),
			["Ann", "Bo"],
		);
		const other = begun(second.matches, CY, { ...BRIEF, leader: "boss_1" }, at(2), "m3", ALL);
		assert.deepEqual([other.id, other.matches.length], ["r1.m3", 2]);
		// Seen again (the match's information, opened in the game), it changes nothing.
		assert.deepEqual(begun(other.matches, ANN, BRIEF, at(20), "m4", ALL).matches, other.matches);
	});
	it("is one though its briefing was read in another way the second time", () => {
		const off = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];
		const whole = { ...BRIEF, off };
		const { matches } = begun([], ANN, whole, at(0), "m1", ALL);
		// Seen in the game, the page looked like that of a match alone; or two bonds and the leader couldn't be read.
		for (const again of [
			{ ...whole, alone: true, mode: null },
			{ ...whole, off: [...off, "k", "l"], mode: null, leader: null, foes: [] },
		]) {
			const next = begun(matches, ANN, again, at(2), "m2", ALL);
			assert.equal(next.id, "r1.m1");
			assert.deepEqual(next.matches, matches);
		}
		assert.equal(begun(matches, ANN, { ...whole, off: [...off.slice(3), "k", "l", "m"] }, at(2), "m2").id, "m2");
	});
	it("is the player's alone outside a room, whoever saw the same", () => {
		const { matches } = begun([], ANN, BRIEF, at(0), "m1");
		const his = begun(matches, BO, BRIEF, at(1), "m2");
		assert.deepEqual([his.id, his.matches.length], ["m2", 2]);
		assert.equal(begun(his.matches, EVE, BRIEF, at(1), "m3", ALL).id, "r1.m3");
		assert.equal(seated(matches, "m1", BO, at(1))![0]!.seats.length, 1);
		assert.deepEqual(
			[ANN, BO].map(({ person }) => mayChange(matches[0]!, person, undefined)),
			[true, false],
		);
		const [roomed] = begun([], ANN, BRIEF, at(0), "m1", ALL).matches;
		assert.deepEqual([mayChange(roomed!, BO.person, ALL), mayChange(roomed!, EVE.person, undefined)], [true, false]);
	});
	it("learns from a second screen what the first one couldn't read", () => {
		const { matches } = begun([], ANN, { ...BRIEF, mode: null, leader: null, foes: [] }, at(0), "m1", ALL);
		assert.deepEqual(begun(matches, BO, BRIEF, at(1), "m2", ALL).matches[0]!.brief, BRIEF);
	});
	it("is another one an hour later, and for who plays alone", () => {
		const { matches } = begun([], ANN, BRIEF, at(0), "m1", ALL);
		assert.equal(begun(matches, ANN, BRIEF, at(61), "m2", ALL).id, "r1.m2");
		assert.equal(begun(matches, BO, { ...BRIEF, alone: true }, at(1), "a2", ALL).id, "a2");
	});
	it("stays the same after a bond was put right, whatever the screens still show", () => {
		const off = ["core1", "core2", "core3", "core4", "core5", "other0", "other1", "other2", "other3", "other4"];
		const many = { ...BRIEF, off };
		const { matches } = begun([], ANN, many, at(0), "m1", ALL);
		const fixed = bondSet(bondSet(matches, "r1.m1", "core1", false)!, "r1.m1", "core0", true)!;
		assert.deepEqual(fixed[0]!.brief.off, [...off.slice(1), "core0"]);
		for (const one of [ANN, BO]) {
			const again = begun(fixed, one, many, at(5), "m2", ALL);
			assert.equal(again.id, "r1.m1");
			assert.deepEqual(again.matches[0]!.brief.off, [...off.slice(1), "core0"]);
		}
		assert.equal(begun(fixed, ANN, { ...many, leader: "boss_1" }, at(5), "m2", ALL).id, "r1.m2");
		// With few bonds left out, two matches may well be that near.
		assert.equal(
			begun(begun([], ANN, BRIEF, at(0), "m1").matches, ANN, { ...BRIEF, off: ["core1"] }, at(5), "m2").id,
			"m2",
		);
	});
	it("takes a change of its own, and none for a match that is gone", () => {
		const { matches } = begun([], ANN, BRIEF, at(0), "m1");
		assert.equal(bondSet(matches, "gone", "core1", true), undefined);
		assert.equal(briefSet(matches, "m1", { leader: "boss_1" })![0]!.brief.leader, "boss_1");
	});
	it("gives a seat to who asks, up to four", () => {
		let { matches } = begun([], ANN, BRIEF, at(0), "m1", ALL);
		for (const one of [BO, CY, DEE, EVE]) matches = seated(matches, "r1.m1", one, at(1))!;
		assert.deepEqual(
			matches[0]!.seats.map(({ name }) => name),
			["Ann", "Bo", "Cy", "Dee"],
		);
	});
	it("keeps each player's hand and screen by themselves", () => {
		let { matches } = begun([], ANN, BRIEF, at(0), "m1", ALL);
		matches = seated(matches, "r1.m1", BO, at(1), (seat) =>
			handWith(seat, [
				{ operator: "a", by: 2 },
				{ operator: "b", by: 1 },
			]),
		)!;
		matches = seated(matches, "r1.m1", BO, at(2), (seat) =>
			handWith(seat, [
				{ operator: "a", by: -1 },
				{ operator: "b", by: -5 },
			]),
		)!;
		matches = seated(matches, "r1.m1", BO, at(3), (seat) => lookedAt(seat, NOW))!;
		const [ann, bo] = matches[0]!.seats;
		assert.deepEqual(ann!.hand, []);
		assert.deepEqual(bo!.hand, [{ operator: "a", count: 1 }]);
		assert.deepEqual(bo!.now, NOW);
	});
	it("begins without a briefing where the page came late, and takes the hand along once it is known", () => {
		const hold = (seat: Match["seats"][number]) => handWith(seat, [{ operator: "a", by: 2 }]);
		const late = seated(begun([], ANN, UNKNOWN, at(0), "u1").matches, "u1", ANN, at(1), hold)!;
		const told = begun(late, ANN, BRIEF, at(2), "m2");
		assert.equal(told.id, "u1");
		assert.deepEqual(
			[told.matches[0]!.brief, told.matches[0]!.seats[0]!.hand],
			[BRIEF, [{ operator: "a", count: 2 }]],
		);
		// In a room, who came late is in the match the others play.
		const theirs = begun([], BO, BRIEF, at(0), "m1", ALL).matches;
		const joins = begun(theirs, ANN, UNKNOWN, at(3), "u2", ALL);
		assert.equal(joins.id, "r1.m1");
		assert.deepEqual(
			joins.matches[0]!.seats.map(({ name }) => name),
			["Bo", "Ann"],
		);
		// Once they sit in it, a match that begins unseen is the next one.
		assert.equal(begun(joins.matches, ANN, UNKNOWN, at(30), "u3", ALL).id, "r1.u3");
		// One nobody saw the briefing of gets it from whoever sees it.
		const unseen = begun([], ANN, UNKNOWN, at(0), "u4", ALL).matches;
		const seen = begun(unseen, BO, BRIEF, at(1), "m5", ALL);
		assert.deepEqual([seen.id, seen.matches[0]!.brief, seen.matches[0]!.seats.length], ["r1.u4", BRIEF, 2]);
	});
	it("comes along into a room and out of it", () => {
		const hold = (seat: Match["seats"][number]) => handWith(seat, [{ operator: "a", by: 2 }]);
		const own = seated(begun([], ANN, BRIEF, at(0), "m1").matches, "m1", ANN, at(1), hold)!;
		const empty = brought(own, ANN, ALL, at(2), "n1");
		assert.deepEqual([empty.length, empty[0]!.id, empty[0]!.seats[0]!.hand.length], [1, "r1.n1", 1]);
		// The room plays it already.
		const both = brought(begun(own, BO, BRIEF, at(1), "m2", ALL).matches, ANN, ALL, at(2), "n2");
		assert.deepEqual(
			[both.length, both[0]!.seats.map(({ name, hand }) => [name, hand.length])],
			[
				1,
				[
					["Bo", 0],
					["Ann", 1],
				],
			],
		);
		// Who plays nothing just now takes a seat in it.
		const guest = brought(both, CY, ALL, at(3), "n4");
		assert.deepEqual(
			guest[0]!.seats.map(({ name }) => name),
			["Bo", "Ann", "Cy"],
		);
		// Another match than the room's stays theirs.
		const apart = begun(own, BO, { ...BRIEF, leader: "boss_1" }, at(1), "m2", ALL).matches;
		assert.deepEqual(brought(apart, ANN, ALL, at(2), "n3"), apart);
		// Who leaves goes on alone with what they hold, and the others with theirs.
		const gone = taken(both, ANN.person, ALL, at(3), "s1");
		assert.deepEqual(
			gone.map(({ id, seats }) => [id, seats.map(({ name, hand }) => [name, hand.length])]),
			[
				["s1", [["Ann", 1]]],
				["r1.m2", [["Bo", 0]]],
			],
		);
	});
	it("knows the next match by its round and its shop, both behind", () => {
		const { matches } = begun([], ANN, BRIEF, at(0), "m1");
		const seat = lookedAt(matches[0]!.seats[0]!, { ...NOW, round: 12, level: 4 });
		const next = (round: number | null, level: number | null) => isNext(seat, { round, level });
		assert.deepEqual([next(1, 1), next(3, 2)], [true, true]);
		// `12` read as `2`, a level that can't be read, the round after.
		assert.deepEqual([next(2, 4), next(1, null), next(null, 1), next(13, 4)], [false, false, false, false]);
		assert.equal(isNext(matches[0]!.seats[0], { round: 1, level: 1 }), false);
	});
	it("shows a person their room's newest match, or the one they still play", () => {
		const other = { ...BRIEF, leader: "boss_1" };
		const first = begun([], ANN, BRIEF, at(0), "m1", ALL).matches;
		const playing = seated(first, "r1.m1", ANN, at(8), (seat) => lookedAt(seat, NOW))!;
		const { matches } = begun(playing, BO, other, at(10), "m2", ALL);
		const shown = (person: PersonId | undefined, minutes: number, room: Room | undefined = ALL) =>
			shownTo(matches, person, at(minutes), room)?.id;
		assert.deepEqual(
			[shown(ANN.person, 12), shown(BO.person, 12), shown(CY.person, 12)],
			["r1.m1", "r1.m2", "r1.m2"],
		);
		// Her screen says nothing of the old one any more.
		assert.equal(shown(ANN.person, 20), "r1.m2");
		assert.deepEqual([shown(BO.person, 131), shown(undefined, 12)], [undefined, undefined]);
		assert.equal(shownTo(matches, CY.person, at(12)), undefined);
		assert.equal(playedIn(matches, ALL, at(12))!.id, "r1.m2");
	});
});

describe("rooms", () => {
	const name = (rooms: readonly Room[]) => rooms.map(({ number, people }) => [number, people.map((one) => one.name)]);
	it("are opened, entered up to four, and left", () => {
		let rooms = opened([], ANN, at(0), "r1", 0);
		assert.deepEqual(name(rooms), [[1000, ["Ann"]]]);
		// A number is taken once.
		rooms = opened(rooms, BO, at(1), "r2", 0);
		assert.deepEqual(name(rooms), [
			[1001, ["Bo"]],
			[1000, ["Ann"]],
		]);
		// Stepping into another leaves one's own; an empty one is gone.
		rooms = entered(rooms, "r1", BO, at(2))!;
		assert.deepEqual(name(rooms), [[1000, ["Ann", "Bo"]]]);
		rooms = entered(entered(rooms, "r1", CY, at(2))!, "r1", DEE, at(2))!;
		assert.equal(entered(rooms, "r1", EVE, at(3)), undefined);
		assert.equal(entered(rooms, "r9", EVE, at(3)), undefined);
		assert.deepEqual(entered(rooms, "r1", ANN, at(3)), rooms);
		assert.equal(roomOf(rooms, CY.person, at(4))!.id, "r1");
		assert.deepEqual(name(leftRoom(rooms, ANN.person, at(4))), [[1000, ["Bo", "Cy", "Dee"]]]);
	});
	it("close twelve hours after the last match began in them", () => {
		const rooms = usedRoom(opened([], ANN, at(0), "r1", 0.5), "r1", at(300));
		assert.equal(roomOf(rooms, ANN.person, at(300 + 719))?.id, "r1");
		assert.equal(roomOf(rooms, ANN.person, at(300 + 721)), undefined);
		assert.equal(entered(rooms, "r1", BO, at(300 + 721)), undefined);
	});
	it("keep a match's id within what is stored", () => {
		const id = idIn({ ...ALL, id: "abcdefgh" }, "019b5a3e-7c11-7a53-b1a1-0a5d8c0e4f21");
		assert.ok(id.length <= 40 && id.startsWith("abcdefgh."));
	});
});

describe("the shared pool", () => {
	const mode = SEASON.modes.at(-1)!;
	it("has the operators whose core bond is in the match", () => {
		// 甲1 is of core0, 丙4 (the twelfth) of core1.
		const { operators } = fieldOf(SEASON, ["core1", "other0"], mode);
		const names = operators.map(({ name }) => name);
		assert.ok(names.includes("甲1"));
		assert.ok(!names.includes("丙4"));
	});
	it("counts what everybody holds, twice the copies for four", () => {
		assert.equal(copiesOf(1, true), 24);
		assert.equal(copiesOf(6, false), 5);
		const field = fieldOf(SEASON, [], mode);
		const pool = {
			field,
			together: true,
			held: new Map([
				[id("甲1"), 5],
				[id("乙1"), 30],
			]),
		};
		assert.equal(leftOf(pool, OPERATORS[0]!), 19);
		assert.equal(leftOf(pool, OPERATORS[1]!), 0);
		// Tier 1 alone: 19 of 甲1, none of 乙1, 24 of 丙1.
		const chance = chanceOf(pool, new Set([id("甲1")]), 1, 3);
		assert.ok(Math.abs(chance - (1 - (24 / 43) ** 3)) < 1e-9);
		assert.equal(chanceOf(pool, new Set([id("甲2")]), 1, 3), 0);
	});
});

describe("the board", () => {
	const seat = (one: ReturnType<typeof player>, hand: Match["seats"][number]["hand"], now: Now | null = null) => ({
		...one,
		hand,
		now,
		at: at(0),
	});
	const layers = (count: number | null, active = true) => ({ bond: "core0", active, count });
	const match: Match = {
		id: "m1",
		at: at(0),
		brief: { ...BRIEF, mode: null },
		seats: [
			seat(ANN, [{ operator: id("甲1"), count: 2 }], {
				...NOW,
				bonds: [layers(40), layers(9, false), layers(null)],
			}),
			seat(BO, [{ operator: id("甲1"), count: 1 }], { ...NOW, round: 4 }),
		],
	};
	it("knows who holds what", () => {
		const board = boardOf(SEASON, match, BO.person)!;
		assert.equal(board.mode.id, "mode_hard", "the hardest that fits, while the page didn't say");
		assert.equal(board.mine?.name, "Bo");
		assert.equal(leftOf(board.pool, OPERATORS[0]!), 21);
		assert.deepEqual(
			holdersOf(board, id("甲1")).map(({ seat: { name }, count }) => [name, count]),
			[
				["Ann", 2],
				["Bo", 1],
			],
		);
	});
	it("adds up only what counts: the layers of active bonds", () => {
		assert.equal(layersOf(match.seats[0]!.now), 40);
		assert.equal(layersOf(null), 0);
		assert.equal(roundOf(match), 4);
		assert.deepEqual(specialRounds(SEASON.modes.at(-1)!), { cards: [3, 9], leader: 14, hidden: 15 });
	});
	it("says a bond's effect at the layers it has", () => {
		assert.equal(effectAt(SEASON.bonds[0]!, 0), "【赤】干员攻击力+20%（受层数影响）");
		assert.equal(effectAt(SEASON.bonds[0]!, 48), "【赤】干员攻击力+68%（受层数影响）");
	});
	it("keeps a number that can't be read just now", () => {
		const seen = { ...NOW, round: null, funds: null, bonds: [] };
		const before = { ...NOW, round: 5, funds: 9, bonds: [layers(3)] };
		assert.deepEqual(filledIn(seen, before), { ...NOW, round: 5, funds: 9, bonds: [layers(3)] });
		assert.deepEqual(filledIn(seen, null), seen);
	});
	it("knows when enough bonds were tapped in", () => {
		const five = ["core0", "core1", "core2", "core3", "core4"];
		const others = ["other0", "other1", "other2", "other3", "other4"];
		assert.equal(isWhole(SEASON, SEASON.modes[2]!, [...five, ...others]), true);
		assert.equal(isWhole(SEASON, SEASON.modes[2]!, [...five, ...others.slice(1)]), false);
		assert.equal(isWhole(SEASON, SEASON.modes[1]!, ["other0", "other1"]), true);
	});
	it("finds a seat by its person", () => {
		assert.equal(seatOf(match, ANN.person)?.name, "Ann");
		assert.equal(seatOf(match, CY.person), undefined);
	});
});

// The layers a round may still add: out of the game's fields for traits, and for who holds them.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EpochMs, PersonId } from "@earendil-works/pi-roam/v1";
import type { Placed, Seat } from "../contract.ts";
import { gainsOf } from "../core/gains-of.ts";
import type { Json } from "../core/json.ts";
import { expectedOf, together } from "../rules/gain.ts";
import type { Gains, Operator } from "../season.ts";
import { BONDS, OPERATORS } from "./world.ts";

const trait = (eventType: string, effectType: string, fields: Readonly<Record<string, string | number>>): Json => ({
	eventType,
	effectType,
	blackboard: Object.entries(fields).map(([key, value]) => ({
		key,
		value: typeof value === "number" ? value : 0,
		valueStr: typeof value === "string" ? value : null,
	})),
});
/** The game's mark of a trait that works on the board alone. */
const HERE = "character_target_inboard";
const ROOM = { field: 8, bench: 10 };
const gains = (...traits: readonly Json[]) => gainsOf(traits, ROOM);
const battle = { bond_type: "bond_by_id", bond_id: "a,b", bond_add_count: 2 };

describe("a trait's layers", () => {
	it("are certain as a rest ends, and have a limit in battle", () => {
		assert.deepEqual(gains(trait("SERVER_PREP_FIN", "SERVER_ADD_BOND", { bond: "a,b", count: 3 })), {
			known: [{ bonds: ["a", "b"], least: 3, most: 3, in: "rest", away: true }],
			open: false,
		});
		const here = trait("SERVER_PREP_FIN", "SERVER_ADD_BOND", { bond: "a", count: 3, conditionkey: HERE });
		assert.deepEqual(gains(here).known, [{ bonds: ["a"], least: 3, most: 3, in: "rest" }]);
		assert.deepEqual(gains(trait("IN_BATTLE", "ADD_BOND", { ...battle, max_add_count_per_battle: 14 })).known, [
			{ bonds: ["a", "b"], least: 0, most: 14, in: "battle", step: 2 },
		]);
		const own = trait("IN_BATTLE", "ADD_BOND", { bond_type: "bond_self", max_add_count_per_battle: 8 });
		assert.deepEqual(gains(own).known, [{ bonds: "own", least: 0, most: 8, in: "battle" }]);
		const bought = trait("SERVER_PREP_FIN", "SERVER_ADD_BOND_METHOD", {
			add_method: "round_gain_char",
			bond: "a",
			multi: 2,
			max: 16,
			conditionkey: HERE,
		});
		assert.deepEqual(gains(bought).known, [{ bonds: ["a"], least: 0, most: 16, in: "rest" }]);
	});
	it("don't count again what came with buying, nor what ends with the battle", () => {
		const none = { known: [], open: false };
		assert.deepEqual(gains(trait("SERVER_GAIN", "SERVER_ADD_BOND", { bond: "a", count: 6 })), none);
		assert.deepEqual(gains(trait("SERVER_PREP_START", "SERVER_ADD_BOND", { bond: "a", count: 3 })), none);
		assert.deepEqual(gains(trait("IN_BATTLE", "ADD_BOND", { ...battle, bond_add_as_tmp: 1 })), none);
		assert.deepEqual(gains(trait("IN_BATTLE", "GAIN_BUFF", { bond_id: "a", atk: 1 })), none);
	});
	it("hang on who stands where", () => {
		const own = { bonds: "own", least: 2, most: 2, in: "rest" };
		const beside = trait("SERVER_PREP_FIN", "SERVER_ADD_BOND_POSITION", {
			dir: "front",
			count: 2,
			conditionkey: HERE,
		});
		assert.deepEqual(gains(beside), { known: [own, { ...own, to: "front" }], open: true });
		const row = trait("SERVER_PREP_FIN", "SERVER_ADD_BOND_METHOD", {
			add_method: "same_row",
			bond: "a",
			multi: 2,
			conditionkey: HERE,
		});
		assert.deepEqual(gains(row).known, [
			{ bonds: ["a"], least: 0, most: 16, in: "rest", each: { of: "row", many: 2, certain: true } },
		]);
		const aside = trait("SERVER_PREP_FIN", "SERVER_ADD_BOND_IN_HAND", { count: 1, conditionkey: HERE });
		assert.deepEqual(gains(aside), {
			known: [{ bonds: "own", least: 1, most: 1, to: "bench", in: "rest" }],
			open: true,
		});
		const copies = trait("SERVER_PREP_FIN", "SERVER_FRONT_SAME_EFFECT_PREP_FIN", { conditionkey: HERE });
		assert.deepEqual(gains(copies), { known: [], open: true, copies: true });
		const price = trait("SERVER_PREP_FIN", "SERVER_ADD_BOND_POSITION_COUNT_SELL_PRICE", {
			dir: "front",
			multi: 2,
			conditionkey: HERE,
		});
		assert.deepEqual(gains(price).known[0], own);
	});
	it("may be another's: handed over, or by a higher limit", () => {
		const others = new Map<string, Json>([
			["given", trait("IN_BATTLE", "ADD_BOND", { bond_type: "bond_self", max_add_count_per_battle: 7 })],
			["extra", trait("IN_BATTLE", "ADD_BOND", { extra_cnt: 1 })],
			["all", trait("IN_BATTLE", "ADD_BOND", { max_add: 7, filter_bond_by_self: 1 })],
			["near", trait("IN_BATTLE", "ADD_BOND", { max_factor: 0.3, range_id: "x-4" })],
			["ahead", trait("IN_BATTLE", "ADD_BOND", { max_factor: 0.5, range_id: "1-1", filter_bond_ids: "a,b" })],
			["odd", trait("IN_BATTLE", "ADD_BOND", { max_factor: 0.5, range_id: "z-9" })],
		]);
		const of = (one: Json) => gainsOf([one], ROOM, (id) => others.get(id));
		const gives = (id: string) => of(trait("IN_BATTLE", "ADD_BOND", { give_garrison_id: id }));
		assert.deepEqual(gives("given"), {
			known: [{ bonds: "own", least: 0, most: 7, in: "battle", to: "front", handed: true }],
			open: true,
		});
		// To all of a bond, not to who stands in front.
		const toAll = of(trait("IN_BATTLE", "ADD_BOND", { give_garrison_id: "given", check_bond_id: "a" }));
		assert.deepEqual(toAll, {
			known: [{ bonds: "own", least: 0, most: 7, in: "battle", to: "members", of: "a", handed: true }],
			open: false,
		});
		assert.deepEqual(gives("extra"), { known: [], open: true, echo: 1 });
		const raises = (id: string) =>
			of(
				trait("IN_BATTLE", "ADD_BOND", {
					garrison_trigger_buff_key: "x_bondstackmax",
					garrison_trigger_buff_garrison_key: id,
				}),
			);
		assert.deepEqual(raises("all").raises, [{ whose: "sharing", add: 7, factor: 0 }]);
		assert.deepEqual(raises("near").raises, [{ whose: "around", add: 0, factor: 0.3 }]);
		assert.deepEqual(raises("ahead").raises, [{ whose: "front", bonds: ["a", "b"], add: 0, factor: 0.5 }]);
		assert.deepEqual(raises("odd"), { known: [], open: true, vague: true });
		// The tables hold it twice for one operator.
		assert.equal(gainsOf([others.get("all"), others.get("all")], ROOM).raises!.length, 1);
	});
	it("are left open where nobody can tell", () => {
		for (const one of [
			trait("IN_BATTLE", "ADD_BOND", { ...battle, bond_type: "bond_allinrange", max_add_count_per_battle: 9 }),
			trait("IN_BATTLE", "ADD_BOND", { bond_type: "bond_by_id" }),
			trait("SERVER_PREP_FIN", "SERVER_ADD_BOND_SOMEHOW", { count: 1 }),
		])
			assert.deepEqual(gains(one), { known: [], open: true, vague: true });
	});
});

describe("what a player may add this round", () => {
	const fixed = (bonds: readonly string[] | "own" | "top", least: number, most = least): Gains => ({
		known: [{ bonds, least, most }],
		open: false,
	});
	const [first, second, third] = OPERATORS as readonly [Operator, Operator, Operator];
	const world = (...changed: readonly Operator[]) => ({
		operators: new Map([...OPERATORS, ...changed].map((one) => [one.id, one])),
		bonds: new Map(
			BONDS.map((one) => [
				one.id,
				one.id === "other5" ? { ...one, gives: { layers: 2, members: 3, more: 4 } } : one,
			]),
		),
	});
	const seat = (hand: Seat["hand"], bonds: readonly (readonly [string, number | null, boolean?])[]): Seat => ({
		person: "ann" as PersonId,
		name: "Ann",
		at: 0 as EpochMs,
		hand,
		now: {
			round: 5,
			life: 20,
			funds: 5,
			level: 3,
			upgrade: 6,
			cards: [],
			bonds: bonds.map(([bond, count, active = true]) => ({ bond, count, active })),
		},
	});
	const range = (from: { least: number; most: number } | undefined) => from && [from.least, from.most];

	it("sums the traits for the bonds that are active", () => {
		const all = world(
			{ ...first, gains: { ordinary: fixed(["core0", "core1"], 3), elite: fixed(["core0", "core1"], 6) } },
			{ ...second, gains: { ordinary: fixed(["core0"], 0, 14), elite: fixed(["core0"], 0, 28) } },
		);
		const hand = [
			{ operator: first.id, count: 1 },
			{ operator: second.id, count: 1 },
		];
		const expected = expectedOf(
			seat(hand, [
				["core0", 48],
				["core1", 7, false],
				["core2", null],
			]),
			all,
		)!;
		assert.deepEqual(range(expected), [3, 17]);
		assert.deepEqual([...expected.bonds.keys()], ["core0"]);
		assert.deepEqual(
			expected.bonds.get("core0")!.from.map(({ name }) => name),
			[first.name, second.name],
		);
		assert.deepEqual(together([expected, undefined, expected]), { least: 6, most: 34 });
	});
	it("takes three of a kind for an elite one, and a spare one for the high end alone", () => {
		const all = world({ ...first, gains: { ordinary: fixed("own", 3), elite: fixed("own", 6) } });
		const of = (count: number) =>
			range(expectedOf(seat([{ operator: first.id, count }], [[first.bonds[0]!, 10]]), all));
		assert.deepEqual(
			[of(1), of(2), of(3), of(4)],
			[
				[3, 3],
				[3, 6],
				[6, 6],
				[6, 9],
			],
		);
	});
	it("gives the most layered bond its own, and all of them what a bond gives", () => {
		const all = world({ ...third, gains: { ordinary: { ...fixed("top", 2), open: true }, elite: fixed("top", 4) } });
		const expected = expectedOf(
			seat(
				[{ operator: third.id, count: 1 }],
				[
					["core0", 5],
					["core1", 9],
					["other5", 1],
				],
			),
			all,
		)!;
		assert.deepEqual(range(expected.bonds.get("core0")), [2, 2]);
		assert.deepEqual(range(expected.bonds.get("core1")), [4, 4]);
		assert.deepEqual(range(expected), [8, 8]);
		assert.deepEqual(expected.open, [third.name]);
	});
	it("names a bond that adds layers by itself", () => {
		const sea = {
			...BONDS[0]!,
			effect: "依次吞噬身前一格干员并获得其攻击力，并叠加等于被吞噬者等阶的盟约层数（优先靠左）",
		};
		const { operators, bonds } = world();
		const expected = expectedOf(seat([], [["core0", 3]]), { operators, bonds: new Map([...bonds, ["core0", sea]]) });
		assert.deepEqual([range(expected), expected?.open], [[0, 0], [sea.name]]);
	});
	it("says nothing where nothing is known", () => {
		assert.equal(expectedOf(seat([{ operator: first.id, count: 1 }], []), world()), undefined);
		// A season's files from before the traits' layers were in them.
		assert.equal(expectedOf(seat([{ operator: second.id, count: 1 }], [["core0", 3]]), world()), undefined);
	});

	// ---- By who stands where.

	type Way = Placed["field"][number]["faces"];
	const on = (operator: Operator | null, col: number, row: number, faces: Way = "right") => ({
		operator: operator?.id ?? null,
		col,
		row,
		faces,
	});
	const own = (one: Operator, bond: string, gains: Gains, elite = gains): Operator => ({
		...one,
		bonds: [bond],
		gains: { ordinary: gains, elite },
	});
	const none: Gains = { known: [], open: false };
	const by = (
		people: readonly Operator[],
		placed: Placed,
		bonds: readonly (readonly [string, number])[] = [["core0", 10]],
		hand: Seat["hand"] = people.map(({ id }) => ({ operator: id, count: 1 })),
	) => expectedOf(seat(hand, bonds), world(...people), placed)!;

	it("goes by who stands on the board, once most of them are known", () => {
		const [a, b] = [own(first, "core0", fixed("own", 3, 5)), own(second, "core0", fixed("own", 1))];
		const expected = by([a, b], { field: [on(a, 0, 0)], bench: [b.id] });
		assert.deepEqual([range(expected), expected.unknown], [[3, 5], 0]);
		const more = by([a, b], { field: [on(a, 0, 0), on(null, 1, 0)], bench: [b.id] });
		assert.deepEqual([range(more), more.unknown], [[3, 5], 1]);
		const lost = by([a, b], { field: [on(a, 0, 0), on(null, 1, 0), on(null, 2, 0)], bench: [] });
		assert.deepEqual([range(lost), lost.unknown], [[4, 6], undefined]);
		// One that works beside the board does so there.
		const away = own(second, "core0", { known: [{ bonds: "own", least: 1, most: 1, away: true }], open: false });
		assert.deepEqual(range(by([a, away], { field: [on(a, 0, 0)], bench: [away.id] })), [4, 6]);
	});
	it("gives to who stands in front, as one faces", () => {
		const gain = { bonds: "own", least: 9, most: 9, in: "rest" } as const;
		const a = own(first, "core0", { known: [gain, { ...gain, to: "front" }], open: true });
		const b = own(second, "core1", none);
		const both = [
			["core0", 5],
			["core1", 5],
		] as const;
		const facing = (faces: Way, col: number, row: number) =>
			by([a, b], { field: [on(a, 0, 0, faces), on(b, col, row)], bench: [] }, both);
		assert.deepEqual(range(facing("right", 1, 0)), [18, 18]);
		assert.deepEqual(range(facing("left", -1, 0)), [18, 18]);
		assert.deepEqual(range(facing("up", 0, 1)), [18, 18]);
		assert.deepEqual(range(facing("left", 1, 0)), [9, 9]);
		assert.deepEqual([range(facing(null, 1, 0)), facing(null, 1, 0).open], [[9, 9], [a.name]]);
		assert.deepEqual(facing("right", 1, 0).open, []);
		// Whether a bond both have gets it twice, the game's words leave open.
		const same = own(second, "core0", none);
		assert.deepEqual(range(by([a, same], { field: [on(a, 0, 0), on(same, 1, 0)], bench: [] })), [9, 18]);
		// Who does as the one in front does, gives to that one too.
		const copy = own(third, "core2", { known: [], open: true, copies: true });
		const chain = by([a, b, copy], { field: [on(copy, -1, 0), on(a, 0, 0), on(b, 1, 0)], bench: [] }, [
			...both,
			["core2", 5],
		]);
		assert.deepEqual([...chain.bonds].map(([bond, one]) => [bond, range(one)]).toSorted(), [
			["core0", [18, 18]],
			["core1", [9, 9]],
			["core2", [9, 9]],
		]);
	});
	it("raises limits in battle, and counts rows and who waits", () => {
		const fights = own(first, "core0", { known: [{ bonds: "own", least: 0, most: 10, in: "battle" }], open: false });
		const raise = (part: {
			whose: "front" | "around" | "sharing";
			add?: number;
			factor?: number;
			bonds?: string[];
		}) => own(second, "core0", { known: [], open: true, raises: [{ add: 0, factor: 0, ...part }] });
		const most = (one: Operator, col: number, row: number) =>
			by([fights, one], { field: [on(fights, 0, 0), on(one, col, row)], bench: [] }).most;
		assert.equal(most(raise({ whose: "sharing", add: 7 }), 5, 3), 17);
		assert.deepEqual(
			[most(raise({ whose: "around", factor: 0.3 }), 1, 1), most(raise({ whose: "around", factor: 0.3 }), 2, 1)],
			[13, 10],
		);
		assert.deepEqual(
			[most(raise({ whose: "front", factor: 0.5 }), -1, 0), most(raise({ whose: "front", factor: 0.5 }), 1, 0)],
			[15, 10],
		);
		assert.equal(most(raise({ whose: "front", factor: 0.5, bonds: ["core7"] }), -1, 0), 10);
		const each = (of: "row" | "bench") =>
			own(third, "core0", {
				known: [{ bonds: "own", least: 0, most: 16, in: "rest", each: { of, many: 2, certain: true } }],
				open: false,
			});
		const [row, waits] = [each("row"), each("bench")];
		const idle = own(second, "core0", none);
		const placed = { field: [on(row, 0, 0), on(idle, 3, 0)], bench: [idle.id, null] };
		assert.deepEqual(range(by([row, idle], placed)), [4, 4]);
		assert.deepEqual(range(by([waits, idle], { ...placed, field: [on(waits, 0, 0), on(idle, 3, 1)] })), [2, 4]);
	});
	it("adds to each time the one in front adds, until their limit", () => {
		const fight = (most: number, step: number, elite = most, times = step): Operator =>
			own(
				first,
				"core0",
				{ known: [{ bonds: "own", least: 0, most, in: "battle", step }], open: false },
				{ known: [{ bonds: "own", least: 0, most: elite, in: "battle", step: times }], open: false },
			);
		const echoes = own(third, "core5", { known: [], open: true, echo: 1 }, { known: [], open: true, echo: 2 });
		const raise = own(second, "core0", {
			known: [],
			open: true,
			raises: [{ whose: "sharing", add: 7, factor: 0 }],
		});
		const behind = (one: Operator, ...others: Placed["field"]) =>
			by([one, echoes, raise], { field: [on(echoes, 0, 0), on(one, 1, 0), ...others], bench: [] });
		// Nine times one, and one more each time.
		const nine = behind(fight(9, 1));
		assert.deepEqual([range(nine), nine.open], [[0, 18], []]);
		assert.deepEqual(
			nine.bonds.get("core0")!.from.map(({ name, most }) => [name, most]),
			[
				[third.name, 9],
				[first.name, 9],
			],
		);
		// Three times four; a limit raised to nineteen is reached the fifth time.
		assert.equal(behind(fight(12, 4)).most, 15);
		assert.equal(behind(fight(12, 4), on(raise, 5, 3)).most, 19 + 5);
		// An elite one of its own adds two; the elite one in front adds more at a time, not more often.
		const hand = [first, third].map(({ id }) => ({ operator: id, count: 3 }));
		const [strong, both] = [fight(9, 1, 18, 2), { field: [on(echoes, 0, 0), on(first, 1, 0)], bench: [] }];
		assert.equal(by([strong, echoes], both, undefined, hand).most, 18 + 18);
		// Nobody in front, or one who adds nothing in battle: nothing. A stranger there is named.
		assert.equal(by([echoes, strong], { field: [on(echoes, 0, 0, "left"), on(strong, 1, 0)], bench: [] }).most, 9);
		const stranger = by([echoes, strong], { field: [on(echoes, 0, 0), on(null, 1, 0), on(strong, 3, 0)], bench: [] });
		assert.deepEqual([stranger.most, stranger.open], [9, [third.name]]);
		// What another hands to the one in front counts as theirs, and so does what they give on.
		const hands = own(second, "core6", {
			known: [{ bonds: "own", least: 0, most: 7, in: "battle", step: 1, to: "front", handed: true }],
			open: true,
		});
		const idle = own(first, "core0", none);
		const handed = by([echoes, hands, idle], {
			field: [on(echoes, 0, 0), on(idle, 1, 0), on(hands, 1, 1, "down")],
			bench: [],
		});
		assert.equal(handed.most, 14);
	});
	it("gives each member of a bond a limit of their own", () => {
		const all: Gains = {
			known: [
				{ bonds: ["core0"], least: 0, most: 40, in: "battle", step: 4, to: "members", of: "core0", handed: true },
			],
			open: false,
		};
		const wolf = own(first, "core0", { known: [], open: false }, all);
		const mate = own(second, "core0", none);
		const hand = [
			{ operator: wolf.id, count: 3 },
			{ operator: mate.id, count: 1 },
		];
		const other = own(third, "core5", { known: [], open: true, echo: 1 });
		const field = [on(wolf, 0, 0), on(mate, 1, 0)];
		const people = [wolf, mate, other];
		const of = (more: Placed["field"], bench: Placed["bench"] = []) =>
			by(people, { field: [...more], bench }, undefined, hand);
		assert.deepEqual([range(of(field)), of(field).open], [[0, 80], []]);
		assert.equal(of([field[0]!], [mate.id]).most, 40);
		// By the hand alone as well: it hangs on no place.
		const byHand = expectedOf(seat(hand, [["core0", 10]]), world(...people))!;
		assert.deepEqual([range(byHand), byHand.open], [[0, 80], []]);
		// Who echoes the one in front does so for what was handed to them: ten times.
		assert.equal(of([on(other, 0, 1), on(mate, 1, 1), field[0]!]).most, 80 + 10);
	});
	it("counts who is swallowed, and an elite one as what it is", () => {
		const effect = "战斗开始时依次吞噬身前一格干员造成伤害，并叠加等于被吞噬者等阶的盟约层数";
		const sea = { ...BONDS[0]!, effect };
		const [a, b] = [own(first, "core0", none), { ...own(second, "core1", none), tier: 4 }];
		const { operators, bonds } = world(a, b);
		const held = [a, b].map(({ id }) => ({ operator: id, count: 1 }));
		const placed = { field: [on(a, 0, 0), on(b, 1, 0)], bench: [] };
		const swallowed = expectedOf(
			seat(held, [["core0", 3]]),
			{ operators, bonds: new Map([...bonds, ["core0", sea]]) },
			placed,
		)!;
		assert.deepEqual([range(swallowed), swallowed.open], [[4, 4], []]);
		const strong = own(first, "core0", fixed("own", 3), fixed("own", 6));
		const of = (count: number, field: Placed["field"]) =>
			range(by([strong], { field, bench: [] }, undefined, [{ operator: strong.id, count }]));
		assert.deepEqual(
			[of(1, [on(strong, 0, 0)]), of(3, [on(strong, 0, 0)])],
			[
				[3, 3],
				[6, 6],
			],
		);
		// One elite and one ordinary: which is which, nothing shows.
		assert.deepEqual(of(4, [on(strong, 0, 0), on(strong, 1, 0)]), [6, 12]);
	});
});

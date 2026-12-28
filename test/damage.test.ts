// What a board does to the leader: how it is asked about, and what the calculator's process answers.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EpochMs, PersonId } from "@earendil-works/pi-roam/v1";
import type { DamageAsk, Match, Placed, Seat } from "../contract.ts";
import bonds from "../dps/data/generated/bonds.json" with { type: "json" };
import operators from "../dps/data/generated/operators.json" with { type: "json" };
import { damageOf } from "../dps/worker.ts";
import { boardOf } from "../rules/board.ts";
import { hittingOf, USUAL } from "../rules/damage.ts";
import type { Bond, Operator, Season } from "../season.ts";
import { BONDS, OPERATORS, SEASON } from "./world.ts";

const ANN = "ann" as PersonId;
const id = (name: string) => OPERATORS.find((one) => one.name === name)!.id;
type Faces = Placed["field"][number]["faces"];
const at = (name: string | null, col: number, row: number, faces: Faces = "right") => ({
	operator: name === null ? null : id(name),
	col,
	row,
	faces,
});

/** Ann's board as it is asked about. */
function hitting(
	field: Placed["field"],
	{
		hand = [],
		active = [],
		season = SEASON,
		leader = "boss_0",
	}: {
		readonly hand?: Seat["hand"];
		readonly active?: readonly (readonly [string, number])[];
		readonly season?: Season;
		readonly leader?: string | null;
	} = {},
) {
	const seat: Seat = {
		person: ANN,
		name: "Ann",
		hand,
		now: {
			round: 3,
			life: 20,
			funds: 4,
			level: 2,
			upgrade: 6,
			cards: [],
			bonds: [
				...active.map(([bond, count]) => ({ bond, active: true, count })),
				{ bond: "core9", active: false, count: 9 },
			],
		},
		at: 0 as EpochMs,
	};
	const match: Match = {
		id: "m1",
		at: 0 as EpochMs,
		brief: { off: [], mode: "mode_hard", alone: false, leader, foes: [] },
		seats: [seat],
	};
	const board = boardOf(season, match, ANN, [{ person: ANN, match: "m1", placed: { field, bench: [] } }])!;
	return hittingOf(board, USUAL);
}

describe("a board, as it is asked about", () => {
	it("has everyone who is known, as ordinary, elite, or both where that isn't sure", () => {
		const found = hitting([at("甲1", 0, 0), at("乙2", 1, 0), at("丙3", 2, 0), at(null, 3, 0)], {
			hand: [
				{ operator: id("甲1"), count: 2 },
				{ operator: id("乙2"), count: 3 },
			],
		})!;
		assert.deepEqual(
			found.hitters.map(({ operator, elites }) => [operator.name, ...elites]),
			[
				["甲1", false],
				["乙2", true],
				["丙3", false, true],
			],
		);
		assert.equal(found.unknown, 1);
		assert.deepEqual(
			found.hitters.map(({ ask }) => ask.map((i) => found.ask.pieces[i]!.elite)),
			[[false], [true], [false, true]],
		);
	});
	it("asks once about two of a kind, and only about bonds that are active", () => {
		const hand = [{ operator: id("甲1"), count: 2 }];
		const found = hitting([at("甲1", 0, 0), at("甲1", 2, 0)], { hand, active: [["core0", 12]] })!;
		assert.equal(found.ask.pieces.length, 1);
		assert.deepEqual(
			found.hitters.map(({ ask }) => ask),
			[[0], [0]],
		);
		// Active, so it has the three it takes, though one kind of them was seen.
		assert.deepEqual(found.ask.bonds, [{ bond: "core0", layers: 12, members: 3 }]);
	});
	it("knows who stands beside a 灵巧 operator, all around once it has the layers", () => {
		const nimble: Bond = { ...BONDS[0]!, id: "skillfulShip", name: "灵巧", layerSteps: [40] };
		const season: Season = {
			...SEASON,
			bonds: [...BONDS, nimble],
			operators: OPERATORS.map((one) => (one.name === "甲1" ? { ...one, bonds: ["skillfulShip"] } : one)),
		};
		const hand = ["甲1", "乙1", "丙1", "甲2"].map((name) => ({ operator: id(name), count: 1 }));
		const field = [at("甲1", 0, 0), at("乙1", 1, 0), at("丙1", 1, 1), at("甲2", 2, 0)];
		const near = (layers: number) =>
			hitting(field, { hand, season, active: [["skillfulShip", layers]] })!.ask.pieces.map(({ isNear }) => isNear);
		assert.deepEqual(near(39), [false, true, false, false]);
		assert.deepEqual(near(40), [false, true, true, false]);
	});
	it("tells whom one swallows, and leaves it open where two want the same", () => {
		const deep: Bond = {
			...BONDS[0]!,
			id: "egirShip",
			effect: "【阿戈尔】干员吞噬身前一格干员，叠加等于被吞噬者等阶的盟约层数",
		};
		const season: Season = {
			...SEASON,
			bonds: [...BONDS, deep],
			operators: OPERATORS.map((one) => (/[甲]/.test(one.name) ? { ...one, bonds: ["egirShip"] } : one)),
		};
		const hand = OPERATORS.map((one) => ({ operator: one.id, count: 1 }));
		const active = [["egirShip", 5]] as const;
		const one = hitting([at("甲1", 0, 0), at("丙3", 1, 0)], { hand, season, active })!;
		assert.deepEqual(one.ask.pieces, [
			{ operator: id("甲1"), elite: false, isNear: false, eats: { operator: id("丙3"), elite: false } },
		]);
		assert.deepEqual(
			one.hitters.map(({ isEaten }) => isEaten),
			[false, true],
		);
		assert.equal(one.isOpen, false);
		const two = hitting([at("甲1", 0, 0), at("丙3", 1, 0), at("甲2", 2, 0, "left")], { hand, season, active })!;
		assert.equal(two.isOpen, true);
		assert.ok(two.hitters.every(({ isEaten }) => !isEaten));
		assert.ok(two.ask.pieces.every(({ eats }) => eats === null));
	});
	it("is nothing without a leader, or with nobody known", () => {
		assert.equal(hitting([at("甲1", 0, 0)], { leader: null }), undefined);
		assert.equal(hitting([at(null, 0, 0)]), undefined);
	});
});

/** A season of the calculator's own numbers, so that nothing in it has changed. */
const NAMES = ["灰喉", "幽灵鲨", "陨星", "阿米娅", "维什戴尔"];
const REAL: Season = {
	...SEASON,
	bonds: bonds.map(
		(bond): Bond => ({ ...BONDS[0]!, id: bond.bondId, name: bond.name, steps: [bond.activeCount], grows: [] }),
	),
	operators: operators
		.filter(({ name }) => NAMES.includes(name))
		.map(
			(one): Operator => ({
				...OPERATORS[0]!,
				id: one.name === "阿米娅" ? "char_002_amiya" : one.charId,
				name: one.name,
				tier: one.shopLevel,
				bonds: one.bondIds,
				trait: (one.tiers.a.chessDesc ?? "").replace(/<(?:[@$][^<>]*|\/[a-z]*)>/gi, ""),
				elite: (one.tiers.b.chessDesc ?? "").replace(/<(?:[@$][^<>]*|\/[a-z]*)>/gi, ""),
				own: "diy" in one,
			}),
		),
};
const real = (name: string) => REAL.operators.find((one) => one.name === name)!.id;
const ASK: DamageAsk = {
	leader: "boss_7",
	mode: "mode_multi_abyss",
	...USUAL,
	bonds: [{ bond: "preciShip", layers: 20, members: 3 }],
	pieces: [{ operator: real("灰喉"), elite: false, isNear: false, eats: null }],
};

describe("the calculator", () => {
	it("tells what comes out by hand", () => {
		const { target, pieces } = damageOf(REAL, ASK);
		assert.deepEqual(target, { name: "“萨米的意志”", def: 500, res: 35 });
		const usual = pieces[0]!.skills.find(({ isUsual }) => isUsual)!;
		// (391.52 + 23) × 1.1 × (1 + 34 % + 15 %) = 679.4; before the skill 611.0, less 70 % of the armour.
		assert.equal(usual.attack, 679);
		assert.equal(usual.from, "392 · 潜能 +23 · 练度 ×1.1 · 精准 +34% · 技能 +15%");
		assert.equal(usual.before, Math.round((611.005 - 350) / (28 / 30)));
		assert.ok(usual.during! > usual.before && usual.average > usual.before && usual.average < usual.during!);
	});
	it("adds the attack of whom one swallowed", () => {
		const shark = { operator: real("幽灵鲨"), elite: false, isNear: false };
		const { pieces } = damageOf(REAL, {
			...ASK,
			bonds: [{ bond: "egirShip", layers: 10, members: 3 }],
			pieces: [
				{ ...shark, eats: null },
				{ ...shark, eats: { operator: real("陨星"), elite: true } },
			],
		});
		const [without, having] = pieces.map(({ skills }) => skills.find(({ isUsual }) => isUsual)!);
		assert.match(having!.from, /阿戈尔 \+\d+$/);
		assert.ok(having!.attack > without!.attack && having!.during! > without!.during!);
		assert.ok(without!.notes.every((note) => !note.includes("egirShip")));
	});
	it("knows the one with more than one form, and a player's own", () => {
		const { pieces } = damageOf(REAL, {
			...ASK,
			pieces: ["阿米娅", "维什戴尔"].map((name) => ({ ...ASK.pieces[0]!, operator: real(name) })),
		});
		assert.ok(pieces.every(({ skills }) => skills.length > 0));
	});
	it("tells nothing of who was changed since, or of a leader it doesn't know", () => {
		const changed = (part: Partial<Operator>): Season => ({
			...REAL,
			operators: REAL.operators.map((one) => (one.name === "灰喉" ? { ...one, ...part } : one)),
		});
		for (const part of [{ trait: "别的特质" }, { tier: 2 }, { bonds: ["yanShip"] }])
			assert.deepEqual(damageOf(changed(part), ASK).pieces[0]!.skills, []);
		const grown = REAL.bonds.map((bond) =>
			bond.id === "preciShip"
				? { ...bond, grows: [{ base: 0.123, perLayer: 0, max: 0, percent: true, digits: 0 }] }
				: bond,
		);
		assert.deepEqual(damageOf({ ...REAL, bonds: grown }, ASK).pieces[0]!.skills, []);
		assert.deepEqual(damageOf(REAL, { ...ASK, leader: "boss_none" }), { target: null, pieces: [] });
		assert.deepEqual(damageOf(REAL, { ...ASK, mode: "mode_none" }), { target: null, pieces: [] });
	});
});

// Battles: read from pages drawn from the made-up season, and what of them is told.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Battle } from "../contract.ts";
import { readBattle, type SeenBattle } from "../read/battle.ts";
import { plainFrame } from "../read/frame.ts";
import { looksOf } from "../read/looks.ts";
import { Reader } from "../read/reader.ts";
import { matchLine } from "../read/shop.ts";
import { type Fight, fought, leftOf } from "../rules/battle.ts";
import { LOOKS } from "./looks.ts";
import { battlePage, briefingPage, choosingPage, Page, shopPage } from "./screens.ts";
import { OPERATORS, SEASON } from "./world.ts";

const looks = looksOf(LOOKS, SEASON);
const card = (n: number) => ({ operator: OPERATORS[n]!.id, price: 2 });
const STRIP = [
	{ bond: "core2", active: true, layers: 48 },
	{ bond: "core0", active: false, layers: 6 },
];
const frameAt = (unit: number) => ({ unit, right: 0, bottom: 0, top: 0 });

describe("a battle on the screen", () => {
	it("tells who is down, the life and the layers, in each look and at any setting", () => {
		const others = { bond: "other1", active: true, layers: 343 };
		for (const [colours, strip] of [
			["blue", [...STRIP, others]],
			["green", [...STRIP, others]],
			// Drawn here as bright as its sign, which more digits would run into.
			["white", STRIP],
		] as const)
			for (const size of [1, 0.9]) {
				const seen = readBattle(
					battlePage({ down: 3, of: 34, round: 7, life: 24, strip, colours, size }),
					looks,
					frameAt(size),
				);
				assert.deepEqual(
					seen,
					{ down: 3, of: 34, round: 7, life: 24, leader: undefined, isLeaders: false, strip },
					`${colours} at ${size}`,
				);
			}
	});
	it("tells a leader's life, where the page says no round", () => {
		for (const leader of [100, 63, 4, 0]) {
			const seen = readBattle(battlePage({ down: 8, of: 55, life: 98, strip: STRIP, leader }), looks, frameAt(1))!;
			assert.deepEqual([seen.down, seen.of, seen.round, seen.life], [8, 55, undefined, 98]);
			assert.ok(Math.abs(seen.leader! - leader) <= 1, `${seen.leader} for ${leader}`);
		}
	});
	it("takes nothing but the life from somebody else's board", () => {
		const seen = readBattle(
			battlePage({ down: 3, of: 8, life: 24, strip: STRIP, isOthers: true }),
			looks,
			frameAt(1),
		)!;
		assert.deepEqual([seen.down, seen.of, seen.life, seen.strip], [undefined, undefined, 24, []]);
	});
	it("is seen after a shop, and is no other page", () => {
		const shop = shopPage({ cards: [card(0), card(1), card(2)], strip: STRIP });
		const reader = new Reader(looks);
		assert.equal(reader.read(battlePage({ down: 1, of: 9 }), 0).kind, "nothing");
		assert.equal(reader.read(shop, 300).kind, "shop");
		assert.equal(reader.read(battlePage({ down: 1, of: 9 }), 600).kind, "battle");
		for (const page of [new Page(), shop, briefingPage({ off: ["core1"] }), choosingPage({ strip: STRIP })])
			assert.equal(readBattle(page, looks, plainFrame(page, looks)), undefined);
	});
	it("tells the layers of a round with its own shop, not with the one before", () => {
		const reader = new Reader(looks);
		const page = (round: number, layers: number, first: number) =>
			shopPage({
				cards: [card(first), card(first + 1), card(first + 2)],
				round,
				strip: [{ bond: "core2", active: true, layers }],
			});
		const seen = [page(3, 10, 0), page(3, 10, 0), page(4, 25, 4), page(4, 25, 4)].map((one, i) =>
			reader.read(one, i * 300),
		);
		assert.deepEqual(
			seen.map((one) => one.kind === "shop" && [one.shop.round, one.strip[0]!.layers]),
			[
				[3, 10],
				[3, 10],
				[3, 10],
				[4, 25],
			],
		);
	});
	it("knows the round the game writes as question marks", () => {
		const page = shopPage({ cards: [card(0)], round: 7 });
		const middle = page.width / 2;
		page.box(middle - 240, 30, 60, 40, [90, 240, 250]);
		for (const x of [middle - 222, middle - 208]) {
			page.box(x, 38, 10, 3, [10, 20, 24]);
			page.box(x + 7, 38, 3, 8, [10, 20, 24]);
			page.box(x + 3, 46, 6, 3, [10, 20, 24]);
			page.box(x + 3, 46, 3, 7, [10, 20, 24]);
			page.box(x + 3, 56, 3, 3, [10, 20, 24]);
		}
		assert.equal(matchLine(page, frameAt(1)).round, 15);
		assert.equal(matchLine(shopPage({ cards: [card(0)], round: 11 }), frameAt(1)).round, 11);
	});
});

describe("what is told of a battle", () => {
	const seen = (part: Partial<SeenBattle> = {}): SeenBattle => ({
		down: 0,
		of: 20,
		round: 4,
		life: 24,
		leader: undefined,
		isLeaders: false,
		strip: [{ bond: "a", active: true, layers: 10 }],
		...part,
	});
	/** Looks every 600 ms, and what they had told. */
	function watch(looks: readonly SeenBattle[], start?: Fight, from = 0) {
		let fight = start;
		const told: Battle[] = [];
		looks.forEach((one, i) => {
			const next = fought(fight, one, from + i * 600);
			fight = next.fight;
			if (next.tell !== undefined) told.push(next.tell);
		});
		return { fight, told };
	}
	it("counts a number once two looks agree", () => {
		const { told } = watch([seen(), seen(), seen({ life: 2 }), seen(), seen({ life: 23 }), seen({ life: 23 })]);
		assert.deepEqual(
			told.map(({ life, of, down }) => [life, of, down]),
			[
				[24, 20, 0],
				[23, 20, 0],
			],
		);
	});
	it("follows layers that rise with every look, and none that seem to for a moment", () => {
		const at = (layers: number) => seen({ strip: [{ bond: "a", active: true, layers }] });
		const counts = (looks: readonly SeenBattle[]) => watch(looks).told.map(({ bonds }) => bonds[0]?.count);
		assert.deepEqual(counts([at(10), at(10), at(12), at(15), at(19)]), [10, 12, 15]);
		assert.deepEqual(counts([at(10), at(10), at(99), at(10), at(10)]), [10]);
	});
	it("tells who is down now and then, and the rest once it is over", () => {
		const looks = Array.from({ length: 12 }, (_, i) => seen({ down: i }));
		const { fight, told } = watch([seen(), ...looks]);
		assert.ok(told.length <= 4, `${told.length} times`);
		assert.equal(leftOf(fight)?.down, 10);
		assert.equal(leftOf(watch([seen(), seen()]).fight), undefined);
	});
	it("begins anew with another round, or after a while", () => {
		const { fight } = watch([seen(), seen(), seen()], undefined, 0);
		const next = watch([seen({ round: 5 }), seen({ round: 5 }), seen({ round: 5 })], fight, 40_000);
		assert.deepEqual([next.told.at(-1)!.round, next.told.at(-1)!.since], [5, 1]);
		assert.equal(watch([seen(), seen()], fight, 90_000).told[0]!.since, 1);
	});
});

// Reading the screen, on pages drawn from the made-up season.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readBriefing } from "../read/briefing.ts";
import { plainFrame } from "../read/frame.ts";
import { looksOf } from "../read/looks.ts";
import { Reader } from "../read/reader.ts";
import { readShop } from "../read/shop.ts";
import { readStrip } from "../read/strip.ts";
import { briefOf } from "../rules/brief.ts";
import { LOOKS } from "./looks.ts";
import { briefingPage, choosingPage, Page, STANDARD, shopPage } from "./screens.ts";
import { BONDS, OPERATORS, SEASON } from "./world.ts";

const looks = looksOf(LOOKS, SEASON);
const id = (name: string) => OPERATORS.find((one) => one.name === name)!.id;
const card = (name: string, price = 2) => ({ operator: id(name), price });
const OFF = ["core1", "core3", "core5", "core7", "core9", "other0", "other3"];

describe("a briefing", () => {
	it("tells what is left out, the leader, the foes and the mode", () => {
		const seen = readBriefing(briefingPage({ off: OFF, leader: "enemy_1", foes: ["FOE1", "FOE0"] }), looks);
		assert.ok(seen);
		assert.deepEqual(
			seen.bonds
				.filter(({ lit }) => !lit)
				.map((one) => one.id)
				.toSorted(),
			OFF.toSorted(),
		);
		assert.equal(seen.bonds.length, BONDS.length);
		assert.deepEqual(briefOf(SEASON, seen), {
			off: OFF,
			mode: "mode_hard",
			alone: false,
			leader: "boss_1",
			foes: ["FOE1", "FOE0"],
		});
	});
	it("knows a mode with fewer bonds by its colour, and is none while part of it is out of sight", () => {
		const shown = BONDS.map((bond) => bond.id).filter((one) => one !== "other4" && one !== "other5");
		const standard = readBriefing(briefingPage({ off: ["other1"], shown, colour: STANDARD }), looks)!;
		assert.equal(briefOf(SEASON, standard)?.mode, "mode_standard");
		assert.deepEqual(briefOf(SEASON, standard)?.off, ["other1"]);
		const part = readBriefing(briefingPage({ off: [], shown: shown.slice(0, 11) }), looks)!;
		assert.equal(briefOf(SEASON, part), undefined);
	});
	it("is not seen on other pages", () => {
		assert.equal(readBriefing(new Page(), looks), undefined);
		assert.equal(readBriefing(shopPage({ cards: [card("甲1"), card("乙1"), card("丙1")] }), looks), undefined);
	});
});

describe("a shop", () => {
	it("tells its cards, prices and numbers", () => {
		for (const size of [1, 0.94]) {
			const page = shopPage({
				cards: [card("甲2", 3), card("丙1"), { price: 1 }, card("乙2", 3), {}],
				level: 2,
				upgrade: 12,
				funds: 17,
				round: 8,
				life: 23,
				size,
			});
			const shop = readShop(page, looks, plainFrame(page, looks));
			assert.ok(shop, `at ${size}`);
			assert.deepEqual(
				shop.cards.map(({ operator, price }) => [operator, price]),
				[
					[id("甲2"), 3],
					[id("丙1"), 2],
					[null, 1],
					[id("乙2"), 3],
					[null, undefined],
				],
			);
			const { level, upgrade, funds, round, life } = shop;
			assert.deepEqual(
				{ level, upgrade, funds, round, life },
				{ level: 2, upgrade: 12, funds: 17, round: 8, life: 23 },
			);
		}
	});
	it("tells its level in every look of the shop", () => {
		for (const slanted of [false, true])
			for (const level of [1, 2, 3, 4, 5, 6]) {
				const page = shopPage({ cards: [card("甲1"), card("乙1"), card("丙1")], level, upgrade: 7, slanted });
				const shop = readShop(page, looks, plainFrame(page, looks));
				assert.deepEqual([shop?.level, shop?.upgrade], [level, 7], `level ${level}, slanted: ${slanted}`);
			}
	});
	it("tells whom a stand-in stands for by the bonds its card names", () => {
		const stands = (...bonds: string[]) => ({ operator: "char_999_stand", price: 3, bonds });
		const page = shopPage({
			cards: [stands("core4", "other4"), stands("core8"), stands("other2"), stands(), card("甲1")],
		});
		const shop = readShop(page, looks, plainFrame(page, looks))!;
		// 丙3's other bond is left out of the match; without its core bond it wouldn't be in it.
		assert.deepEqual(
			shop.cards.slice(0, 4).map(({ operator }) => operator),
			[id("乙2"), id("丙3"), null, null],
		);
	});
	it("tells the player's layers, and which bonds are active", () => {
		const strip = [
			{ bond: "core2", active: true, layers: 48 },
			{ bond: "other1", active: true, layers: 105 },
			{ bond: "other4", active: true },
			{ bond: "core0", active: false, layers: 6 },
		];
		const page = shopPage({ cards: [card("甲1"), card("乙1"), card("丙1")], strip });
		assert.deepEqual(
			readStrip(page, looks, plainFrame(page, looks)),
			strip.map((one) => ({ layers: undefined, ...one })),
		);
	});
	it("tells the bonds in each of the game's looks", () => {
		const strip = [
			{ bond: "core2", active: true, layers: 48 },
			{ bond: "other4", active: true },
			{ bond: "core0", active: false, layers: 6 },
			{ bond: "other1", active: false, layers: 0 },
		];
		for (const colours of ["blue", "green", "white"] as const) {
			const page = shopPage({ cards: [card("甲1"), card("乙1"), card("丙1")], strip, colours });
			assert.deepEqual(
				readStrip(page, looks, plainFrame(page, looks)),
				strip.map((one) => ({ layers: undefined, ...one })),
				colours,
			);
		}
	});
	it("takes some of the bonds for all of them never", () => {
		const strip = ["core2", "other1", "other4", "core0"].map((bond) => ({ bond, active: false, layers: 1 }));
		const page = shopPage({ cards: [card("甲1"), card("乙1"), card("丙1")], strip });
		// Something lies over the first: the two in the middle would make a row of their own.
		page.box(page.width / 2 - 180 - 34, 98, 68, 68, [120, 120, 120]);
		assert.deepEqual(readStrip(page, looks, plainFrame(page, looks)), []);
	});
	it("is not seen on other pages", () => {
		for (const page of [new Page(), briefingPage({ off: OFF }), choosingPage({})])
			assert.equal(readShop(page, looks, plainFrame(page, looks)), undefined);
	});
});

/** Looks at the screen, some time apart. */
function clock() {
	let now = 0;
	return () => {
		now += 300;
		return now;
	};
}

describe("the board while a choice is open", () => {
	const strip = [
		{ bond: "other4", active: true },
		{ bond: "core2", active: false, layers: 0 },
		{ bond: "core0", active: false, layers: 1 },
	];
	const line = { round: 3, life: 29, funds: 6, strip: strip.map((one) => ({ layers: undefined, ...one })) };
	it("tells the round, the life, the funds and the bonds, at any setting and in a window", () => {
		for (const size of [1, 0.9]) {
			const page = choosingPage({ round: 3, life: 29, funds: 6, strip, size });
			for (const shown of [page, page.framed({ top: 38 })]) {
				const seen = new Reader(looks).read(shown, 0);
				assert.equal(seen.kind, "choosing");
				if (seen.kind === "choosing") assert.deepEqual(seen.line, line);
			}
		}
	});
	it("is seen after a shop too, and is no other page", () => {
		const reader = new Reader(looks);
		assert.equal(reader.read(shopPage({ cards: [card("甲1"), card("乙1"), card("丙1")] }), 0).kind, "shop");
		assert.equal(reader.read(new Page(), 300).kind, "nothing");
		assert.equal(reader.read(choosingPage({ strip }), 600).kind, "choosing");
	});
});

describe("the reader", () => {
	const shelf = [card("甲1"), card("乙1"), card("丙1"), { price: 1 }];
	it("finds the game among a window's bars, and remembers where", () => {
		const page = shopPage({ cards: shelf, round: 5 }).framed({ top: 34, right: 52 });
		const reader = new Reader(looks);
		assert.equal(reader.read(page, 0).kind, "nothing");
		const seen = reader.read(page, 5_000);
		assert.equal(seen.kind, "shop");
		assert.equal(seen.kind === "shop" && seen.shop.round, 5);
		const again = new Reader(looks, reader.frames).read(page, 0);
		assert.equal(again.kind, "shop");
	});
	it("tells what was bought, and nothing for a card that is only covered or for a refresh", () => {
		const reader = new Reader(looks);
		const next = clock();
		const twice = (page: Page) =>
			[1, 2].flatMap(() => {
				const seen = reader.read(page, next());
				return seen.kind === "shop" ? seen.bought : [seen.kind];
			});
		assert.deepEqual(twice(shopPage({ cards: shelf, funds: 4 })), []);
		const without = [shelf[0]!, {}, shelf[2]!, shelf[3]!];
		assert.deepEqual(twice(shopPage({ cards: without, funds: 4 })), [], "covered");
		assert.deepEqual(twice(shopPage({ cards: shelf, funds: 4 })), []);
		assert.deepEqual(twice(shopPage({ cards: without, funds: 2 })), [id("乙1")]);
		assert.deepEqual(twice(shopPage({ cards: [card("丙1"), card("甲1"), card("甲1"), {}], funds: 6 })), []);
		assert.deepEqual(twice(shopPage({ cards: [card("丙1"), {}, {}, {}], funds: 2 })), [id("甲1"), id("甲1")]);
	});
	it("misses no purchase of a quick player, and counts none twice", () => {
		const reader = new Reader(looks);
		const next = clock();
		const once = (page: Page) => {
			const seen = reader.read(page, next());
			return seen.kind === "shop" ? seen.bought : seen.kind;
		};
		// Cards just refreshed, bought at first sight, and refreshed again.
		assert.deepEqual(once(shopPage({ cards: shelf, funds: 6 })), []);
		const without = [{}, shelf[1]!, {}, shelf[3]!];
		assert.deepEqual(once(shopPage({ cards: without, funds: 2 })), [id("甲1"), id("丙1")]);
		assert.deepEqual(once(shopPage({ cards: without, funds: 2 })), []);
		assert.deepEqual(once(shopPage({ cards: without, funds: 2 })), []);
		assert.deepEqual(once(shopPage({ cards: [card("甲2", 3), card("乙2", 3), card("丙2", 3), {}], funds: 1 })), []);
		// Half the cards are gone while they slide out: paid is the refresh, not they.
		assert.deepEqual(once(shopPage({ cards: [card("甲2", 3), {}, {}, {}], funds: 0 })), []);
	});
	it("tells a gift from a shop, and goes on after it", () => {
		const reader = new Reader(looks);
		const next = clock();
		const read = (page: Page) => reader.read(page, next());
		const before = shopPage({ cards: shelf, funds: 6 });
		read(before);
		read(before);
		const gift = read(shopPage({ cards: [card("甲2", 0), card("乙2", 0), card("丙2", 0), {}], funds: 4 }));
		assert.deepEqual(gift, { kind: "gift", offered: ["甲2", "乙2", "丙2"].map(id) });
		const after = shopPage({ cards: [{}, shelf[1]!, shelf[2]!, shelf[3]!], funds: 4 });
		read(after);
		const seen = read(after);
		assert.deepEqual(seen.kind === "shop" && seen.bought, [id("甲1")]);
	});
});

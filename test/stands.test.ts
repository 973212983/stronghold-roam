// Who stands on the board: found where the game draws them, known by how they looked when they were bought.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { plainFrame } from "../read/frame.ts";
import { looksOf } from "../read/looks.ts";
import { type KeptFaces, People } from "../read/people.ts";
import { Reader } from "../read/reader.ts";
import { readStanders } from "../read/standers.ts";
import { LOOKS } from "./looks.ts";
import { type Card, choosingPage, Page, type Stood, shopPage, withPeople } from "./screens.ts";
import { OPERATORS, SEASON } from "./world.ts";

const looks = looksOf(LOOKS, SEASON);
const id = (name: string) => OPERATORS.find((one) => one.name === name)!.id;
const nameOf = (operator: string | null) => OPERATORS.find((one) => one.id === operator)?.name ?? "?";
const SHELF = ["甲1", "乙1", "丙1", "丙2"] as const;
const shopWith = (sold: readonly string[], funds: number, people: readonly Stood[]) =>
	withPeople(
		shopPage({
			cards: SHELF.map(
				(name): Card => (sold.includes(name) ? {} : { operator: id(name), price: name === "丙2" ? 3 : 2 }),
			),
			funds,
		}),
		people,
	);
const at = (name: string, col: number, row: number, faces?: Stood["faces"]): Stood => ({
	operator: id(name),
	col,
	row,
	...(faces === undefined ? {} : { faces }),
});
const bench = (name: string, col: number) => at(name, col, -2);

/** Reads page after page, each for as long as it takes to be sure of it. */
function player(faces: KeptFaces = {}) {
	const reader = new Reader(looks, new Map(), faces);
	let now = 0;
	const show = (page: Page) => {
		let seen = reader.read(page, now);
		for (let i = 0; i < 4; i++) {
			now += 300;
			seen = reader.read(page, now);
		}
		const placed =
			seen.kind === "shop" || seen.kind === "board" || seen.kind === "choosing" ? seen.placed : undefined;
		return {
			kind: seen.kind,
			field: placed?.field.map(({ operator, col, row, faces }) => `${nameOf(operator)} ${col},${row} ${faces}`),
			bench: placed?.bench.map(nameOf),
		};
	};
	return { reader, show };
}

describe("the board", () => {
	it("has everyone where the game draws them, with their tier and where they face", () => {
		const page = withPeople(new Page(), [
			at("甲1", -2, 0, "right"),
			at("乙2", 1, 0, "left"),
			at("丙3", -1, 1, "up"),
			at("甲4", 2, 1, "down"),
			at("乙5", 0, 2),
			at("丙6", 3, 2, "left"),
			bench("甲2", 3),
			bench("甲3", -4),
		]);
		const found = readStanders(page, { unit: 1, right: 0, bottom: 0, top: 0 }, "shop");
		assert.deepEqual(
			found.map(({ tier, col, row, faces }) => [tier, col, row, faces ?? null]).toSorted(),
			[
				[1, -2, 0, "right"],
				[2, 1, 0, "left"],
				[2, 3, -2, null],
				[3, -1, 1, null],
				[3, -4, -2, null],
				[4, 2, 1, "down"],
				[5, 0, 2, null],
				[6, 3, 2, "left"],
			].toSorted(),
		);
	});
	it("is found in a window with a title bar, and on no other page", () => {
		const page = shopWith([], 9, [at("甲1", 0, 0, "right"), at("乙1", 1, 1, "left"), bench("丙1", 2)]).framed({
			top: 40,
			right: 6,
		});
		const frame = { unit: 1, right: 6, bottom: 0, top: 40 };
		assert.equal(readStanders(page, frame, "shop").length, 3);
		assert.ok(readStanders(page, frame, "board").length < 2);
		assert.equal(readStanders(shopWith([], 9, []), plainFrame(page, looks), "shop").length, 0);
	});
});

describe("who stands there", () => {
	it("is learned from what is bought, and known wherever they go", () => {
		const { reader, show } = player();
		assert.deepEqual(show(shopWith([], 9, [])).field, []);
		assert.deepEqual(show(shopWith(["甲1"], 7, [bench("甲1", 3)])).bench, ["甲1"]);
		assert.deepEqual(show(shopWith(["甲1", "乙1"], 5, [bench("乙1", 2), bench("甲1", 3)])).bench, ["乙1", "甲1"]);
		const moved = shopWith(["甲1", "乙1"], 5, [at("乙1", 0, 1, "left"), at("甲1", -1, 1, "right")]);
		assert.deepEqual(show(moved).field, ["甲1 -1,1 right", "乙1 0,1 left"]);
		// Also with the shop put away, and in the next match on another day.
		const two = [at("甲1", 1, 2, "down"), at("乙1", -1, 0, "right")];
		const alone = withPeople(new Page(), [...two, bench("丙2", 2)], true);
		assert.deepEqual(show(alone), { kind: "board", field: ["乙1 -1,0 right", "甲1 1,2 down"], bench: ["?"] });
		// Fewer than three signs may be anything.
		assert.equal(show(withPeople(new Page(), two, true)).kind, "nothing");
		const next = player(JSON.parse(JSON.stringify(reader.people.kept())) as KeptFaces);
		assert.deepEqual(next.show(moved).field, ["甲1 -1,1 right", "乙1 0,1 left"]);
	});
	it("is known in a smaller window too", () => {
		const { show } = player();
		show(shopWith([], 9, []));
		show(shopWith(["甲1"], 7, [bench("甲1", 3)]));
		const large = shopWith(["甲1"], 7, [at("甲1", 0, 1, "right"), at("丙3", 1, 1, "left"), bench("甲1", -3)]);
		const small = new Page(1642, 924);
		small.paste(large, { x: 0, y: 0, width: 1920, height: 1080 }, { x: 0, y: 0, width: 1642, height: 924 });
		const seen = show(small);
		assert.deepEqual([seen.field, seen.bench], [["甲1 0,1 right", "? 1,1 left"], ["甲1"]]);
	});
	it("is learned from nothing that leaves a doubt", () => {
		// Two of a tier at once: which is which?
		const two = player();
		two.show(shopWith([], 9, []));
		assert.deepEqual(two.show(shopWith(["甲1", "乙1"], 5, [bench("甲1", 2), bench("乙1", 3)])).bench, ["?", "?"]);
		// Somebody else came off the board in the same moment.
		const swapped = player();
		swapped.show(shopWith([], 9, [at("丙1", 0, 0, "right")]));
		assert.deepEqual(swapped.show(shopWith(["甲1"], 7, [bench("丙1", 3), at("甲1", 0, 0, "right")])).bench, ["?"]);
		assert.deepEqual([two.reader.people.learned, swapped.reader.people.learned], [0, 0]);
		// Of different tiers there is no doubt.
		const apart = player();
		apart.show(shopWith([], 9, []));
		assert.deepEqual(apart.show(shopWith(["甲1", "丙2"], 4, [bench("甲1", 2), bench("丙2", 3)])).bench, [
			"甲1",
			"丙2",
		]);
	});
	it("tells apart what it never saw bought, and finds one whose sign is covered", () => {
		const { show } = player();
		show(shopWith([], 9, []));
		show(shopWith(["甲1"], 7, [bench("甲1", 3)]));
		const page = shopWith(["甲1"], 7, [
			{ ...at("甲1", 1, 2, "left"), isCovered: true },
			at("丙3", 0, 0, "right"),
			{ tier: 3, col: 2, row: 0 },
		]);
		assert.deepEqual(show(page).field, ["? 0,0 right", "? 2,0 null", "甲1 1,2 left"]);
	});
	it("is known by look where a choice hides the signs, and nobody else is told of", () => {
		const { reader, show } = player();
		show(shopWith([], 9, []));
		show(shopWith(["甲1"], 7, [bench("甲1", 3)]));
		const people = [at("甲1", 1, 1, "right"), at("丙3", 2, 1, "right")];
		// What is known of this match's board stays.
		assert.deepEqual(show(choosingPage({ people })), { kind: "choosing", field: undefined, bench: undefined });
		const late = player(reader.people.kept());
		assert.deepEqual(late.show(choosingPage({ people })).field, ["甲1 1,1 right"]);
		assert.equal(player().show(choosingPage({ people })).field, undefined);
	});
	it("follows one to where they show their back", () => {
		const { reader, show } = player();
		show(shopWith([], 9, []));
		show(shopWith(["甲1"], 7, [bench("甲1", 3)]));
		show(shopWith(["甲1"], 7, []));
		assert.deepEqual(show(shopWith(["甲1"], 7, [at("甲1", 0, 0, "up")])).field, ["甲1 0,0 null"]);
		assert.equal(reader.people.learned, 2);
		// Somebody of the same tier is missing too: it may be either.
		const two = player(reader.people.kept());
		two.show(shopWith([], 9, [at("甲1", 0, 1, "right"), at("丙1", 1, 1, "right")]));
		assert.deepEqual(two.show(shopWith([], 9, [at("丙1", 0, 0, "up")])).field, ["? 0,0 null"]);
	});
	it("forgets nothing while something covers them for a moment", () => {
		const people = new People(looks.tiers);
		const frame = { unit: 1, right: 0, bottom: 0, top: 0 };
		assert.equal(people.see(new Page(), frame, "board", 0), undefined);
		assert.deepEqual(people.see(new Page(), frame, "shop", 300), undefined);
		assert.deepEqual(people.see(new Page(), frame, "shop", 600), { field: [], bench: [] });
	});
});

// What a player holds beside what their screen shows, how old it is, and where in the page they are.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EpochMs, PersonId } from "@earendil-works/pi-roam/v1";
import type { Match, Placed } from "../contract.ts";
import { placeRoute } from "../page/place.ts";
import { boardOf } from "../rules/board.ts";
import { isNearElite, isOld, minutesSince, unseenOf } from "../rules/held.ts";
import { SEASON } from "./world.ts";

const ANN = "ann" as PersonId;
const [one, two, three] = SEASON.operators.map(({ id }) => id) as [string, string, string];

describe("the cards noted as held", () => {
	const match: Match = {
		id: "m1",
		at: 0 as EpochMs,
		brief: { off: [], mode: "mode_hard", alone: false, leader: null, foes: [] },
		seats: [
			{
				person: ANN,
				name: "Ann",
				hand: [one, two, three].map((operator) => ({ operator, count: 2 })),
				now: null,
				at: 0 as EpochMs,
			},
		],
	};
	const unseen = (field: readonly (string | null)[], bench: readonly (string | null)[]) => {
		const placed: Placed = {
			field: field.map((operator, col) => ({ operator, col, row: 0, faces: null })),
			bench: [...bench],
		};
		return unseenOf(boardOf(SEASON, match, ANN, [{ person: ANN, match: "m1", placed }])!);
	};
	it("are missed when they stand nowhere", () => {
		assert.deepEqual(unseen([one], [three]), [two]);
		assert.deepEqual(unseen([one, two], [three]), []);
	});
	it("aren't asked about while somebody there isn't known, or nothing was seen", () => {
		assert.deepEqual(unseen([one, null], []), []);
		assert.deepEqual(unseen([one], [null]), []);
		assert.deepEqual(unseen([], []), []);
		assert.deepEqual(unseenOf(boardOf(SEASON, match, ANN)!), []);
		assert.deepEqual(unseenOf(boardOf(SEASON, match, undefined)!), []);
	});
	it("are one short of an elite operator at two, and at two more", () => {
		assert.deepEqual([0, 1, 2, 3, 4, 5].map(isNearElite), [false, false, true, false, false, true]);
	});
});

describe("how old something is", () => {
	it("is told in whole minutes, and old from the fifth on", () => {
		assert.deepEqual([minutesSince(0, 59_999), minutesSince(0, 60_000), minutesSince(9_000, 0)], [0, 1, 0]);
		assert.deepEqual([isOld(0, 299_999), isOld(0, 300_000)], [false, true]);
	});
});

describe("the page's address", () => {
	it("says which of the matches before is open, and nothing for the match itself", () => {
		for (const place of [{ kind: "match" }, { kind: "before" }, { kind: "played", match: "3f2a.018f-77" }] as const)
			assert.deepEqual(placeRoute.parse(placeRoute.format(place)), { value: place, inner: [] });
	});
	it("is no place otherwise", () => {
		assert.equal(placeRoute.parse(["elsewhere"]), undefined);
		assert.equal(placeRoute.parse(["before", "one", "two"]), undefined);
	});
});

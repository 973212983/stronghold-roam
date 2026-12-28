// What the reading page's words do to the matches: the same as on the squad's page, each word once.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { EpochMs, PersonId } from "@earendil-works/pi-roam/v1";
import type { Brief, Match, Now } from "../contract.ts";
import { FRESH, followed, type Memory, type Word } from "../rules/follow.ts";
import { isUnknown } from "../rules/match.ts";

const ann = { person: "ann" as PersonId, name: "Ann" };
const BRIEF: Brief = { off: ["a", "b"], mode: "m", alone: false, leader: "boss", foes: [] };
const shop = (part: Partial<Now>, bought: readonly string[] = []): Word => ({
	kind: "shop",
	bought,
	now: { round: 5, life: 20, funds: 8, level: 3, upgrade: 6, cards: ["x", "y", null], bonds: [], ...part },
});

function player() {
	let matches: readonly Match[] = [];
	let memory: Memory = FRESH;
	let clock = 1_800_000_000_000;
	let made = 0;
	return {
		tell(...words: readonly Word[]) {
			for (const word of words) {
				clock += 1_000;
				({ matches, memory } = followed(matches, memory, ann, word, clock as EpochMs, `match${++made}`));
			}
			return { matches, memory, seat: matches[0]?.seats[0] };
		},
	};
}

it("keeps a match by its briefing, and what is bought in it", () => {
	const { matches, seat } = player().tell(
		{ kind: "briefing", brief: BRIEF },
		shop({}),
		shop({ funds: 4 }, ["x", "x"]),
		// The briefing opened again in the middle of the match changes nothing.
		{ kind: "briefing", brief: BRIEF },
		shop({ funds: null, round: 6 }),
	);
	assert.equal(matches.length, 1);
	assert.deepEqual(matches[0]!.brief, BRIEF);
	assert.deepEqual(seat!.hand, [{ operator: "x", count: 2 }]);
	assert.deepEqual([seat!.now!.round, seat!.now!.funds], [6, 4]);
});

it("asks once which of three was taken", () => {
	const ann = player();
	const gift: Word = { kind: "gift", offered: ["p", "q", "r"] };
	assert.deepEqual(ann.tell({ kind: "briefing", brief: BRIEF }, shop({}), gift).memory.gift, ["p", "q", "r"]);
	const after = ann.tell({ kind: "took", operator: "q" }, gift);
	assert.equal(after.memory.gift, null);
	assert.deepEqual(after.seat!.hand, [{ operator: "q", count: 1 }]);
	// Said again, or of something nobody offered: nothing more.
	assert.deepEqual(ann.tell({ kind: "took", operator: "q" }).seat!.hand, [{ operator: "q", count: 1 }]);
	assert.deepEqual(ann.tell(shop({}), gift, { kind: "took", operator: "z" }).seat!.hand, after.seat!.hand);
	assert.deepEqual(ann.tell(shop({}), gift, { kind: "took", operator: null }).seat!.hand, after.seat!.hand);
});

it("begins a match of its own for a shop nobody saw the briefing of, and completes it later", () => {
	const ann = player();
	const late = ann.tell(shop({}));
	assert.ok(isUnknown(late.matches[0]!.brief));
	assert.equal(late.seat!.now!.round, 5);
	const told = ann.tell({ kind: "briefing", brief: BRIEF });
	assert.equal(told.matches.length, 1);
	assert.deepEqual(told.matches[0]!.brief, BRIEF);
	assert.equal(told.seat!.now!.round, 5);
	// The next match began unseen: its rounds and its shop start over.
	const next = ann.tell(shop({ round: 1, level: 1 }));
	assert.equal(next.matches.length, 2);
	assert.deepEqual([next.seat!.now!.round, next.seat!.hand], [1, []]);
});

it("fills in what a look missed from what is stored, where it has forgotten the look before", () => {
	const { matches } = player().tell({ kind: "briefing", brief: BRIEF }, shop({}));
	const word = shop({ round: null, funds: 3 });
	const next = followed(matches, FRESH, ann, word, 1_800_000_009_000 as EpochMs, "again");
	assert.equal(next.matches.length, 1);
	assert.deepEqual([next.matches[0]!.seats[0]!.now!.round, next.matches[0]!.seats[0]!.now!.funds], [5, 3]);
});

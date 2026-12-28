// The record of a match: which steps come of what a player's screen shows.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EpochMs, PersonId } from "@earendil-works/pi-roam/v1";
import type { Battle, Match, Now, Round, Step } from "../contract.ts";
import { seatChange } from "../records.ts";
import { battleSeen, boardSeen, handChanged, lookedOn } from "../rules/record.ts";

const START = 1_800_000_000_000;
const NOW: Now = {
	round: 4,
	life: 25,
	funds: 8,
	level: 2,
	upgrade: 6,
	cards: ["x", "y", null],
	bonds: [
		{ bond: "a", active: true, count: 10 },
		{ bond: "b", active: false, count: 0 },
	],
};
const FIGHT: Battle = { since: 0, round: 4, life: 25, down: 0, of: 20, leader: null, bonds: [] };

/** One player's rounds, told what their screen shows; `after`: seconds since the last. */
function player() {
	let rounds: readonly Round[] = [];
	let at = START;
	let before: Now | null = null;
	const tick = (after: number) => {
		at += after * 1000;
		return at as EpochMs;
	};
	return {
		look(part: Partial<Now>, after = 1) {
			const now = { ...(before ?? NOW), ...part };
			rounds = lookedOn(rounds, before, now, tick(after));
			before = now;
			return rounds;
		},
		fight(part: Partial<Battle>, after = 1) {
			rounds = battleSeen(rounds, { ...FIGHT, ...part }, tick(after));
			return rounds;
		},
		hand(had: Record<string, number>, has: Record<string, number>, bought = true) {
			const copies = (all: Record<string, number>) =>
				Object.entries(all).map(([operator, count]) => ({ operator, count }));
			rounds = handChanged(rounds, copies(had), copies(has), () => bought, tick(1));
			return rounds;
		},
		stand(operator: string) {
			rounds = boardSeen(rounds, { field: [{ operator, col: 0, row: 0, faces: "right" }], bench: [] });
			return rounds;
		},
	};
}
const layers = (bond: string, count: number, active = true) => ({ bond, active, count });
/** The steps without their time. */
const plain = (steps: readonly Step[]) => steps.map(({ at: _at, sec: _sec, ...step }) => step);

describe("the record of a round", () => {
	it("has what was bought, the shop's level and its refreshes", () => {
		const ann = player();
		ann.look({});
		ann.look({ cards: [null, "y", null], funds: 5 });
		ann.hand({}, { x: 1 });
		ann.look({ cards: ["p", "q", "r"], funds: 4 });
		ann.look({ level: 3, funds: 0, cards: ["p", "q", "r", "s"] });
		ann.hand({ x: 1 }, { x: 1, z: 1 }, false);
		const [round] = ann.hand({ x: 1, z: 1 }, { z: 1 });
		assert.deepEqual(plain(round!.steps), [
			{ kind: "got", operator: "x", by: 1, has: 1, how: "bought", when: "rest" },
			{ kind: "refresh", cost: 1, when: "rest" },
			{ kind: "level", to: 3, when: "rest" },
			{ kind: "got", operator: "z", by: 1, has: 1, how: "given", when: "rest" },
			{ kind: "gone", operator: "x", by: 1, has: 0, when: "rest" },
		]);
		assert.deepEqual([round!.first.funds, round!.last.funds, round!.last.level], [8, 0, 3]);
	});
	it("puts layers that rise one after another together, and forgets what was undone at once", () => {
		const ann = player();
		ann.look({});
		ann.look({ bonds: [layers("a", 12), layers("b", 0, true)] });
		ann.look({ bonds: [layers("a", 15), layers("b", 0, false)] });
		ann.look({ bonds: [layers("a", 1)] });
		ann.look({ bonds: [layers("a", 15)] });
		const [round] = ann.look({ bonds: [layers("a", 20)] }, 30);
		assert.deepEqual(plain(round!.steps), [
			{ kind: "layers", bond: "a", from: 10, to: 15, when: "rest" },
			{ kind: "layers", bond: "a", from: 15, to: 20, when: "rest" },
		]);
	});
	it("has the battle: what came and when, how many went down, who stood there", () => {
		const ann = player();
		ann.look({});
		ann.stand("x");
		ann.fight({ bonds: [layers("a", 16)] });
		ann.fight({ since: 20, down: 7, bonds: [layers("a", 21)] }, 20);
		ann.fight({ since: 31, down: 19, life: 23 }, 11);
		// Nobody is placed in a battle, whatever is seen there.
		ann.stand("y");
		const rounds = ann.look({ round: 5, life: 22, bonds: [layers("a", 24)] }, 10);
		assert.deepEqual(
			rounds.map(({ round }) => round),
			[4, 5],
		);
		const { steps, battle, board, first, last } = rounds[0]!;
		assert.deepEqual(
			steps.map(({ at: _at, ...step }) => step),
			[
				{ kind: "layers", bond: "a", from: 10, to: 16, when: "battle", sec: 0 },
				{ kind: "layers", bond: "a", from: 16, to: 21, when: "battle", sec: 20 },
				{ kind: "life", from: 25, to: 23, when: "battle", sec: 31 },
				{ kind: "life", from: 23, to: 22, when: "after", sec: null },
				{ kind: "layers", bond: "a", from: 21, to: 24, when: "after", sec: null },
			],
		);
		assert.deepEqual([battle!.down, battle!.of, battle!.seconds], [19, 20, 31]);
		assert.equal(board!.field[0]!.operator, "x");
		assert.deepEqual([first.life, last.life], [25, 22]);
		assert.equal(last.bonds.find(({ bond }) => bond === "a")!.count, 24);
		assert.deepEqual(rounds[1]!.steps, []);
	});
	it("has a leader's life by tenths, and no gain where everybody's life is added up", () => {
		const ann = player();
		ann.look({ round: 13, life: 20 });
		const [before] = ann.look({ round: 14, life: 90 });
		assert.deepEqual(before!.steps, []);
		assert.equal(before!.last.life, 20);
		for (const [since, leader] of [
			[0, 100],
			[5, 97],
			[10, 72],
			[15, 71],
			[20, 0],
			[25, 100],
		] as const)
			ann.fight({ round: null, life: 90, since, leader }, 5);
		const rounds = ann.fight({ round: null, life: 88, since: 30, leader: 95 }, 5);
		assert.equal(rounds.length, 2);
		assert.deepEqual(
			rounds[1]!.steps.map((step) => (step.kind === "leader" ? step.left : step.kind)),
			[72, 0, 100, "life"],
		);
	});
	it("forgets a round that was only read wrongly, and what happened unseen", () => {
		const ann = player();
		ann.look({ round: 4 });
		ann.look({ round: 5 });
		ann.look({ round: 9 });
		assert.deepEqual(
			ann.look({ round: 6 }).map(({ round }) => round),
			[4, 5, 6],
		);
		// Three rounds later, the page closed meanwhile: what changed is of none of them.
		const rounds = ann.look({ round: 9, life: 11 });
		assert.deepEqual(
			rounds.flatMap(({ steps }) => steps),
			[],
		);
	});
	it("begins with a battle where the page was opened in one", () => {
		const ann = player();
		assert.deepEqual(ann.fight({ round: null }), []);
		assert.deepEqual(
			ann.fight({ round: 6, since: 3 }).map(({ round, steps }) => [round, steps.length]),
			[[6, 0]],
		);
	});
});

describe("whose record a change goes to", () => {
	const ann = { person: "ann" as PersonId, name: "Ann" };
	const seat = (person: string, now: Now | null = null) => ({
		person: person as PersonId,
		name: person,
		hand: [],
		now,
		at: START as EpochMs,
	});
	const brief = { off: [], mode: null, alone: false, leader: null, foes: [] };
	const match = (id: string, ...seats: Match["seats"]): Match => ({ id, at: START as EpochMs, brief, seats });

	it("takes the rounds along into a room, and out of it", () => {
		const own = [match("one", seat("ann", NOW))];
		const there = [match("room.one", seat("bo"), seat("ann", NOW))];
		const into = seatChange(own, there, ann, START + 1)!;
		assert.deepEqual([into.from, into.match.id], ["one", "room.one"]);
		const out = seatChange(there, [match("two", seat("ann", NOW)), match("room.one", seat("bo"))], ann, START + 1)!;
		assert.deepEqual([out.from, out.match.id], ["room.one", "two"]);
	});
	it("leaves them where they are as the next match begins, and has none of nothing", () => {
		const before = [match("one", seat("ann", NOW))];
		const next = seatChange(before, [match("two", seat("ann")), ...before], ann, START + 1)!;
		assert.deepEqual([next.from, next.match.id, next.was], [null, "two", undefined]);
		assert.equal(seatChange(before, before, ann, START + 1), undefined);
	});
});

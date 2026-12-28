// What a player's rounds are remembered by. Their screen tells how things stand; what happened between two looks is
// worked out here, as steps of the round. Pure steps on one player's rounds in one match, the first round first.
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import type { Battle, Copies, Now, Numbers, Placed, Round, Step } from "../contract.ts";

/** Layers that come one after another are one step; and a number read wrongly for a moment is none. */
const TOGETHER_MS = 15_000;
/** The most steps of a round: layers rise in few of them, but a page is only so long. */
const STEPS_MAX = 160;

type Told = Step extends infer One ? (One extends Step ? Omit<One, "at" | "when" | "sec"> : never) : never;
type Moment = Pick<Step, "at" | "when" | "sec">;

const numbersOf = (
	now: Pick<Now, "life" | "bonds"> & Partial<Pick<Now, "funds" | "level">>,
	before?: Numbers,
): Numbers => {
	const bonds = new Map(before?.bonds.map((one) => [one.bond, one]));
	for (const { bond, active, count } of now.bonds)
		bonds.set(bond, { bond, active, count: count ?? bonds.get(bond)?.count ?? null });
	return {
		life: now.life ?? before?.life ?? null,
		funds: now.funds ?? before?.funds ?? null,
		// A shop's level never falls.
		level: Math.max(now.level ?? 0, before?.level ?? 0) || null,
		bonds: [...bonds.values()],
	};
};

/** Whether two steps tell of the same thing, one going on from the other. */
function goesOn(a: Step, b: Told): boolean {
	if (a.kind === "layers") return b.kind === "layers" && a.bond === b.bond;
	if (a.kind === "active") return b.kind === "active" && a.bond === b.bond;
	return a.kind === "life" && b.kind === "life" && b.to === a.from;
}

/** `steps` with one more. What goes on is put together, and what is undone at once never was. */
function withStep(steps: readonly Step[], told: Told, moment: Moment): Step[] {
	const at = steps.findLastIndex((one) => one.when === moment.when && goesOn(one, told));
	const last = steps[at];
	const isFull = steps.length >= STEPS_MAX;
	if (last !== undefined && (moment.at - last.at < TOGETHER_MS || (isFull && last.kind === "layers"))) {
		if (last.kind === "layers" && told.kind === "layers" && last.from !== told.to)
			return steps.with(at, { ...last, to: told.to });
		return steps.toSpliced(at, 1);
	}
	return isFull ? [...steps] : [...steps, { ...told, ...moment } as Step];
}

/** What changed in the numbers from one look to the next. */
function changes(before: Numbers, now: Pick<Now, "life" | "bonds">): Told[] {
	const found: Told[] = [];
	if (before.life !== null && now.life !== null && before.life !== now.life)
		found.push({ kind: "life", from: before.life, to: now.life });
	const known = new Map(before.bonds.map((one) => [one.bond, one]));
	for (const { bond, active, count } of now.bonds) {
		const was = known.get(bond);
		if (was !== undefined && was.active !== active) found.push({ kind: "active", bond, on: active });
		if (count !== null && (was?.count ?? 0) !== count && (was !== undefined || count > 0))
			found.push({ kind: "layers", bond, from: was?.count ?? 0, to: count });
	}
	return found;
}
const isRise = (one: Told) => one.kind === "life" && one.to > one.from;

const stepped = (round: Round, told: readonly Told[], moment: Moment): Round => ({
	...round,
	steps: told.reduce<readonly Step[]>((steps, one) => withStep(steps, one, moment), round.steps) as Step[],
});

const newRound = (round: number, at: EpochMs, numbers: Numbers, hand: Round["hand"] = []): Round => ({
	round,
	at,
	first: numbers,
	last: numbers,
	steps: [],
	board: null,
	battle: null,
	hand,
});

/** All there is of a match nobody put on record while it was played: how the player's screen showed it last. */
export const lastSeen = (round: number, now: Now, hand: readonly Copies[], at: EpochMs): Round =>
	newRound(
		round,
		at,
		numbersOf(now),
		hand.map((one) => ({ ...one })),
	);

/**
 * A round that began, in place of one read wrongly: rounds come one by one, so one that was jumped to and left again
 * for a lower one never was.
 */
function truly(rounds: readonly Round[], round: number): readonly Round[] {
	const [before, last] = [rounds.at(-2), rounds.at(-1)];
	const isWrong =
		before !== undefined && last!.round - before.round > 1 && round < last!.round && round >= before.round;
	return isWrong ? rounds.slice(0, -1) : rounds;
}

/** The round just played, with what is found of it as the next one begins, and the next one. */
function next(
	rounds: readonly Round[],
	round: number,
	now: Pick<Now, "life" | "bonds"> & Partial<Now>,
	at: EpochMs,
): readonly Round[] {
	const last = rounds.at(-1);
	const begun = newRound(round, at, numbersOf(now, last?.last), last?.hand);
	if (last === undefined) return [begun];
	// What happened in rounds nobody saw belongs to none.
	if (round - last.round > 1) return [...rounds, begun];
	// The leader's rounds count everybody's life together, so what rises there is nobody's gain.
	const found = changes(last.last, now).filter((one) => !isRise(one));
	const life = found.some(({ kind }) => kind === "life") ? now.life : null;
	const closed = {
		...stepped(last, found, { at, when: "after", sec: null }),
		last: numbersOf({ life, bonds: now.bonds }, last.last),
	};
	return [...rounds.slice(0, -1), closed, begun];
}

/** Whether the shop shows other cards than before, and what that cost. */
function refreshed(before: Now, now: Now): Told[] {
	if (before.level !== now.level || before.cards.length === 0) return [];
	const cost = before.funds !== null && now.funds !== null ? before.funds - now.funds : null;
	const other = now.cards.filter(
		(card, k) => card !== null && (before.cards[k] ?? null) !== null && card !== before.cards[k],
	);
	const filled = now.cards.filter((card, k) => card !== null && (before.cards[k] ?? null) === null);
	const isNew = other.length > 0 || (filled.length > 1 && (cost ?? 0) > 0);
	return isNew ? [{ kind: "refresh", cost: cost !== null && cost >= 0 ? cost : null }] : [];
}

/** The player's shop, or their line at the top of the page. `before`: the look before, where there was one. */
export function lookedOn(all: readonly Round[], before: Now | null, now: Now, at: EpochMs): readonly Round[] {
	const rounds = now.round === null ? all : truly(all, now.round);
	const last = rounds.at(-1);
	if (last === undefined || (now.round !== null && now.round > last.round))
		return now.round === null ? rounds : next(rounds, now.round, now, at);
	const found = changes(last.last, now);
	if (last.last.level !== null && now.level !== null && now.level > last.last.level)
		found.push({ kind: "level", to: now.level });
	if (before !== null && before.round === now.round) found.push(...refreshed(before, now));
	const when = last.battle === null ? "rest" : "after";
	const told = stepped(last, found, { at, when, sec: null });
	return [...rounds.slice(0, -1), { ...told, last: numbersOf(now, last.last) }];
}

/** The player's hand changed; `bought` says which of it the shop sold. */
export function handChanged(
	rounds: readonly Round[],
	before: readonly Copies[],
	now: readonly Copies[],
	bought: (operator: string) => boolean,
	at: EpochMs,
): readonly Round[] {
	const last = rounds.at(-1);
	if (last === undefined) return rounds;
	const had = new Map(before.map(({ operator, count }) => [operator, count]));
	const has = new Map(now.map(({ operator, count }) => [operator, count]));
	const found = [...new Set([...has.keys(), ...had.keys()])].flatMap((operator): Told[] => {
		const count = has.get(operator) ?? 0;
		const by = count - (had.get(operator) ?? 0);
		if (by === 0) return [];
		if (by < 0) return [{ kind: "gone", operator, by: -by, has: count }];
		return [{ kind: "got", operator, by, has: count, how: bought(operator) ? "bought" : "given" }];
	});
	const hand = now.map((one) => ({ ...one }));
	if (found.length === 0)
		return JSON.stringify(hand) === JSON.stringify(last.hand) ? rounds : [...rounds.slice(0, -1), { ...last, hand }];
	const told = stepped(last, found, { at, when: last.battle === null ? "rest" : "after", sec: null });
	return [...rounds.slice(0, -1), { ...told, hand }];
}

/** Who stands where; in a battle nobody is placed any more. */
export function boardSeen(rounds: readonly Round[], { field, bench }: Placed): readonly Round[] {
	const last = rounds.at(-1);
	if (last === undefined || last.battle !== null) return rounds;
	return [...rounds.slice(0, -1), { ...last, board: { field: field.map((one) => ({ ...one })), bench: [...bench] } }];
}

/** A leader's life is a step at each tenth it falls below; and when it is full again, for some have two. */
function leaderSteps(before: number | null, now: number | null): Told[] {
	if (now === null || before === null || now === before) return [];
	const isBack = now > before + 20;
	const isLess = now < before && (Math.ceil(now / 10) < Math.ceil(before / 10) || now === 0);
	return isBack || isLess ? [{ kind: "leader", left: now }] : [];
}

/** The player's battle just now. */
export function battleSeen(all: readonly Round[], battle: Battle, at: EpochMs): readonly Round[] {
	let rounds = all;
	const known = rounds.at(-1);
	if (known === undefined || (battle.round !== null && battle.round > known.round)) {
		if (battle.round === null) return rounds;
		rounds = next(rounds, battle.round, { life: battle.life, bonds: battle.bonds }, at);
	}
	const last = rounds.at(-1)!;
	const began = (at - battle.since * 1000) as EpochMs;
	const found = [
		...changes(last.last, battle).filter((one) => last.battle !== null || !isRise(one)),
		...leaderSteps(last.battle?.leader ?? (battle.leader === null ? null : 100), battle.leader),
	];
	const told = stepped(last, found, { at, when: "battle", sec: battle.since });
	return [
		...rounds.slice(0, -1),
		{
			...told,
			last: numbersOf(battle, last.last),
			battle: {
				at: last.battle?.at ?? began,
				seconds: Math.max(last.battle?.seconds ?? 0, battle.since),
				down: battle.down ?? last.battle?.down ?? null,
				of: battle.of ?? last.battle?.of ?? null,
				leader: battle.leader ?? last.battle?.leader ?? null,
			},
		},
	];
}

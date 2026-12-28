// From the pictures of a battle to what is told of it. Things fly over the numbers all the time, so a number counts once
// two looks agree, and one that only rises as soon as two looks are beyond it. What changed little is told a little later.
import type { Battle, Layers } from "../contract.ts";
import type { SeenBattle } from "../read/battle.ts";
import type { SeenLayers } from "../read/strip.ts";

/** What is remembered between two looks at a battle. */
export interface Fight {
	/** When it came into sight, and when it was last looked at; in milliseconds of the page's clock. */
	readonly from: number;
	readonly seenAt: number;
	readonly last: SeenBattle;
	/** The bonds of the last look that showed them. */
	readonly strip: readonly SeenLayers[];
	readonly now: Battle;
	readonly told: Battle | undefined;
	readonly toldAt: number;
}

/** So long out of sight, it is over. */
const GONE_MS = 60_000;
/** How many went down is told this often; anything else at once. */
const DOWN_MS = 3_000;
/** By how much a leader's life changes before it is told. */
const LEADER = 5;

const agreed = <T>(before: T | undefined, seen: T | undefined, now: T | null): T | null =>
	seen !== undefined && seen === before ? seen : now;
/** The same for a number that rises: two looks beyond it agree on the lower one. */
function risen(before: number | undefined, seen: number | undefined, now: number | null): number | null {
	if (seen === undefined || before === undefined) return now;
	return now !== null && before > now && seen > now ? Math.min(before, seen) : agreed(before, seen, now);
}

function bondsNow(before: readonly SeenLayers[], seen: readonly SeenLayers[], now: readonly Layers[]): Layers[] {
	const known = new Map(now.map((one) => [one.bond, one]));
	for (const { bond, active, layers } of seen) {
		const last = before.find((one) => one.bond === bond);
		if (last === undefined) continue;
		const was = known.get(bond);
		if (was === undefined && last.active !== active) continue;
		known.set(bond, {
			bond,
			active: last.active === active ? active : was!.active,
			count: risen(last.layers, layers, was?.count ?? null),
		});
	}
	return [...known.values()];
}

const isWorth = (now: Battle, told: Battle, since: number) =>
	now.round !== told.round ||
	now.life !== told.life ||
	now.of !== told.of ||
	(now.leader === null) !== (told.leader === null) ||
	Math.abs((now.leader ?? 0) - (told.leader ?? 0)) >= LEADER ||
	(now.leader === 0 && told.leader !== 0) ||
	JSON.stringify(now.bonds) !== JSON.stringify(told.bonds) ||
	(now.down !== told.down && (since >= DOWN_MS || now.down === now.of));

/** Two looks agree on another round: the rest between was over too soon to be seen. */
const isNext = ({ last, now }: Fight, { round }: SeenBattle) =>
	round !== undefined && round === last.round && now.round !== null && now.round !== round;

/** One more look at a battle, and what of it is to be told. */
export function fought(
	fight: Fight | undefined,
	seen: SeenBattle,
	at: number,
): { readonly fight: Fight; readonly tell: Battle | undefined } {
	const isSame = fight !== undefined && at - fight.seenAt < GONE_MS && !isNext(fight, seen);
	const before = isSame ? fight : undefined;
	const was = before?.now;
	const last = before?.last;
	const from = before?.from ?? at;
	const now: Battle = {
		since: Math.min(9_999, Math.round((at - from) / 1000)),
		round: agreed(last?.round, seen.round, was?.round ?? null),
		life: agreed(last?.life, seen.life, was?.life ?? null),
		down: risen(last?.down, seen.down, was?.down ?? null),
		of: agreed(last?.of, seen.of, was?.of ?? null),
		leader:
			seen.leader !== undefined && last?.leader !== undefined && Math.abs(seen.leader - last.leader) <= LEADER
				? seen.leader
				: (was?.leader ?? null),
		bonds: bondsNow(before?.strip ?? [], seen.strip, was?.bonds ?? []),
	};
	const isNew = before?.told === undefined;
	// Nothing is told before two looks agreed on something.
	const isKnown = now.of !== null || now.life !== null;
	const isTold = isKnown && (isNew || isWorth(now, before.told!, at - before.toldAt));
	return {
		fight: {
			from,
			seenAt: at,
			last: seen,
			strip: seen.strip.length > 0 ? seen.strip : (before?.strip ?? []),
			now,
			told: isTold ? now : before?.told,
			toldAt: isTold ? at : (before?.toldAt ?? 0),
		},
		tell: isTold ? now : undefined,
	};
}

/** What of a battle that is over wasn't told yet. */
export function leftOf(fight: Fight | undefined): Battle | undefined {
	if (fight?.told === undefined) return undefined;
	const { since: _now, ...now } = fight.now;
	const { since: _told, ...told } = fight.told;
	return JSON.stringify(now) === JSON.stringify(told) ? undefined : fight.now;
}

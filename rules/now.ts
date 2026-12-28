// From what the reader saw of a shop to what the squad is told of it, and what a squad's layers come to.
import type { Match, Now } from "../contract.ts";
import type { SeenLine } from "../read/choosing.ts";
import type { SeenShop } from "../read/shop.ts";
import type { SeenLayers } from "../read/strip.ts";
import type { Mode } from "../season.ts";

export const nowOf = (shop: Omit<SeenShop, "frame">, strip: readonly SeenLayers[]): Now => ({
	round: shop.round ?? null,
	life: shop.life ?? null,
	funds: shop.funds ?? null,
	level: shop.level ?? null,
	upgrade: shop.upgrade ?? null,
	cards: shop.cards.map(({ operator }) => operator),
	bonds: strip.map(({ bond, active, layers }) => ({ bond, active, count: layers ?? null })),
});

/** The same of a page without a shop: what the shop showed `before` stays. */
export const lineOf = ({ round, life, funds, strip }: SeenLine, before: Now | null): Now => ({
	...nowOf({ round, life, funds, level: undefined, upgrade: undefined, cards: [] }, strip),
	cards: before?.cards ?? [],
});

/**
 * `seen` with what a covered or moving part of the screen hid taken from the look before: the round only goes on, and a
 * number that can't be read just now hasn't gone.
 */
export function filledIn(seen: Now, before: Now | null): Now {
	if (before === null) return seen;
	return {
		...seen,
		round: seen.round ?? before.round,
		life: seen.life ?? before.life,
		funds: seen.funds ?? before.funds,
		level: seen.level ?? before.level,
		upgrade: seen.upgrade ?? before.upgrade,
		bonds: seen.bonds.length > 0 ? seen.bonds : before.bonds,
	};
}

export const sameNow = (a: Now | null, b: Now | null) => JSON.stringify(a) === JSON.stringify(b);

/** The layers of a player's active bonds. */
export const layersOf = (now: Now | null): number =>
	now?.bonds.reduce((sum, { active, count }) => sum + (active ? (count ?? 0) : 0), 0) ?? 0;

/**
 * The layers a squad needs together for the hidden core after the last round, and one who plays alone. Players worked
 * these out; the game says only that there is a condition.
 */
export const HIDDEN_LAYERS = { together: 1200, alone: 350 } as const;

/** The round of a match: the farthest anyone's screen showed. */
export const roundOf = (match: Match): number | undefined => {
	const rounds = match.seats.flatMap(({ now }) => (now?.round == null ? [] : [now.round]));
	return rounds.length === 0 ? undefined : Math.max(...rounds);
};

/** The rounds with cards to pick before them, the leader's and the hidden core's. */
export function specialRounds(mode: Mode) {
	const leaders = mode.rounds.flatMap(({ leader }, i) => (leader ? [i + 1] : []));
	return {
		cards: mode.rounds.flatMap(({ cards }, i) => (cards ? [i + 1] : [])),
		leader: leaders[0],
		hidden: leaders[1],
	};
}

// The shared pool: how many copies of an operator are left, and how likely the shop is to show one. All players of a
// match draw from one pool, and only cards somebody holds are out of it; a card that is merely shown is not. Each place
// of a shop is drawn by itself, from the operators up to the shop's level, by how many copies each has left.
import type { Operator } from "../season.ts";
import type { Field } from "./field.ts";

/** Copies of each operator, by tier, in a match played alone. Together there are twice as many, for all four. */
const COPIES = [12, 14, 18, 16, 8, 5] as const;
export const copiesOf = (tier: number, together: boolean) => (COPIES[tier - 1] ?? 0) * (together ? 2 : 1);

/** Copies by operator. */
export type Held = ReadonlyMap<string, number>;

export function heldBy(hands: readonly Held[]): Map<string, number> {
	const all = new Map<string, number>();
	for (const hand of hands) for (const [id, count] of hand) all.set(id, (all.get(id) ?? 0) + count);
	return all;
}

export interface Pool {
	readonly field: Field;
	readonly together: boolean;
	/** What everybody holds, as far as it is known. */
	readonly held: Held;
}

export const leftOf = ({ together, held }: Pool, { id, tier }: Operator) =>
	Math.max(0, copiesOf(tier, together) - (held.get(id) ?? 0));

/** How likely one refresh shows at least one of `wanted`, with `places` operators in a shop of a level. */
export function chanceOf(pool: Pool, wanted: ReadonlySet<string>, level: number, places: number): number {
	let all = 0;
	let hits = 0;
	for (const operator of pool.field.operators) {
		if (operator.tier > level) continue;
		const left = leftOf(pool, operator);
		all += left;
		if (wanted.has(operator.id)) hits += left;
	}
	return all === 0 ? 0 : 1 - (1 - hits / all) ** places;
}

/** The funds a round begins with; what is left of them is lost. */
export const fundsOf = (round: number) => Math.min(3 + round, 11);

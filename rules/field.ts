// What a match has left of the season: the bonds that are in it and the operators its shops may show.
import type { Bond, Mode, Operator, Season } from "../season.ts";

export interface Field {
	readonly season: Season;
	/** In the match, core bonds first. */
	readonly bonds: readonly Bond[];
	readonly bond: ReadonlyMap<string, Bond>;
	/** Whom the shops may show, in the season's order. */
	readonly operators: readonly Operator[];
}

/** The bonds a briefing may show: a mode's own. */
export const bondsOf = (season: Season, mode: Mode | undefined): readonly Bond[] =>
	mode === undefined ? season.bonds : season.bonds.filter(({ id }) => !mode.without.includes(id));

/**
 * An operator with a core bond is in the match while one of its core bonds is; one without, while any of its bonds is.
 */
export function isIn(operator: Operator, on: ReadonlyMap<string, Bond>, season: Season): boolean {
	const own = operator.bonds
		.map((id) => season.bonds.find((bond) => bond.id === id))
		.filter((bond) => bond !== undefined);
	const cores = own.filter(({ core }) => core);
	return (cores.length > 0 ? cores : own).some(({ id }) => on.has(id));
}

export function fieldOf(season: Season, off: readonly string[], mode: Mode | undefined): Field {
	const bonds = bondsOf(season, mode)
		.filter(({ id }) => !off.includes(id))
		.toSorted((a, b) => Number(b.core) - Number(a.core));
	const bond = new Map(bonds.map((one) => [one.id, one]));
	const operators = season.operators.filter((one) => !one.given && !one.own && isIn(one, bond, season));
	return { season, bonds, bond, operators };
}

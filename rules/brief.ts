// From what the reader saw on a briefing to the match it tells of.
import type { Brief } from "../contract.ts";
import type { Difficulty, SeenBriefing } from "../read/briefing.ts";
import type { Mode, Season } from "../season.ts";

/** The season's modes by the colour their name is written in (`modeDifficulty` of the game's tables). */
export const modesOf = (season: Season, difficulty: Difficulty, alone: boolean): readonly Mode[] =>
	season.modes.filter((mode) => mode.difficulty === difficulty && mode.together === !alone);

/** The bonds a page of a mode shows. */
const shownBy = (season: Season, mode: Mode) => season.bonds.filter(({ id }) => !mode.without.includes(id));

/** How many bonds may be missing from a page that is all in sight: some glyphs are nearly dark. */
const MISSING = 2;

/** The match a briefing tells of; nothing while part of the page is out of sight. */
export function briefOf(season: Season, seen: SeenBriefing): Brief | undefined {
	const ids = new Set(seen.bonds.map(({ id }) => id));
	const found = season.modes.filter((mode) => {
		if (mode.together === seen.alone) return false;
		if (seen.difficulty !== null && mode.difficulty !== seen.difficulty) return false;
		const shown = shownBy(season, mode);
		const missing = shown.filter(({ id }) => !ids.has(id)).length;
		return missing <= MISSING && seen.bonds.length + missing === shown.length;
	});
	const mode = found[0];
	if (mode === undefined) return undefined;
	const lit = new Set(seen.bonds.filter((bond) => bond.lit).map(({ id }) => id));
	const leader = season.leaders.find(({ enemy, hidden }) => enemy === seen.leader && !hidden);
	return {
		// What is in the match is lit and never missed: whatever else belongs to the page is left out of it.
		off: shownBy(season, mode)
			.filter(({ id }) => !lit.has(id))
			.map(({ id }) => id),
		// A match alone has twenty degrees of the same colours: which one, the page only says in words.
		mode: found.length === 1 ? mode.id : null,
		alone: seen.alone,
		leader: leader?.id ?? null,
		foes: [...seen.foes],
	};
}

/** How many core and other bonds a match leaves out, where every match of the mode leaves out as many. */
export const LEFT_OUT = { all: { core: 5, other: 5 }, some: { core: 0, other: 2 } } as const;
/** Whether bonds tapped in by hand are all of a match's. */
export function isWhole(season: Season, mode: Mode, off: readonly string[]): boolean {
	const { core, other } = mode.without.length === 0 ? LEFT_OUT.all : LEFT_OUT.some;
	const cores = season.bonds.filter((bond) => bond.core && off.includes(bond.id)).length;
	return cores === core && off.length - cores === other;
}

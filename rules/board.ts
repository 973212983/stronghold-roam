// A match laid out for the page: the season's own things by id, what the match has left of them, and who holds what.
import type { PersonId } from "@earendil-works/pi-roam/v1";
import type { Match, Placed, Seat, Standing } from "../contract.ts";
import type { Bond, Mode, Operator, Season } from "../season.ts";
import { type Field, fieldOf } from "./field.ts";
import { type Expected, expectedOf } from "./gain.ts";
import { type Held, heldBy, type Pool } from "./pool.ts";

export interface Board {
	readonly season: Season;
	readonly match: Match;
	/** The mode, or one like it while a briefing's own isn't known: they share their shops and their bonds. */
	readonly mode: Mode;
	readonly field: Field;
	readonly pool: Pool;
	readonly operators: ReadonlyMap<string, Operator>;
	readonly bonds: ReadonlyMap<string, Bond>;
	readonly hands: ReadonlyMap<PersonId, Held>;
	readonly mine: Seat | undefined;
	/** What each may still add to their layers this round; nobody whose screen or hand says nothing of it. */
	readonly expected: ReadonlyMap<PersonId, Expected>;
	/** Who stands where on their boards, as far as their screens told. */
	readonly placed: ReadonlyMap<PersonId, Placed>;
}

export const handOf = (seat: Seat | undefined): Held =>
	new Map(seat?.hand.map(({ operator, count }) => [operator, count]));

/** The mode a match is in; where that isn't known, the hardest of those that fit. */
export function modeOf(season: Season, { mode, alone, off }: Match["brief"]): Mode | undefined {
	const known = season.modes.find(({ id }) => id === mode);
	if (known !== undefined) return known;
	// A bond that a mode never has is on none of its pages, so it can't be left out there either.
	return season.modes.findLast(
		({ together, without }) => together === !alone && !off.some((id) => without.includes(id)),
	);
}

const byId = <T extends { readonly id: string }>(all: readonly T[]) => new Map(all.map((one) => [one.id, one]));

export function boardOf(
	season: Season,
	match: Match,
	me: PersonId | undefined,
	standings: readonly Standing[] = [],
): Board | undefined {
	const mode = modeOf(season, match.brief);
	if (mode === undefined) return undefined;
	const field = fieldOf(season, match.brief.off, mode);
	const hands = new Map(match.seats.map((seat) => [seat.person, handOf(seat)]));
	const operators = byId(season.operators);
	const bonds = byId(season.bonds);
	const placed = new Map(
		standings.flatMap((one) => (one.match === match.id ? [[one.person, one.placed] as const] : [])),
	);
	return {
		season,
		match,
		mode,
		field,
		pool: { field, together: !match.brief.alone, held: heldBy([...hands.values()]) },
		operators,
		bonds,
		hands,
		mine: match.seats.find(({ person }) => person === me),
		expected: new Map(
			match.seats.flatMap((seat) => {
				const expected = expectedOf(seat, { operators, bonds }, placed.get(seat.person));
				return expected === undefined ? [] : [[seat.person, expected] as const];
			}),
		),
		placed,
	};
}

/** Who holds copies of an operator, as they sit. */
export const holdersOf = ({ match, hands }: Board, id: string) =>
	match.seats.flatMap((seat) => {
		const count = hands.get(seat.person)?.get(id) ?? 0;
		return count === 0 ? [] : [{ seat, count }];
	});

/** A bond's effect as it is at so many layers. */
export function effectAt({ effect, grows }: Bond, layers: number): string {
	return effect.replace(/\{(\d+)\}/g, (slot, i: string) => {
		const grow = grows[Number(i)];
		if (grow === undefined) return slot;
		const value = grow.base + grow.perLayer * layers;
		const most = grow.max > 0 ? Math.min(value, grow.max) : value;
		return grow.percent ? `${(most * 100).toFixed(grow.digits)}%` : most.toFixed(grow.digits);
	});
}

export const NUMERALS = ["", "Ⅰ", "Ⅱ", "Ⅲ", "Ⅳ", "Ⅴ", "Ⅵ"] as const;

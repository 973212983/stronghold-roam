// What the reader knows things by: small grey looks of the game's own pictures, made on the server with each season
// (`../core/looks-of.ts`) and sent as text. Here they are ready to be compared.
import type { Season } from "../season.ts";
import { evened, type Known, roundMask } from "./pixels.ts";

/** A bond's, leader's and foe's look is a square of this many cells, an operator's of fewer. */
export const GLYPH = 24;
export const FACE = 16;
export const ROUND = roundMask(GLYPH);

/** The looks as they are sent: each a base64 text of one byte a cell. */
export interface SentLooks {
	readonly bonds: Readonly<Record<string, string>>;
	readonly leaders: Readonly<Record<string, string>>;
	readonly foes: Readonly<Record<string, string>>;
	/** An operator has one for each of their outfits. */
	readonly faces: Readonly<Record<string, readonly string[]>>;
}

export interface Looks {
	readonly bonds: readonly Known[];
	readonly leaders: readonly Known[];
	readonly foes: readonly Known[];
	readonly faces: readonly Known[];
	/** Whom a stand-in may stand for: the shop shows one in place of an operator the player hasn't got. */
	readonly standIns: ReadonlyMap<string, readonly Stood[]>;
	/** Every operator's tier. */
	readonly tiers: ReadonlyMap<string, number>;
}
export interface Stood {
	readonly id: string;
	readonly bonds: readonly string[];
	/** Those of its bonds that are core ones: without any of them in the match, it isn't in it either. */
	readonly cores: readonly string[];
}

const bytesOf = (text: string): Uint8Array => Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));

const knownOf = (sent: Readonly<Record<string, string>>, mask?: Uint8Array): Known[] =>
	Object.entries(sent).map(([id, text]) => ({ id, look: evened(bytesOf(text), mask) }));

function standInsOf({ operators, bonds }: Season): Map<string, Stood[]> {
	const cores = new Set(bonds.filter(({ core }) => core).map(({ id }) => id));
	const stood = operators.flatMap(({ id, bonds: own, standIn }) =>
		standIn === null ? [] : [{ standIn, id, bonds: own, cores: own.filter((bond) => cores.has(bond)) }],
	);
	return Map.groupBy(stood, ({ standIn }) => standIn);
}

export const looksOf = (sent: SentLooks, season: Season): Looks => ({
	bonds: knownOf(sent.bonds, ROUND),
	leaders: knownOf(sent.leaders),
	foes: knownOf(sent.foes),
	faces: Object.entries(sent.faces).flatMap(([id, texts]) =>
		texts.map((text) => ({ id, look: evened(bytesOf(text)) })),
	),
	standIns: standInsOf(season),
	tiers: new Map(season.operators.map(({ id, tier }) => [id, tier])),
});

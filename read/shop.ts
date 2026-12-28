// Reads the shop (调度中心) of the resting time: which operators its cards show, its level and what the next costs, the
// funds, the round and the team's life. A card is told by the clear part of its portrait, which looks the same in
// every look of the shop, on frozen cards and on ones too dear.
//
// The game lays the shop out from the picture's lower right corner in units of its own, which a player's setting makes
// smaller. `Frame` (`frame.ts`) is where that corner is and how large a unit.
import { isAsked, type NumeralStyle, readNumber, readNumeral } from "./digits.ts";
import { edge, type Frame, faceAt, fromCorner } from "./frame.ts";
import { GLYPH, type Looks, ROUND } from "./looks.ts";
import {
	around,
	BRIGHTEST,
	better,
	closest,
	evened,
	type Known,
	LIGHT,
	look,
	type Match,
	type Pixels,
	type Value,
} from "./pixels.ts";

export interface SeenCard {
	/** The operator; `null` for an item, a sold card, one that is covered. */
	readonly operator: string | null;
	/** What it costs; none on a sold card. */
	readonly price: number | undefined;
}

export interface SeenShop {
	readonly frame: Frame;
	/** What the places show, the rightmost first. */
	readonly cards: readonly SeenCard[];
	readonly level: number | undefined;
	readonly upgrade: number | undefined;
	readonly funds: number | undefined;
	readonly round: number | undefined;
	readonly life: number | undefined;
}

/** The most goods a shop shows beside its level's card. */
const PLACES = 6;
/** How alike a card must be, and how much more than to any other operator. */
const SURE = 0.7;
const APART = 0.1;
/** One card this alike makes the page a shop; or two that are sure. */
const CERTAIN = 0.88;

/** The operator a place shows, looked at a little moved too. */
function bestAt(p: Pixels, frame: Frame, k: number, known: readonly Known[]): Match {
	let best = closest(faceAt(p, frame, k), known);
	if (best.score < 0.5) return best;
	for (const [dx, dy] of [
		[-2, 0],
		[2, 0],
		[0, -2],
		[0, 2],
	] as const)
		best = better(best, closest(faceAt(p, frame, k, dx, dy), known));
	return best;
}

const isSure = ({ score, gap }: Match) => score > SURE && gap > APART;

export const fundsOf = (p: Pixels, frame: Frame): number | undefined =>
	readNumber(p, fromCorner(p, frame, 146, 306, 46, 36), (red, green) => Math.min(red, 1.3 * green))?.value;

/** The shop on the picture, laid out as `frame` says; nothing when the picture shows none. */
export function readShop(p: Pixels, looks: Looks, frame: Frame): SeenShop | undefined {
	const seen = Array.from({ length: PLACES }, (_, k) => bestAt(p, frame, k, looks.faces));
	const sure = seen.filter(isSure);
	const funds = fundsOf(p, frame);
	const certain = sure.some(({ score }) => score > CERTAIN) || sure.length >= 2;
	const card = levelCard(p, frame);
	// A shop has its funds or its level's card in sight; a page that only looks a little like one has neither.
	if (!certain && !(sure.length === 1 && card !== undefined)) return undefined;
	if (funds === undefined && card === undefined) return undefined;
	// The price stands over the middle of a card or over its right half, as the shop's look has it.
	const cards = seen.slice(0, card?.place ?? PLACES).map((one, k) => ({
		operator: isSure(one) ? whoIs(p, frame, k, one.id, looks) : null,
		price: priceAt(p, frame, edge(k) + 61) ?? priceAt(p, frame, edge(k) + 117),
	}));
	return {
		frame,
		cards,
		level: card?.level,
		upgrade: card?.price,
		funds,
		...matchLine(p, frame),
	};
}

/** Where a card's bond signs stand, in units: how far from its right edge (as the shop's look has it), and their rows. */
const SIGN_COLUMNS = [208, 212] as const;
const SIGN_ROWS = [102.5, 129.5, 156.5] as const;
const SIGN_HALF = 15.5;

/** The bonds a card names: dark on a light card, light on a dark one. */
function signsOf(p: Pixels, frame: Frame, k: number, looks: Looks): string[] {
	const signAt = (column: number, row: number): Match => {
		const { x, y } = fromCorner(p, frame, edge(k) + column, row, 0, 0);
		const box = around(x, y, SIGN_HALF * frame.unit);
		const light = closest(evened(look(p, box, GLYPH, LIGHT), ROUND), looks.bonds);
		const dark = closest(
			evened(
				look(p, box, GLYPH, (r, g, b) => 255 - LIGHT(r, g, b, 255)),
				ROUND,
			),
			looks.bonds,
		);
		return better(light, dark);
	};
	const columns = SIGN_COLUMNS.map((column) =>
		SIGN_ROWS.map((row) => signAt(column, row)).filter(({ score, gap }) => score > 0.55 && gap > 0.08),
	);
	const sum = (signs: readonly Match[]) => signs.reduce((all, { score }) => all + score, 0);
	return columns.reduce((a, b) => (sum(b) > sum(a) ? b : a)).map(({ id }) => id);
}

/**
 * Whom a card shows: a stand-in's card names the bonds of the operator it stands for, without those the match leaves
 * out. Nobody where they fit more than one.
 */
function whoIs(p: Pixels, frame: Frame, k: number, id: string, looks: Looks): string | null {
	const stood = looks.standIns.get(id);
	if (stood === undefined) return id;
	const signs = signsOf(p, frame, k, looks);
	const fit = stood.filter(
		({ bonds, cores }) =>
			signs.length > 0 &&
			signs.every((sign) => bonds.includes(sign)) &&
			(cores.length === 0 || cores.some((core) => signs.includes(core))),
	);
	const exact = fit.filter(({ bonds }) => bonds.length === signs.length);
	return (exact.length === 1 ? exact : fit.length === 1 ? fit : [])[0]?.id ?? null;
}

/** Where the level stands on its card in the shop's different looks, by its lowest line and its height, and how it is drawn. */
const UPRIGHT: NumeralStyle = { slant: 0, cut: 0.35, thick: 0.55 };
const LEVELS = [
	{ bottom: 168, height: 56, style: UPRIGHT },
	{ bottom: 144, height: 60, style: UPRIGHT },
	{ bottom: 160, height: 50, style: { slant: 0.22, cut: 0.5, thick: 0.7 } },
] as const;

/** The card that raises the shop's level: left of the goods, so its place tells the level roughly and must agree. */
function levelCard(p: Pixels, frame: Frame): { place: number; level: number; price: number | undefined } | undefined {
	for (const place of [6, 5, 4]) {
		const x = edge(place) + 82;
		for (const { bottom, height, style } of LEVELS) {
			const level = readNumeral(p, fromCorner(p, frame, x + 44, bottom + height, 88, height), style);
			if (level === undefined || placeOf(level) !== place) continue;
			return { place, level, price: priceAt(p, frame, x) };
		}
	}
	return undefined;
}
/** Goods beside the card of a level: an item and three, four or five operators. */
const placeOf = (level: number) => (level === 1 ? 4 : level <= 3 ? 5 : 6);

/** The number in the sign at a card's top, `x` units from the right. */
function priceAt(p: Pixels, frame: Frame, x: number): number | undefined {
	let best: { readonly value: number; readonly score: number } | undefined;
	for (const top of [298, 306]) {
		const one = readNumber(p, fromCorner(p, frame, x + 32, top, 64, 34), BRIGHTEST, true);
		if (one !== undefined && one.score > (best?.score ?? 0)) best = one;
	}
	return best?.value;
}

/** The page writes `??` for the last round, the hidden core's: every mode that has one has it as this one. */
export const HIDDEN_ROUND = 15;

/** The round and the team's life, at the top of the picture's middle. */
export function matchLine(p: Pixels, { unit, right, top }: Frame): Pick<SeenShop, "round" | "life"> {
	const middle = (p.width - right) / 2;
	const box = (x: number, y: number, width: number, height: number) => ({
		x: middle + x * unit,
		y: top + y * unit,
		width: width * unit,
		height: height * unit,
	});
	const number = box(-238, 33, 54, 34);
	const dark: Value = (red, green, blue) => 255 - BRIGHTEST(red, green, blue, 255);
	const round = readNumber(p, number, dark)?.value;
	return {
		round: isAsked(p, number, dark) || (round ?? 0) > HIDDEN_ROUND ? HIDDEN_ROUND : round,
		// Red once little is left.
		life: (readNumber(p, box(232, 32, 62, 38), LIGHT) ?? readNumber(p, box(232, 32, 62, 38), BRIGHTEST))?.value,
	};
}

// Reads the player's own bonds at the top of the screen: which of them are active, and how many layers each has. Up to
// seven stand around the middle; more of them begin at the strip's left end and run out of sight, the active ones first.
import { readMiddled } from "./digits.ts";
import type { Frame } from "./frame.ts";
import { GLYPH, type Looks, ROUND } from "./looks.ts";
import { around, type Box, BRIGHTEST, closest, evened, look, type Match, type Pixels } from "./pixels.ts";

export interface SeenLayers {
	readonly bond: string;
	readonly active: boolean;
	/** None for a bond that has no layers. */
	readonly layers: number | undefined;
}

/** All in units: from one sign to the next, where the first of too many stands, the signs' and the numbers' height. */
const STEP = 120;
const START = -390;
const SIGN = 132;
const NUMBER = 161;
const HALF = 25;
const MOST = 7;

const SURE = 0.5;
const APART = 0.12;
/** A dark sign on its colour is as clear as can be. */
const SURE_DARK = 0.75;

/** An active bond's sign is lit, another's is grey: by the brightest of the disc, also where the page is dimmed. */
const LIT = 125;

/** A sign as it is drawn: light on dark, or an active one dark on its colour, as the game's look has it. */
interface Sign extends Match {
	readonly active: boolean;
}

export function readStrip(p: Pixels, looks: Looks, { unit, right, top }: Frame): SeenLayers[] {
	const middle = (p.width - right) / 2;
	const seen = new Map<number, Sign>();
	/** The sign `x` units from the middle, looked at a little moved too. */
	const signAt = (x: number): Sign => {
		const known = seen.get(x);
		if (known !== undefined) return known;
		const boxAt = (dx: number, dy: number) => around(middle + (x + dx) * unit, top + (SIGN + dy) * unit, HALF * unit);
		const at = (dx: number, dy: number) => {
			const cells = evened(
				look(p, boxAt(dx, dy), GLYPH, (_r, g) => g),
				ROUND,
			);
			const light = closest(cells, looks.bonds);
			const dark = closest(
				cells.map((cell) => -cell),
				looks.bonds,
			);
			return dark.score > SURE_DARK ? { ...dark, isDark: true } : { ...light, isDark: false };
		};
		let best = at(0, 0);
		if (best.score > 0.3)
			for (const [dx, dy] of [
				[-1.5, 0],
				[1.5, 0],
				[0, -1.5],
				[0, 1.5],
			] as const) {
				const one = at(dx, dy);
				if (one.score > best.score) best = one;
			}
		const { isDark, ...match } = best;
		const sign = { ...match, active: isDark || brightestOf(p, boxAt(0, 0)) > LIT };
		seen.set(x, sign);
		return sign;
	};
	const isSign = ({ score, gap }: Match) => score > SURE && gap > APART;
	const layouts = [
		Array.from({ length: MOST }, (_, k) => START + k * STEP),
		...Array.from({ length: MOST }, (_, n) => Array.from({ length: n + 1 }, (_, k) => (k - n / 2) * STEP)),
	];
	// The layout whose every place shows a sign, and no sign twice; the longest of them.
	const fits = layouts.filter((places) => {
		const signs = places.map(signAt);
		return signs.every(isSign) && new Set(signs.map(({ id }) => id)).size === signs.length;
	});
	const best = fits.reduce<readonly number[]>((a, b) => (b.length > a.length ? b : a), []);
	// Another sign right beside them: they are only some of a longer row, of which one is covered just now.
	if (best.length > 0 && best.length < MOST && [best[0]! - STEP, best.at(-1)! + STEP].some((x) => isSign(signAt(x))))
		return [];
	return best.map((x) => {
		const box = { x: middle + (x - 30) * unit, y: top + (NUMBER - 16) * unit, width: 60 * unit, height: 32 * unit };
		return {
			bond: signAt(x).id,
			active: signAt(x).active,
			layers: readMiddled(p, box, (red) => red)?.value,
		};
	});
}

/** How bright the brightest of a disc is, but for a few cells. */
function brightestOf(p: Pixels, box: Box): number {
	const cells = look(p, box, GLYPH, BRIGHTEST).filter((_, i) => ROUND[i] === 1);
	return cells.toSorted()[Math.floor(cells.length * 0.95)]!;
}

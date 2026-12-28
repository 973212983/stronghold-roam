// The board while a choice (决策) is still open: the player put its page away for a look, and a button leads back to it.
// There is no shop on it, and the game leaves out the signs over the operators; the player's bonds, the round, the
// team's life and the funds are where they always are. Who watches somebody else's board has no such button.
import type { Frame } from "./frame.ts";
import { plainFrames } from "./frame.ts";
import type { Looks } from "./looks.ts";
import type { Pixels } from "./pixels.ts";
import { fundsOf, matchLine } from "./shop.ts";
import { readStrip, type SeenLayers } from "./strip.ts";

export interface SeenLine {
	readonly round: number | undefined;
	readonly life: number | undefined;
	readonly funds: number | undefined;
	readonly strip: readonly SeenLayers[];
}

/** The button: its middle from the picture's right edge, halfway down; half its size; in units. */
const BUTTON = 168;
const HALF = 57;
/** Its rim, all of one strong colour, and as far outside what is behind it. */
const RIM = 3.5;
const OUTSIDE = 14;
const ALONG = [-0.8, -0.5, -0.2, 0.2, 0.5, 0.8] as const;
/** How strong the rim's colour is, how far its points may differ, and how many may be covered. */
const STRONG = 110;
const DIFFER = 60;
const COVERED = 4;

/** Whether the button back to a choice is there. */
export function isChoosing(p: Pixels, { unit, right, top, bottom }: Frame): boolean {
	const x = p.width - right - BUTTON * unit;
	const y = top + (p.height - top - bottom) / 2;
	const at = (dx: number, dy: number): readonly [number, number, number] => {
		const i = (Math.round(y + dy * unit) * p.width + Math.round(x + dx * unit)) * 4;
		return [p.data[i] ?? 0, p.data[i + 1] ?? 0, p.data[i + 2] ?? 0];
	};
	const around = (from: number) =>
		ALONG.flatMap((part) => {
			const k = part * HALF;
			return [at(k, -from), at(k, from), at(-from, k), at(from, k)];
		});
	const rim = around(HALF - RIM);
	const middle = [0, 1, 2].map((c) => rim.map((dot) => dot[c]!).toSorted((a, b) => a - b)[rim.length >> 1]!);
	if (Math.max(...middle) - Math.min(...middle) < STRONG) return false;
	const isRim = (dot: readonly number[]) => dot.every((value, c) => Math.abs(value - middle[c]!) < DIFFER);
	return rim.filter((dot) => !isRim(dot)).length <= COVERED && around(HALF + OUTSIDE).filter(isRim).length <= COVERED;
}

/** The frame of a picture that is all the game's, but for a title bar, and shows this page. */
export function choosingFrame(p: Pixels, looks: Looks): Frame | undefined {
	let best: { readonly frame: Frame; readonly signs: number } | undefined;
	for (const frame of plainFrames(p)) {
		if (!isChoosing(p, frame)) continue;
		const signs = readStrip(p, looks, frame).length;
		if (signs > (best?.signs ?? -1)) best = { frame, signs };
	}
	return best?.frame;
}

export const readLine = (p: Pixels, looks: Looks, frame: Frame): SeenLine => ({
	...matchLine(p, frame),
	funds: fundsOf(p, frame),
	strip: readStrip(p, looks, frame),
});

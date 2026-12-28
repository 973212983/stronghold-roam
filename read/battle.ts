// A battle on the screen: how many of the enemies are down, the life left, the player's layers, and how much of a leader
// is left. All of it stands at the top of the page; a leader's battle has it laid out in its own way. Who looks on at
// somebody else's board sees that player's numbers, so of those only the life is taken: it stays the player's own.
import { readNumber, readShare } from "./digits.ts";
import type { Frame } from "./frame.ts";
import type { Looks } from "./looks.ts";
import { type Box, BRIGHTEST, LIGHT, look, type Pixels } from "./pixels.ts";
import { matchLine } from "./shop.ts";
import { readStrip, type SeenLayers } from "./strip.ts";

export interface SeenBattle {
	/** Those that are down, and all there are; none while somebody else's board is looked at. */
	readonly down: number | undefined;
	readonly of: number | undefined;
	/** None in a leader's battle: its page doesn't say. */
	readonly round: number | undefined;
	readonly life: number | undefined;
	/** What is left of the leader, in hundredths; none in any other battle. */
	readonly leader: number | undefined;
	readonly isLeaders: boolean;
	readonly strip: readonly SeenLayers[];
}

/** In units from the page's upper middle: where a battle says how many are down, and where a leader's does. */
const DOWN = { x: -46, y: 28, width: 146, height: 36 } as const;
const LEADERS = { x: -250, y: 30, width: 122, height: 34 } as const;
const LEADERS_LIFE = { x: 262, y: 30, width: 68, height: 38 } as const;
/** The leader's life: from where to where, and how far down. */
const BAR = { left: -63, right: 193, y: 48.5 } as const;

const boxOf = (p: Pixels, { unit, right, top }: Frame, box: Box): Box => ({
	x: (p.width - right) / 2 + box.x * unit,
	y: top + box.y * unit,
	width: box.width * unit,
	height: box.height * unit,
});

/** The battle on the picture; nothing when it shows none. */
export function readBattle(p: Pixels, looks: Looks, frame: Frame): SeenBattle | undefined {
	const plain = readShare(p, boxOf(p, frame, DOWN), BRIGHTEST);
	const leaders = plain === undefined ? readShare(p, boxOf(p, frame, LEADERS), BRIGHTEST) : undefined;
	const share = plain ?? leaders;
	if (share === undefined) return undefined;
	const isLeaders = plain === undefined;
	const isOthers = looksOn(p, frame);
	const life = boxOf(p, frame, LEADERS_LIFE);
	return {
		down: isOthers ? undefined : share.part,
		of: isOthers ? undefined : share.whole,
		round: isLeaders ? undefined : matchLine(p, frame).round,
		life: isLeaders
			? (readNumber(p, life, LIGHT) ?? readNumber(p, life, BRIGHTEST))?.value
			: matchLine(p, frame).life,
		leader: isLeaders ? barOf(p, frame) : undefined,
		isLeaders,
		strip: isOthers ? [] : readStrip(p, looks, frame),
	};
}

const CELLS = 100;
/** How bright the filled part is at least, and how many cells may be out of place: sparks fly over it. */
const FILLED = 120;
const STRAY = 8;

/** How much of the leader's bar is filled; nothing where that isn't plain to see. */
function barOf(p: Pixels, frame: Frame): number | undefined {
	const box = boxOf(p, frame, { x: BAR.left, y: BAR.y - 2, width: BAR.right - BAR.left, height: 4 });
	const cells = look(p, box, CELLS, BRIGHTEST, 1);
	let best = { at: 0, wrong: CELLS };
	let wrong = cells.filter((cell) => cell >= FILLED).length;
	for (let at = 0; ; at++) {
		if (wrong < best.wrong) best = { at, wrong };
		if (at === CELLS) break;
		wrong += cells[at]! >= FILLED ? -1 : 1;
	}
	return best.wrong > STRAY ? undefined : best.at;
}

/** Beside the name of whose board is shown: far enough out for no letter to stand there. Units from the lower middle. */
const NAMED = { at: [-222, -205, -190, 190, 205, 222], y: 157 } as const;
const COLOURED = 60;

/** Whether somebody else's board is shown: their name stands on a strong colour, the player's own on a dark ground. */
function looksOn(p: Pixels, { unit, right, bottom }: Frame): boolean {
	const y = Math.round(p.height - bottom - NAMED.y * unit);
	const strong = NAMED.at.filter((dx) => {
		const at = (y * p.width + Math.round((p.width - right) / 2 + dx * unit)) * 4;
		const [r, g, b] = [p.data[at] ?? 0, p.data[at + 1] ?? 0, p.data[at + 2] ?? 0];
		// Blue or green; the ground of some maps is as strong a brown.
		return Math.max(g, b) - r > COLOURED;
	});
	return strong.length >= NAMED.at.length - 1;
}

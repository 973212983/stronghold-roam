// Reads the page a match begins with (战场情报, 简报): which bonds are in it and which are left out, its leader and the
// foes it has more of, and how hard it is by the colour of its name.
//
// The bonds are found as discs of one of two colours, so it works at any size and wherever the window is on the
// picture; everything else is measured from the bonds.
import { type Blob, blobs } from "./blobs.ts";
import { GLYPH, type Looks, ROUND } from "./looks.ts";
import {
	alike,
	around,
	better,
	closest,
	evened,
	type Known,
	LIGHT,
	look,
	type Match,
	middle,
	NOTHING,
	type Pixels,
} from "./pixels.ts";

export interface SeenBond extends Match {
	/** In the match; else left out of it. */
	readonly lit: boolean;
	readonly x: number;
	readonly y: number;
}

export type Difficulty = "standard" | "hard" | "harder" | "hardest";

export interface SeenBriefing {
	readonly bonds: readonly SeenBond[];
	/** The leader's enemy; `null` where it can't be read. */
	readonly leader: string | null;
	readonly foes: readonly string[];
	readonly difficulty: Difficulty | null;
	/** The page of a match played alone. */
	readonly alone: boolean;
}

/** A disc's glyph fills this much of it, and an icon has this many of a disc's radius to a pixel of its own. */
export const GLYPH_HALF = 0.8;
export const GLYPH_SCALE = 0.0133;

/** The fewest bonds that make a page a briefing. */
const FEWEST = 8;

interface Disc {
	readonly x: number;
	readonly y: number;
	readonly r: number;
}

const isLit = (r: number, g: number, b: number) => g > 105 && r < g * 0.45 && b > g * 0.6 && b < g * 0.95;
const isGrey = (r: number, g: number, b: number) =>
	g >= 42 && g <= 84 && g - r >= 12 && g - r <= 34 && b > r + 4 && b <= g + 2;

/** The round spots of a colour, looked for on a grid of about 540 rows. */
function discs(p: Pixels, is: typeof isLit, fullness: number): Disc[] {
	const step = Math.max(1, p.height / 540);
	const across = Math.floor(p.width / step);
	const down = Math.floor(p.height / step);
	const set = new Uint8Array(across * down);
	for (let y = 0; y < down; y++) {
		const row = Math.floor(y * step) * p.width;
		for (let x = 0; x < across; x++) {
			const at = (row + Math.floor(x * step)) * 4;
			if (is(p.data[at]!, p.data[at + 1]!, p.data[at + 2]!)) set[y * across + x] = 1;
		}
	}
	const round = ({ width, height, cells }: Blob) => {
		const full = cells / (width * height);
		const longer = Math.max(width, height) / Math.min(width, height);
		return width >= 24 && height >= 24 && width <= 90 && longer <= 1.2 && full >= fullness && full <= 0.88;
	};
	return blobs(set, across)
		.filter(round)
		.map(({ left, top, width, height }) => ({
			x: (left + width / 2) * step,
			y: (top + height / 2) * step,
			r: ((width + height) / 4) * step,
		}));
}

const NUDGES = [
	[-1, 0],
	[1, 0],
	[0, -1],
	[0, 1],
	[-1, -1],
	[1, 1],
	[-1, 1],
	[1, -1],
] as const;

/** Rows of places, each with where its bonds stand. */
interface Row {
	readonly y: number;
	readonly xs: number[];
}

/** The steps between a row's neighbours. */
const stepsOf = (xs: readonly number[], r: number) => {
	const sorted = xs.toSorted((a, b) => a - b);
	return sorted
		.slice(1)
		.map((x, i) => x - sorted[i]!)
		.filter((step) => step > r * 2.2 && step < r * 3.6);
};

/** The briefing on the picture, if it shows one. */
export function readBriefing(p: Pixels, looks: Looks): SeenBriefing | undefined {
	const bright = discs(p, isLit, 0.4);
	if (bright.length < FEWEST) return undefined;
	const r = middle(bright.map((disc) => disc.r))!;
	const lit = bright.filter((disc) => Math.abs(disc.r - r) < r * 0.15);
	const found: SeenBond[] = [];

	const at = (x: number, y: number, on: boolean, size: number): SeenBond => {
		const box = around(x, y, GLYPH_HALF * r * size);
		const cells = look(p, box, GLYPH, on ? (_r, g) => 255 - g : (_r, g) => g);
		return { ...closest(evened(cells, ROUND), looks.bonds), lit: on, x, y };
	};
	/** The best look at a place: a little moved, and a little larger or smaller. */
	const best = (x: number, y: number, on: boolean) => {
		let one = at(x, y, on, 1);
		if (one.score < 0.35) return one;
		const nudge = 0.045 * r;
		for (const [dx, dy] of NUDGES) one = better(one, at(x + dx * nudge, y + dy * nudge, on, 1)) as SeenBond;
		for (const size of [0.96, 1.04]) one = better(one, at(one.x, one.y, on, size)) as SeenBond;
		return one;
	};
	const add = (x: number, y: number, on: boolean) => {
		if (found.some((one) => Math.hypot(one.x - x, one.y - y) < r * 0.8)) return;
		const one = best(x, y, on);
		if (one.score > 0.55 && one.gap > 0.1) found.push(one);
	};

	for (const disc of lit) add(disc.x, disc.y, true);
	if (found.length < FEWEST) return undefined;
	const grey = discs(p, isGrey, 0.22).filter((disc) => disc.r > r * 0.6 && disc.r < r * 1.05);
	for (const disc of grey) add(disc.x, disc.y, false);
	// A bond left out is dark on dark, and often no spot of its own: it is looked for beside the others in its row.
	const rows: Row[] = [];
	for (const disc of [...lit, ...grey.filter((one) => one.r > r * 0.78)]) {
		const row = rows.find(({ y }) => Math.abs(y - disc.y) < r * 0.3);
		if (row === undefined) rows.push({ y: disc.y, xs: [disc.x] });
		else row.xs.push(disc.x);
	}
	const usual = middle(rows.flatMap(({ xs }) => stepsOf(xs, r))) ?? r * 2.7;
	for (const { y, xs } of rows) {
		const step = middle(stepsOf(xs, r)) ?? usual;
		for (const from of xs)
			for (const k of [-1, 1, 2, 3, 4, 5]) {
				const x = from + k * step;
				if (x > r && x < p.width * 0.72) add(x, y, false);
			}
	}

	const bonds = [...Map.groupBy(found, ({ id }) => id).values()].map((ones) =>
		ones.reduce((a, b) => (b.score > a.score ? b : a)),
	);
	return { bonds, ...besides(p, looks, bonds, r) };
}

/** What stands beside the bonds, measured from them: the leader's picture, the foes' signs, the difficulty's name. */
function besides(p: Pixels, looks: Looks, bonds: readonly SeenBond[], r: number): Omit<SeenBriefing, "bonds"> {
	const rows = new Map<number, number[]>();
	for (const { x, y } of bonds) {
		const row = [...rows.keys()].find((other) => Math.abs(other - y) < r * 0.4) ?? y;
		rows.set(row, [...(rows.get(row) ?? []), x]);
	}
	const longest = [...rows.values()].reduce((a, b) => (b.length > a.length ? b : a)).toSorted((a, b) => a - b);
	const from = longest[0]!;
	const wide = longest.at(-1)! - from;
	const unit = wide / Math.max(1, Math.round(wide / (r * 2.7)));
	const top = Math.min(...rows.keys());

	let leader = { id: "", score: -1, gap: 0, y: 0, alone: false };
	// The page of a match played alone has its bonds in two groups, the leader a little higher beside them.
	for (const [dy, alone] of [
		[1.71, false],
		[1.48, true],
	] as const)
		for (const ey of [-0.04, 0, 0.04])
			for (const ex of [-0.05, 0, 0.05]) {
				const y = top + (dy + ey) * unit;
				const one = closest(
					evened(look(p, around(from + (10.7 + ex) * unit, y, 0.54 * unit), GLYPH, LIGHT)),
					looks.leaders,
				);
				if (one.score > leader.score) leader = { ...one, y, alone };
			}
	if (leader.score < 0.6)
		return { leader: null, foes: [], difficulty: difficultyOf(p, from, top, unit), alone: false };
	const foes = [0.965, 1.545, 2.125].flatMap((down) => {
		const one = foeAt(p, looks.foes, from + 10.3 * unit, leader.y + down * unit, unit);
		return one.gap > 0.3 ? [one.id] : [];
	});
	return {
		leader: leader.id,
		foes: [...new Set(foes)],
		difficulty: difficultyOf(p, from, top, unit),
		alone: leader.alone,
	};
}

/** The foes' signs share a frame: they are told by what is left without it. */
const framed = new WeakMap<readonly Known[], { readonly frame: Float32Array; readonly signs: readonly Known[] }>();
function signsOf(known: readonly Known[]) {
	let made = framed.get(known);
	if (made === undefined) {
		const sum = new Float32Array(GLYPH * GLYPH);
		for (const { look: one } of known) for (let i = 0; i < sum.length; i++) sum[i]! += one[i];
		const frame = evened(sum);
		made = { frame, signs: known.map((one) => ({ id: one.id, look: without(one.look, frame) })) };
		framed.set(known, made);
	}
	return made;
}
const without = (one: Float32Array, frame: Float32Array) => {
	const share = alike(one, frame);
	return evened(one.map((cell, i) => cell - share * frame[i]!));
};

/** The foe's sign at a place; nothing where there is none (a match has two or three). */
function foeAt(p: Pixels, known: readonly Known[], x: number, y: number, unit: number): Match {
	const { frame, signs } = signsOf(known);
	let best = 0.6;
	let seen: Float32Array | undefined;
	const nudges = [-0.04, -0.02, 0, 0.02, 0.04];
	for (const half of [0.21, 0.22, 0.23])
		for (const dy of nudges)
			for (const dx of nudges) {
				const one = evened(look(p, around(x + dx * unit, y + dy * unit, half * unit), GLYPH, LIGHT));
				const { score } = closest(one, known);
				if (score > best) {
					best = score;
					seen = one;
				}
			}
	return seen === undefined ? NOTHING : closest(without(seen, frame), signs);
}

/** The colour of the difficulty's name, over the bonds. */
function difficultyOf(p: Pixels, from: number, top: number, unit: number): Difficulty | null {
	const counts = new Map<Difficulty, number>();
	const step = Math.max(1, Math.round(p.height / 540));
	// The name stands above the first row, near the page's left edge.
	for (let y = Math.max(0, top - 2.9 * unit) | 0; y < top - 1.8 * unit; y += step)
		for (let x = Math.max(0, from - 0.6 * unit) | 0; x < from + 3 * unit; x += step) {
			const at = ((y | 0) * p.width + (x | 0)) * 4;
			const kind = kindOf(p.data[at]!, p.data[at + 1]!, p.data[at + 2]!);
			if (kind !== undefined) counts.set(kind, (counts.get(kind) ?? 0) + 1);
		}
	const [most, next] = [...counts].toSorted(([, a], [, b]) => b - a);
	return most !== undefined && most[1] >= 20 && most[1] > (next?.[1] ?? 0) * 2 ? most[0] : null;
}

function kindOf(red: number, green: number, blue: number): Difficulty | undefined {
	const max = Math.max(red, green, blue);
	const min = Math.min(red, green, blue);
	if (max <= 190 || min >= max * 0.35 || max !== red) return undefined;
	const hue = ((((green - blue) / (max - min)) * 60 + 540) % 360) - 180;
	if (hue >= 29 && hue <= 44) return "standard";
	if (hue >= 13 && hue <= 25) return "hard";
	if (hue >= 0 && hue <= 9) return "harder";
	return hue >= -20 && hue <= -6 ? "hardest" : undefined;
}

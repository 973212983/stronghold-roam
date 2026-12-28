// Where operators stand on the board: the rest's page shows a sign with the tier over each of them, always the same
// size and drawn above all else, and the game's camera hangs in one place. So every sign has its place on the picture,
// and only those places are looked at. An orange arrow at an operator's feet says which way they face.
import type { Frame } from "./frame.ts";
import type { Pixels } from "./pixels.ts";

/** The two pages of a rest: with the shop below the board, and with it put away. */
export type View = "shop" | "board";
export type Way = "right" | "up" | "left" | "down";

/** One who stands on the picture. Columns count to the right, rows away from the player. */
export interface Stander {
	/** `undefined` where something covers their sign and only their arrow shows. */
	readonly tier: number | undefined;
	readonly col: number;
	readonly row: number;
	/** Beside the board (整备区), not on it. */
	readonly isBench: boolean;
	/** Which way they face; none where their arrow is covered, or for a thing that has none. */
	readonly faces: Way | undefined;
	/** The middle of their feet, in pixels, and how large they are drawn there: `1` is beside the board. */
	readonly x: number;
	readonly y: number;
	readonly size: number;
}

/** The camera of the season's maps, in tiles: how far before the board's first row, and how high. */
const CAMERAS: Readonly<Record<View, { readonly before: number; readonly up: number }>> = {
	shop: { before: 6.82, up: 11.757 },
	board: { before: 4.82, up: 10.257 },
};
/** It looks down by thirty degrees less than straight, and sees forty degrees from top to bottom. */
const LEAN = Math.PI / 6;
const [COS, SIN] = [Math.cos(LEAN), Math.sin(LEAN)];
const FAR = 540 / Math.tan((20 * Math.PI) / 180);
/** How high a high place is, in tiles. */
const HIGH = 0.3934;
/** A sign from the middle of its tile, half its size, and half of the dark in it; in units of the game's pages. */
const SIGN = { left: 46, above: 127.5, half: 19.6, inner: 15.1 } as const;
/** How large a tile is beside the board, in units. */
const BENCH_TILE = 121.4;
const BENCH = -2;
/** The row between it and the board holds only what operators may carry. */
const ROWS = [BENCH, 0, 1, 2, 3, 4] as const;
const COLUMNS = 9;
/**
 * How far a map's tiles are moved from the picture's middle, in tiles: on most maps the middle of one or a line between
 * two is there. The others are tried where these show next to nobody.
 */
const SHIFTS = [0, 0.5] as const;
const OTHER_SHIFTS = [0.1, 0.2, 0.3, 0.4, 0.6, 0.7, 0.8, 0.9] as const;
const FEW = 3;

/** What a unit of the game's pages and a pixel of its board come to on this picture. */
interface Scene {
	readonly view: View;
	/** The board's own scale: it doesn't grow with a player's setting, the signs on it do. */
	readonly scale: number;
	readonly sign: number;
	readonly middleX: number;
	readonly middleY: number;
}
function sceneOf(p: Pixels, { unit, right, top, bottom }: Frame, view: View): Scene {
	const [width, height] = [p.width - right, p.height - top - bottom];
	return { view, scale: height / 1080, sign: unit, middleX: width / 2, middleY: top + height / 2 };
}

/** The middle of a tile on the picture, and how wide it is there. */
function tileAt({ view, scale, middleX, middleY }: Scene, col: number, row: number, isHigh: boolean) {
	const { before, up } = CAMERAS[view];
	const height = up - (isHigh ? HIGH : 0);
	const away = row + before;
	const depth = height * COS + away * SIN;
	const tile = (FAR / depth) * scale;
	return { x: middleX + col * tile, y: middleY - ((away * COS - height * SIN) * FAR * scale) / depth, tile };
}

const brightest = (data: Pixels["data"], at: number) => Math.max(data[at]!, data[at + 1]!, data[at + 2]!);

/** Points along a sign's edge, as parts of its half. */
const ALONG = [-0.55, -0.28, 0, 0.28, 0.55] as const;
/** So much brighter is the edge than the dark in it; so dark is that; and so many points may be covered. */
const EDGE = 14;
const DARK = 125;
const COVERED = 2;

/** How clearly a sign has its middle here; `0`: there is none. */
function signAt(p: Pixels, x: number, y: number, outer: number, inner: number): number {
	const { width, height, data } = p;
	if (x - outer < 0 || y - outer < 0 || x + outer >= width || y + outer >= height) return 0;
	let sum = 0;
	let missed = 0;
	const look = (dx: number, dy: number, ix: number, iy: number) => {
		const dark = brightest(data, ((y + iy) * width + x + ix) * 4);
		const gap = brightest(data, ((y + dy) * width + x + dx) * 4) - dark;
		if (gap < EDGE || dark > DARK) missed++;
		else sum += gap;
	};
	for (const part of ALONG) {
		const k = Math.round(part * outer);
		look(k, -outer, k, -inner);
		look(k, outer, k, inner);
		look(-outer, k, -inner, k);
		look(outer, k, inner, k);
		if (missed > COVERED) return 0;
	}
	return sum / (ALONG.length * 4);
}

/** The strokes a line across a numeral meets. */
function strokes(p: Pixels, x: number, y: number, half: number, cut: number): number {
	let count = 0;
	let isIn = false;
	for (let i = -half; i <= half; i++) {
		const isOn = brightest(p.data, (y * p.width + x + i) * 4) > cut;
		if (isOn && !isIn) count++;
		isIn = isOn;
	}
	return count;
}

/** The tier a sign tells: by its strokes, and by the colour each tier has. */
function tierAt(p: Pixels, x: number, y: number, sign: number): number | undefined {
	const [across, down] = [Math.round(13 * sign), Math.round(9 * sign)];
	let low = 255;
	let high = 0;
	for (let j = -down; j <= down; j++)
		for (let i = -across; i <= across; i++) {
			const value = brightest(p.data, ((y + j) * p.width + x + i) * 4);
			low = Math.min(low, value);
			high = Math.max(high, value);
		}
	if (high - low < 30) return undefined;
	const cut = low + (high - low) * 0.6;
	const [red, green, blue] = [0, 1, 2].map((c) => {
		let sum = 0;
		for (let j = -down; j <= down; j++)
			for (let i = -across; i <= across; i++) {
				const at = ((y + j) * p.width + x + i) * 4;
				if (brightest(p.data, at) > cut) sum += p.data[at + c]!;
			}
		return sum;
	}) as [number, number, number];
	const upper = strokes(p, x, y - Math.round(7 * sign), across, cut);
	const lower = strokes(p, x, y + Math.round(6.5 * sign), across, cut);
	const most = Math.max(red, green, blue);
	const reach = most - Math.min(red, green, blue);
	if (reach / most < 0.35) return upper === lower && (upper === 1 || upper === 2) ? upper : undefined;
	const hue =
		most === red
			? ((green - blue) / reach) * 60
			: most === green
				? 120 + ((blue - red) / reach) * 60
				: 240 + ((red - green) / reach) * 60;
	if (hue > 140 && hue < 176) return upper === 3 && lower === 3 ? 3 : undefined;
	if (hue >= 176 && hue < 205) return upper >= 2 ? 4 : undefined;
	if (hue >= 36 && hue < 62) return upper === 2 ? 5 : undefined;
	return hue > 10 && hue < 36 && upper >= 2 ? 6 : undefined;
}

const WAYS = [
	["right", 1, 0],
	["up", 0, 1],
	["left", -1, 0],
	["down", 0, -1],
] as const;
/** How far from the middle of a tile its arrow lies. */
const ARROW = 0.36;

/** Which way the arrow at a tile's middle points: only where one side has clearly more of its orange. */
const wayAt = (p: Pixels, scene: Scene, col: number, row: number, isHigh: boolean): Way | undefined =>
	arrowAt(p, scene, col, row, isHigh)?.way;

/**
 * How far to both sides an arrow up or down is looked for, in tiles; and the wider look where nothing else tells of
 * anybody: who faces the player hides the middle of it.
 */
const ACROSS = 0.19;
const WIDE = 0.27;

/** The arrow, with how much of the tile is of its orange. */
function arrowAt(p: Pixels, scene: Scene, col: number, row: number, isHigh: boolean, across = ACROSS) {
	const found = WAYS.map(([way, dx, dy]) => {
		const { x, y, tile } = tileAt(scene, col + dx * ARROW, row + dy * ARROW, isHigh);
		const half = Math.round(tile * (dx === 0 ? ACROSS : 0.16));
		const wide = Math.round(tile * (dx === 0 ? across : 0.16));
		let count = 0;
		for (let j = -half; j <= half; j++)
			for (let i = -wide; i <= wide; i++) {
				const [u, v] = [Math.round(x) + i, Math.round(y) + j];
				if (u < 0 || v < 0 || u >= p.width || v >= p.height) continue;
				const at = (v * p.width + u) * 4;
				const [red, green, blue] = [p.data[at]!, p.data[at + 1]!, p.data[at + 2]!];
				if (red > 95 && green > red * 0.5 && green < red * 0.68 && blue < red * 0.16) count++;
			}
		return { way, part: count / (tile * tile) };
	}).toSorted((a, b) => b.part - a.part);
	const [first, second] = found as [(typeof found)[0], (typeof found)[0]];
	return first.part > 0.0022 && first.part > second.part * 1.8 ? first : undefined;
}

interface Found extends Stander {
	/** How clearly the sign is seen. */
	readonly clear: number;
}

/** Who stands on a tile that is high or on the ground. */
function standerAt(
	p: Pixels,
	scene: Scene,
	col: number,
	shift: number,
	row: number,
	isHigh: boolean,
): Found | undefined {
	const { sign, scale } = scene;
	const { x, y, tile } = tileAt(scene, col + shift, row, isHigh);
	const [middleX, middleY] = [Math.round(x - SIGN.left * sign), Math.round(y - SIGN.above * sign)];
	const near = Math.max(3, Math.round(4 * scale));
	const half = SIGN.half * sign;
	let [clear, signX, signY] = [0, 0, 0];
	// A sign's edge is a pixel or two wide: where it falls between two of them, either may show it.
	for (const outer of new Set([Math.floor(half), Math.ceil(half)])) {
		const inner = outer - Math.round((SIGN.half - SIGN.inner) * sign);
		for (let dy = -near; dy <= near; dy++)
			for (let dx = -near; dx <= near; dx++) {
				const found = signAt(p, middleX + dx, middleY + dy, outer, inner);
				if (found > clear) [clear, signX, signY] = [found, middleX + dx, middleY + dy];
			}
	}
	const tier = clear === 0 ? undefined : tierAt(p, signX, signY, sign);
	if (tier === undefined) return undefined;
	const isBench = row === BENCH;
	return {
		clear,
		tier,
		col,
		row,
		isBench,
		faces: isBench ? undefined : wayAt(p, scene, col + shift, row, isHigh),
		x: signX + SIGN.left * sign,
		y: signY + SIGN.above * sign,
		size: tile / (BENCH_TILE * scene.scale),
	};
}

function allWith(p: Pixels, scene: Scene, shift: number): Found[] {
	const found: Found[] = [];
	for (const row of ROWS)
		for (let col = -COLUMNS; col <= COLUMNS; col++) {
			const high = standerAt(p, scene, col, shift, row, true);
			const ground = row === BENCH ? undefined : standerAt(p, scene, col, shift, row, false);
			const one = (high?.clear ?? 0) > (ground?.clear ?? 0) ? high : ground;
			if (one !== undefined) found.push(one);
		}
	return found;
}
/** The rows whose signs the bonds at the top of the page may cover. */
const COVERED_FROM = 2;
/** Where no sign shows but an arrow does: whoever is known by their look may stand there. */
function arrowsWith(p: Pixels, scene: Scene, shift: number, known: readonly Found[]): Stander[] {
	const found: Stander[] = [];
	for (let row = COVERED_FROM; row <= ROWS.at(-1)!; row++)
		for (let col = -COLUMNS; col <= COLUMNS; col++) {
			if (known.some((one) => one.col === col && one.row === row)) continue;
			for (const isHigh of [false, true]) {
				const faces = wayAt(p, scene, col + shift, row, isHigh);
				if (faces === undefined) continue;
				const { x, y, tile } = tileAt(scene, col + shift, row, isHigh);
				found.push({
					tier: undefined,
					col,
					row,
					isBench: false,
					faces,
					x,
					y,
					size: tile / (BENCH_TILE * scene.scale),
				});
			}
		}
	return found;
}
interface Seen {
	readonly shift: number;
	readonly found: readonly Found[];
}
const more = (a: Seen, b: Seen) => (b.found.length > a.found.length ? b : a);

/** Everyone who stands on the picture, as `view` shows it. */
export function readStanders(p: Pixels, frame: Frame, view: View): readonly Stander[] {
	const scene = sceneOf(p, frame, view);
	const at = (shift: number): Seen => ({ shift, found: allWith(p, scene, shift) });
	const usual = SHIFTS.map(at).reduce(more);
	const { shift, found } = usual.found.length >= FEW ? usual : [usual, ...OTHER_SHIFTS.map(at)].reduce(more);
	if (found.length === 0) return [];
	return [...found.map(({ clear: _, ...stander }) => stander), ...arrowsWith(p, scene, shift, found)];
}

/** On a page without signs: whoever stands on the board has an arrow. Who stands beside it has none, and isn't found. */
export function readArrows(p: Pixels, frame: Frame): readonly Stander[] {
	const scene = sceneOf(p, frame, "board");
	const at = (shift: number) => {
		const found: Stander[] = [];
		let clear = 0;
		for (const row of ROWS)
			for (let col = -COLUMNS; col <= COLUMNS && row !== BENCH; col++) {
				const [ground, high] = [false, true].map((isHigh) => ({
					isHigh,
					arrow: arrowAt(p, scene, col + shift, row, isHigh, WIDE),
				})) as [Tried, Tried];
				const { isHigh, arrow } = (high.arrow?.part ?? 0) > (ground.arrow?.part ?? 0) ? high : ground;
				if (arrow === undefined) continue;
				clear += arrow.part;
				const { x, y, tile } = tileAt(scene, col + shift, row, isHigh);
				const size = tile / (BENCH_TILE * scene.scale);
				found.push({ tier: undefined, col, row, isBench: false, faces: arrow.way, x, y, size });
			}
		return { found, clear };
	};
	// Between two tiles an arrow of one looks like a smaller one of the other.
	const clearest = (shifts: readonly number[]) => shifts.map(at).reduce((a, b) => (b.clear > a.clear ? b : a));
	const usual = clearest(SHIFTS);
	return usual.found.length > 0 ? usual.found : clearest(OTHER_SHIFTS).found;
}
interface Tried {
	readonly isHigh: boolean;
	readonly arrow: ReturnType<typeof arrowAt>;
}

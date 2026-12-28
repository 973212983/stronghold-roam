// Reads a number on the screen: its strokes are cut out, and each is compared with the digits of a few open fonts like
// the game's (`digit-looks.ts`). A Roman numeral (the shop's level) is told by the shape of its strokes alone, since
// every look of the shop draws it in its own way.
import { type Blob, blobs } from "./blobs.ts";
import { DIGIT_ACROSS, DIGIT_DOWN, DIGITS } from "./digit-looks.ts";
import { alike, type Box, evened, LIGHT, look, type Pixels, type Value } from "./pixels.ts";

export interface SeenNumber {
	readonly value: number;
	/** How sure its least sure digit is. */
	readonly score: number;
}

/** Below this a stroke is no digit. */
const SURE = 0.45;

/** How far a number in the middle of its box may be off it, against its height. */
const OFF_MIDDLE = 0.22;
/** Two digits stand no farther from each other, against their height. */
const HOLE = 0.5;
/** A digit this sure needs no other look. */
const CLEAR = 0.6;
/** By how much a look at less must be surer to count more. */
const SURER = 0.03;

/**
 * The number written across the box's middle: one that seems to stand beside it has lost a digit, grown together with
 * what is around it. The brighter the part that is looked at, the more they part.
 */
export function readMiddled(p: Pixels, box: Box, value: Value): SeenNumber | undefined {
	const cut = cutOut(p, box, value);
	if (cut === undefined) return undefined;
	let best: { readonly digits: readonly Digit[]; readonly score: number } | undefined;
	for (const share of [0, 0.2, 0.35, 0.5, 0.6]) {
		const { digits, merged } = digitsOver(cut, cut.from + (cut.bright - cut.from) * share, false);
		const [first, last] = [digits[0], digits.at(-1)];
		if (first === undefined || last === undefined) continue;
		const middle = (first.stroke.left + last.stroke.left + last.stroke.width) / 2;
		const { height } = last.stroke;
		if (Math.abs(middle - cut.across / 2) > height * OFF_MIDDLE) continue;
		// A hole between two is where a third one stands.
		const isWhole = digits.every(({ stroke }, i) => {
			const before = digits[i - 1]?.stroke;
			return before === undefined || stroke.left - before.left - before.width < height * HOLE;
		});
		if (!isWhole) continue;
		const score = Math.min(...digits.map((digit) => digit.score));
		if (
			digits.length > (best?.digits.length ?? 0) ||
			(digits.length === best?.digits.length && score > best.score + SURER)
		)
			best = { digits, score };
		if (!merged && score > CLEAR) break;
	}
	return best && { value: Number(best.digits.map(({ id }) => id).join("")), score: best.score };
}

/** Whether question marks stand in the box in place of a number: something stands right above a dot. */
export function isAsked(p: Pixels, box: Box, value: Value): boolean {
	const cut = cutOut(p, box, value);
	if (cut === undefined) return false;
	const { cells, across, down, from } = cut;
	const marks = blobs(
		Uint8Array.from(cells, (cell) => (cell >= from ? 1 : 0)),
		across,
	).filter(({ left, top, width, height }) => left > 0 && top > 0 && left + width < across && top + height < down);
	return marks.some(
		(dot) =>
			dot.height <= down * 0.2 &&
			dot.width <= dot.height * 1.6 &&
			dot.height <= dot.width * 1.6 &&
			marks.some(({ left, top, width, height }) => {
				const middle = dot.left + dot.width / 2;
				const gap = dot.top - (top + height);
				return (
					height > dot.height * 1.8 &&
					height < down * 0.7 &&
					gap >= 0 &&
					gap <= dot.height * 1.2 &&
					middle > left &&
					middle < left + width
				);
			}),
	);
}

/** The number that stands in the box, light on dark by `value`; `middled` where it stands in the middle of a sign. */
export function readNumber(p: Pixels, box: Box, value: Value, middled = false): SeenNumber | undefined {
	const cut = cutOut(p, box, value);
	if (cut === undefined) return undefined;
	let best: { readonly digits: readonly Digit[]; readonly score: number } | undefined;
	// Digits may run together with each other or with what is around them: seen with only what is brightest, they part.
	for (const share of [0, 0.35, 0.6]) {
		const { digits, merged } = digitsOver(cut, cut.from + (cut.bright - cut.from) * share, middled);
		const score = Math.min(1, ...digits.map((digit) => digit.score));
		if (digits.length > (best?.digits.length ?? 0) || (digits.length === best?.digits.length && score > best.score))
			best = { digits, score };
		if (!merged && digits.length > 0) break;
	}
	return best && { value: Number(best.digits.map(({ id }) => id).join("")), score: best.score };
}

/** A box's cells, where light and dark part in it, and its brightest. */
interface Cut {
	readonly cells: Float32Array;
	readonly across: number;
	readonly down: number;
	readonly from: number;
	readonly bright: number;
}
function cutOut(p: Pixels, box: Box, value: Value): Cut | undefined {
	const across = Math.round(box.width);
	const down = Math.round(box.height);
	if (across < 8 || down < 8) return undefined;
	const cells = new Float32Array(across * down);
	const left = Math.round(box.x);
	const top = Math.round(box.y);
	for (let y = Math.max(0, -top); y < down && top + y < p.height; y++)
		for (let x = Math.max(0, -left); x < across && left + x < p.width; x++) {
			const at = ((top + y) * p.width + left + x) * 4;
			cells[y * across + x] = value(p.data[at]!, p.data[at + 1]!, p.data[at + 2]!, 255);
		}
	const from = threshold(cells);
	if (from === undefined) return undefined;
	return { cells, across, down, from, bright: cells.reduce((most, cell) => Math.max(most, cell)) };
}

/** So many of so many, `12/34`. */
export interface SeenShare {
	readonly part: number;
	readonly whole: number;
}

/** The stroke between them, as a digit's look: one line from the upper right to the lower left. */
const SLASH_ASPECT = 0.48;
const SLASH: (typeof DIGITS)[number] = {
	id: "/",
	aspect: SLASH_ASPECT,
	look: evened(
		Float32Array.from({ length: DIGIT_ACROSS * DIGIT_DOWN }, (_, i) => {
			const x = ((i % DIGIT_ACROSS) + 0.5) / DIGIT_ACROSS;
			const y = (Math.floor(i / DIGIT_ACROSS) + 0.5) / DIGIT_DOWN;
			return Math.max(0, 1 - Math.max(0, Math.abs(x - (0.85 - 0.7 * y)) - 0.1) * 8);
		}),
	),
};
const WITH_SLASH = [...DIGITS, SLASH];

/** Two numbers with a stroke between them, the first no larger than the second; nothing where that isn't clear. */
export function readShare(p: Pixels, box: Box, value: Value): SeenShare | undefined {
	const cut = cutOut(p, box, value);
	if (cut === undefined) return undefined;
	for (const share of [0, 0.35, 0.6]) {
		const { digits } = digitsOver(cut, cut.from + (cut.bright - cut.from) * share, false, WITH_SLASH);
		const found = /^(\d{1,3})\/(\d{1,3})$/.exec(digits.map(({ id }) => id).join(""));
		const [part, whole] = [Number(found?.[1]), Number(found?.[2])];
		if (found !== null && whole > 0 && part <= whole) return { part, whole };
	}
	return undefined;
}

interface Digit {
	readonly id: string;
	readonly score: number;
	readonly stroke: Pick<Blob, "left" | "width" | "height">;
}

/** The digits among what is brighter than `cut`; `merged` when something there is as high as a digit and too wide. */
function digitsOver(
	{ cells, across, down }: Cut,
	cut: number,
	middled: boolean,
	known = DIGITS,
): { readonly digits: readonly Digit[]; readonly merged: boolean } {
	const high = blobs(
		Uint8Array.from(cells, (cell) => (cell >= cut ? 1 : 0)),
		across,
	).filter(({ height, top }) => height >= down * 0.38 && height <= down * 0.95 && top > 0 && top + height < down);
	const read = high
		.filter(({ width, height }) => width <= height * 1.05 && width >= height * 0.12)
		.toSorted((a, b) => a.left - b.left)
		.map((stroke) => ({ stroke, ...digitOf(cells, across, down, stroke, known) }))
		.filter(({ score }) => score >= SURE);
	const last = read.at(-1);
	const merged = read.length < high.length || high.length === 0;
	if (last === undefined) return { digits: [], merged };
	const hidden = middled ? besideOf(cells, across, down, read[0]!.stroke, last.stroke) : undefined;
	return { digits: hidden === undefined ? read : [...read, hidden], merged };
}

/**
 * A number stands in the middle of its sign. One that stands left of it has another digit to its right, grown together
 * with the sign's rim: it is looked for where it must be, as high as the others.
 */
function besideOf(cells: Float32Array, across: number, down: number, first: Blob, last: Blob) {
	const { top, height } = last;
	const end = last.left + last.width;
	if (across / 2 - (first.left + end) / 2 < height * 0.25) return undefined;
	let best: Digit = { id: "", score: -1, stroke: last };
	for (const digit of DIGITS) {
		const width = digit.aspect * height;
		for (let gap = 0.08; gap <= 0.4; gap += 0.04) {
			const left = end + gap * height;
			if (left + width > across) break;
			const score = alike(cellsOf(cells, across, down, { left, top, width, height }), digit.look);
			if (score > best.score) best = { id: digit.id, score, stroke: { left, width, height } };
		}
	}
	return best.score > 0.6 ? best : undefined;
}

/** Where light and dark part best (Otsu); nothing in a box of one colour. */
function threshold(cells: Float32Array): number | undefined {
	let min = Number.POSITIVE_INFINITY;
	let max = Number.NEGATIVE_INFINITY;
	for (const cell of cells) {
		if (cell < min) min = cell;
		if (cell > max) max = cell;
	}
	if (max - min < 60) return undefined;
	const bins = 64;
	const counts = new Float64Array(bins);
	for (const cell of cells) counts[Math.min(bins - 1, Math.floor(((cell - min) / (max - min)) * bins))]!++;
	const total = counts.reduce((sum, count, i) => sum + count * i, 0);
	let below = 0;
	let sum = 0;
	let best = -1;
	let cut = bins / 2;
	for (let i = 0; i < bins - 1; i++) {
		below += counts[i]!;
		sum += i * counts[i]!;
		const above = cells.length - below;
		if (below === 0 || above === 0) continue;
		const apart = sum / below - (total - sum) / above;
		const between = below * above * apart * apart;
		if (between > best) {
			best = between;
			cut = i;
		}
	}
	return min + ((cut + 1) / bins) * (max - min);
}

/** Where a digit stands in the box. */
type Place = Pick<Blob, "left" | "top" | "width" | "height">;

function cellsOf(cells: Float32Array, across: number, down: number, { left, top, width, height }: Place): Float32Array {
	const seen = new Float32Array(DIGIT_ACROSS * DIGIT_DOWN);
	const at = (x: number, y: number) => cells[Math.min(down - 1, y) * across + Math.min(across - 1, x)]!;
	for (let j = 0; j < DIGIT_DOWN; j++)
		for (let i = 0; i < DIGIT_ACROSS; i++) {
			let sum = 0;
			for (let v = 0; v < 3; v++)
				for (let u = 0; u < 3; u++) {
					const x = Math.max(0, left + ((i + (u + 0.5) / 3) * width) / DIGIT_ACROSS - 0.5);
					const y = Math.max(0, top + ((j + (v + 0.5) / 3) * height) / DIGIT_DOWN - 0.5);
					const [x0, y0] = [Math.floor(x), Math.floor(y)];
					const [dx, dy] = [x - x0, y - y0];
					sum +=
						(at(x0, y0) * (1 - dx) + at(x0 + 1, y0) * dx) * (1 - dy) +
						(at(x0, y0 + 1) * (1 - dx) + at(x0 + 1, y0 + 1) * dx) * dy;
				}
			seen[j * DIGIT_ACROSS + i] = sum;
		}
	return evened(seen);
}

function digitOf(cells: Float32Array, across: number, down: number, stroke: Blob, known: typeof DIGITS) {
	const seen = cellsOf(cells, across, down, stroke);
	let best = { id: "", score: -1 };
	for (const digit of known) {
		// A digit pressed or stretched to fit is hardly that digit.
		const score = alike(seen, digit.look) - 0.35 * Math.abs(Math.log(stroke.width / stroke.height / digit.aspect));
		if (score > best.score) best = { id: digit.id, score };
	}
	return best;
}

/** By the shapes of its strokes: `I` upright, `V` whole, `\\` and `/` the arms of one that fades out before they meet. */
const NUMERALS: Readonly<Record<string, number>> = {
	I: 1,
	II: 2,
	III: 3,
	IV: 4,
	"I\\/": 4,
	V: 5,
	"\\/": 5,
	VI: 6,
	"\\/I": 6,
};

/** How a look of the shop draws its numerals. */
export interface NumeralStyle {
	/** How far they lean to the right, against their height. */
	readonly slant: number;
	/** How strong a stroke is, against the strongest: low for strokes that fade out, high for bold ones that nearly touch. */
	readonly cut: number;
	/** The widest an `I` is, against its height. */
	readonly thick: number;
}

/** The Roman numeral in the middle of the box, up to six. */
export function readNumeral(p: Pixels, box: Box, { slant, cut, thick }: NumeralStyle): number | undefined {
	const across = 60;
	const down = Math.round((across * box.height) / box.width);
	const cells = new Float32Array(across * down);
	const row = box.height / down;
	for (let j = 0; j < down; j++) {
		const x = box.x + slant * (box.height / 2 - (j + 0.5) * row);
		cells.set(look(p, { x, y: box.y + j * row, width: box.width, height: row }, across, LIGHT, 1), j * across);
	}
	const edge = Array.from({ length: down * 2 }, (_, i) => cells[(i >> 1) * across + (i % 2) * (across - 1)]!);
	const ground = edge.toSorted((a, b) => a - b)[down]!;
	const apart = cells.map((cell) => Math.abs(cell - ground));
	const top = apart.toSorted((a, b) => b - a)[Math.floor(apart.length * 0.03)]!;
	if (top < 40) return undefined;
	const set = Uint8Array.from(apart, (cell) => (cell > top * cut ? 1 : 0));
	const shapes = blobs(Uint8Array.from(set), across, 1, 2)
		.filter(
			({ left, top: from, width, height }) =>
				height >= down * 0.36 && from > 0 && from + height < down && left > 0 && left + width < across,
		)
		.toSorted((a, b) => a.left - b.left)
		.map((stroke) => ({ ...stroke, shape: shapeOf(set, across, stroke, thick) }));
	let best: { readonly value: number; readonly strokes: number } | undefined;
	for (let i = 0; i < shapes.length; i++)
		for (let j = i; j < shapes.length; j++) {
			const run = shapes.slice(i, j + 1);
			const last = run.at(-1)!;
			const centre = (run[0]!.left + last.left + last.width) / 2;
			if (run.length <= (best?.strokes ?? 0) || Math.abs(centre - across / 2) > across * 0.075) continue;
			const value = NUMERALS[run.map(({ shape }) => shape).join("")];
			if (value !== undefined) best = { value, strokes: run.length };
		}
	return best?.value;
}

function shapeOf(set: Uint8Array, across: number, stroke: Blob, thick: number): "I" | "V" | "\\" | "/" {
	const { left, top, width, height } = stroke;
	if (width / height < thick) return "I";
	// An arm alone is never this wide; a bold V leans by its thick left arm.
	if (width > height) return "V";
	/** Where the stroke's middle lies in a third of its rows. */
	const middleOf = (from: number) => {
		let sum = 0;
		let count = 0;
		for (let y = from; y < from + height / 3; y++)
			for (let x = left; x < left + width; x++)
				if (set[y * across + x] === 1) {
					sum += x;
					count++;
				}
		return sum / (count || 1);
	};
	const lean = (middleOf(top) - middleOf(top + Math.floor((height * 2) / 3))) / height;
	if (Math.abs(lean) < 0.1) return "V";
	return lean < 0 ? "\\" : "/";
}

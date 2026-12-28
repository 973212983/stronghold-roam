// Small looks at a picture: a box of its pixels averaged to a few numbers, and how alike two such looks are. Reading a
// screen is nothing but these: no model, no text recognition. Works on plain pixels, so tests need no page.

/** A picture: four bytes a pixel, red, green, blue and how solid it is. */
export interface Pixels {
	readonly width: number;
	readonly height: number;
	readonly data: Uint8ClampedArray | Uint8Array;
}

/** What a pixel counts as: its brightness, one of its colours, … */
export type Value = (red: number, green: number, blue: number, solid: number) => number;

export const LIGHT: Value = (red, green, blue) => 0.3 * red + 0.59 * green + 0.11 * blue;
export const BRIGHTEST: Value = (red, green, blue) => Math.max(red, green, blue);
export const SOLID: Value = (_red, _green, _blue, solid) => solid;

export interface Box {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}
export const around = (x: number, y: number, half: number): Box => ({
	x: x - half,
	y: y - half,
	width: half * 2,
	height: half * 2,
});

/** The box as `across` by `down` means. What lies outside the picture counts as nothing. */
export function look(p: Pixels, box: Box, across: number, value: Value, down = across): Float32Array {
	const { data, width, height } = p;
	const stepX = box.width / across;
	const stepY = box.height / down;
	const subX = Math.min(4, Math.max(2, Math.round(stepX)));
	const subY = Math.min(4, Math.max(2, Math.round(stepY)));
	const out = new Float32Array(across * down);
	for (let j = 0; j < down; j++)
		for (let i = 0; i < across; i++) {
			let sum = 0;
			for (let v = 0; v < subY; v++) {
				const y = Math.floor(box.y + (j + (v + 0.5) / subY) * stepY);
				if (y < 0 || y >= height) continue;
				for (let u = 0; u < subX; u++) {
					const x = Math.floor(box.x + (i + (u + 0.5) / subX) * stepX);
					if (x < 0 || x >= width) continue;
					const at = (y * width + x) * 4;
					sum += value(data[at]!, data[at + 1]!, data[at + 2]!, data[at + 3]!);
				}
			}
			out[j * across + i] = sum / (subX * subY);
		}
	return out;
}

/** A look without its brightness and contrast, so that two of them compare. `mask` leaves cells out. */
export function evened(cells: ArrayLike<number>, mask?: Uint8Array): Float32Array {
	let mean = 0;
	let count = 0;
	for (let i = 0; i < cells.length; i++) {
		if (mask?.[i] === 0) continue;
		mean += cells[i]!;
		count++;
	}
	mean /= count || 1;
	let size = 0;
	const out = new Float32Array(cells.length);
	for (let i = 0; i < cells.length; i++) {
		if (mask?.[i] === 0) continue;
		const value = cells[i]! - mean;
		out[i] = value;
		size += value * value;
	}
	const scale = 1 / (Math.sqrt(size) || 1);
	for (let i = 0; i < out.length; i++) out[i]! *= scale;
	return out;
}

/** How alike two evened looks are: `1` is the same, `0` nothing in common. */
export function alike(a: Float32Array, b: Float32Array): number {
	let sum = 0;
	for (let i = 0; i < a.length; i++) sum += a[i]! * b[i]!;
	return sum;
}

/** Only what is inside the circle of a square look counts. */
export const roundMask = (across: number): Uint8Array =>
	Uint8Array.from({ length: across * across }, (_, i) => {
		const x = (((i % across) + 0.5) / across) * 2 - 1;
		const y = ((Math.floor(i / across) + 0.5) / across) * 2 - 1;
		return x * x + y * y <= 1 ? 1 : 0;
	});

export const middle = (values: readonly number[]): number | undefined =>
	values.toSorted((a, b) => a - b)[values.length >> 1];

/** Something known by its look. */
export interface Known {
	readonly id: string;
	readonly look: Float32Array;
}
export interface Match {
	readonly id: string;
	readonly score: number;
	/** How much better it fits than anything else. */
	readonly gap: number;
}
export const NOTHING: Match = { id: "", score: -1, gap: 0 };

/** Which of `known` a look is most like. One id may have several looks. */
export function closest(seen: Float32Array, known: readonly Known[]): Match {
	let id = "";
	let best = -1;
	let second = -1;
	for (const one of known) {
		const score = alike(seen, one.look);
		if (score > best) {
			if (one.id !== id) second = best;
			best = score;
			id = one.id;
		} else if (score > second && one.id !== id) second = score;
	}
	return { id, score: best, gap: best - second };
}
export const better = (a: Match, b: Match) => (b.score > a.score ? b : a);

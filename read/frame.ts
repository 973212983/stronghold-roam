// Where the game's own picture lies on the captured one, and how large the game draws its pages there. A window's title
// bar and an emulator's bars are part of what is captured; and a player's setting makes the pages smaller. Both are
// found by trying: the frame that makes the shop's cards look like operators is the right one.
import { FACE, type Looks } from "./looks.ts";
import { alike, type Box, evened, type Known, LIGHT, look, type Pixels } from "./pixels.ts";

/** All in pixels of the captured picture. */
export interface Frame {
	/** One unit of the game's pages, which are 1920 by 1080 of them at the largest setting. */
	readonly unit: number;
	/** What is beside and below the game's picture. */
	readonly right: number;
	readonly bottom: number;
	/** What is above it. */
	readonly top: number;
}

/** The right edge of the shop's `k`-th place from the right, in units from the picture's right edge. */
export const edge = (k: number) => 282 + k * 243;

/** A box measured in units from the game picture's lower right corner. */
export const fromCorner = (
	p: Pixels,
	{ unit, right, bottom }: Frame,
	x: number,
	y: number,
	width: number,
	height: number,
): Box => ({
	x: p.width - right - x * unit,
	y: p.height - bottom - y * unit,
	width: width * unit,
	height: height * unit,
});

/** The clear part of the portrait on the shop's `k`-th place, looked at `dx` and `dy` units beside it. */
export const faceAt = (p: Pixels, frame: Frame, k: number, dx = 0, dy = 0, across = FACE): Float32Array =>
	evened(look(p, fromCorner(p, frame, edge(k) + 94 - dx, 262 - dy, 84, 104), across, LIGHT));

/** The unit of a picture that is all the game's, at the largest setting; settings go down to nine tenths. */
const unitOf = (p: Pixels) => Math.min(p.width / 1920, p.height / 1080);
const SIZES = [100, 99, 98, 97, 96, 95, 94, 93, 92, 91, 90];

/** The likeness beyond which something may be a card. */
const HINT = 0.5;
const best = (seen: Float32Array, known: readonly Known[]) => {
	let score = -1;
	for (const one of known) score = Math.max(score, alike(seen, one.look));
	return score;
};

/** How well a card fits: one that is surely an operator says more than two that may be. */
const worth = (likeness: number) => Math.max(0, likeness - HINT) ** 2;

/** The frames a picture that is all the game's may have, by the player's setting. */
const settings = (p: Pixels): Frame[] =>
	SIZES.map((size) => ({ unit: (unitOf(p) * size) / 100, right: 0, bottom: 0, top: 0 }));
export const plainFrames = (p: Pixels): Frame[] => settings(p).map((frame) => ({ ...frame, top: titleOf(p, frame) }));

/** The frame of a picture that is all the game's: only the player's setting is tried. */
export function plainFrame(p: Pixels, looks: Looks): Frame {
	const frames = settings(p);
	const fits = frames.map((frame) =>
		[0, 1, 2, 3].reduce((sum, k) => sum + worth(best(faceAt(p, frame, k), looks.faces)), 0),
	);
	const found = frames[fits.indexOf(Math.max(...fits))]!;
	return { ...found, top: titleOf(p, found) };
}

/** The same looks in a quarter of the cells, for trying many places. */
const COARSE = FACE / 2;
const coarseOf = new WeakMap<readonly Known[], readonly Known[]>();
function coarse(known: readonly Known[]): readonly Known[] {
	let made = coarseOf.get(known);
	if (made === undefined) {
		made = known.map(({ id, look: fine }) => {
			const cells = new Float32Array(COARSE * COARSE);
			fine.forEach((cell, i) => {
				cells[(i >> 5) * COARSE + ((i % FACE) >> 1)]! += cell;
			});
			return { id, look: evened(cells) };
		});
		coarseOf.set(known, made);
	}
	return made;
}

/** The few operators a place may show: only they are worth a closer look. */
function likely(p: Pixels, known: readonly Known[], frame: Frame, k: number, across: number): Known[] {
	const quick = coarse(known);
	const seen = faceAt(p, frame, k, 0, 0, COARSE);
	return quick
		.map((one, i) => ({ i, score: alike(seen, one.look) }))
		.toSorted((a, b) => b.score - a.score)
		.slice(0, 12)
		.map(({ i }) => (across === FACE ? known : quick)[i]!);
}

/** The widest bars looked for beside and below the game, as a part of the picture's height. */
const BESIDE = 0.07;
const BELOW = 0.06;

/**
 * The frame of a picture with bars around the game, tried place by place. It takes some tenths of a second, so it is
 * for a shop that `plainFrame` doesn't find. Nothing where no frame shows cards.
 */
export function findFrame(p: Pixels, looks: Looks): Frame | undefined {
	const full = unitOf(p);
	const step = 4 * full;
	const tries: { readonly frame: Frame; readonly score: number }[] = [];
	const quick = coarse(looks.faces);
	for (let right = 0; right <= p.height * BESIDE; right += step)
		for (let bottom = 0; bottom <= p.height * BELOW; bottom += step)
			for (const size of [100, 97, 94, 91, 88, 85]) {
				const frame = { unit: (full * size) / 100, right, bottom, top: 0 };
				// One of the first two cards may be sold.
				const scores = [0, 1].map((k) => best(faceAt(p, frame, k, 0, 0, COARSE), quick));
				tries.push({ frame, score: Math.max(...scores) + 0.3 * Math.min(...scores) });
			}
	let found: { readonly frame: Frame; readonly score: number } | undefined;
	// Near the likeliest, in ever smaller steps and by more cards: the farther ones tell the unit exactly.
	for (const [reach, places, across] of [
		[1, 3, COARSE],
		[0.5, 3, FACE],
		[0.25, 4, FACE],
	] as const) {
		let next: typeof found;
		const from = found === undefined ? tries.toSorted((a, b) => b.score - a.score).slice(0, 60) : [found];
		for (const { frame } of from) {
			const cards = Array.from({ length: places }, (_, k) => likely(p, looks.faces, frame, k, across));
			for (const du of [-0.02, -0.01, 0, 0.01, 0.02])
				for (const dx of [-1, 0, 1])
					for (const dy of [-1, 0, 1]) {
						const one = {
							...frame,
							unit: frame.unit * (1 + du * reach),
							right: Math.max(0, frame.right + dx * step * reach),
							bottom: Math.max(0, frame.bottom + dy * step * reach),
						};
						const score = cards.reduce(
							(sum, known, k) => sum + worth(best(faceAt(p, one, k, 0, 0, across), known)),
							0,
						);
						if (score > (next?.score ?? 0)) next = { frame: one, score };
					}
		}
		found = next;
	}
	return found && { ...found.frame, top: titleOf(p, found.frame) };
}

/** What is left above a game of the usual shape, 16 by 9: a title bar, when it is as low as one. */
export function titleOf(p: Pixels, { right, bottom }: Frame): number {
	const above = p.height - bottom - ((p.width - right) * 9) / 16;
	return above > p.height * 0.012 && above < p.height * 0.06 ? above : 0;
}

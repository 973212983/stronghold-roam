// Who stands on the board. The shop says who was bought, and a moment later somebody new stands beside the board: that
// is how they look, in the outfit this player gave them. From then on they are known by that look wherever they stand,
// in this match and the next ones. Nobody is guessed: whom no look fits clearly is told as unknown.
import type { Placed } from "../contract.ts";
import type { Frame } from "./frame.ts";
import { alike, type Pixels } from "./pixels.ts";
import { readArrows, readStanders, type Stander, type View, type Way } from "./standers.ts";

/** A look: the head and chest in so many cells of red, green and blue. */
const [ACROSS, DOWN] = [14, 16];
const CELLS = ACROSS * DOWN * 3;
/** Where head and chest are, from the middle of the feet, where one is drawn at size `1`; in units. */
const [WIDTH, HEIGHT, ABOVE] = [58, 66, 88];
/** Looked at a little moved too: nobody stands quite still. */
const MOVED = [-3, 0, 3] as const;
const RAISED = [-4, 0, 4] as const;

/** What is around the head is the ground behind it, and counts little. */
const WEIGHTS = Float32Array.from({ length: ACROSS * DOWN }, (_, i) => {
	const x = (((i % ACROSS) + 0.5) / ACROSS) * 2 - 1;
	const y = ((Math.floor(i / ACROSS) + 0.5) / DOWN) * 2 - 1;
	const far = x * x + y * y;
	return Math.sqrt(far > 1.25 ? 0.05 : far > 0.85 ? 0.4 : 1);
});

/** The plain colours of a look: what is kept of one. */
function coloursOf(p: Pixels, scale: number, { x, y, size }: Stander, dx = 0, dy = 0): Uint8Array {
	const unit = size * scale;
	const [left, top] = [x + (dx - WIDTH / 2) * unit, y + (dy - ABOVE) * unit];
	const [stepX, stepY] = [(WIDTH * unit) / ACROSS, (HEIGHT * unit) / DOWN];
	const out = new Uint8Array(CELLS);
	for (let j = 0; j < DOWN; j++)
		for (let i = 0; i < ACROSS; i++) {
			const sum = [0, 0, 0];
			let count = 0;
			for (let v = 0; v < 3; v++)
				for (let u = 0; u < 3; u++) {
					const px = Math.floor(left + (i + (u + 0.5) / 3) * stepX);
					const py = Math.floor(top + (j + (v + 0.5) / 3) * stepY);
					if (px < 0 || py < 0 || px >= p.width || py >= p.height) continue;
					const at = (py * p.width + px) * 4;
					count++;
					for (let c = 0; c < 3; c++) sum[c]! += p.data[at + c];
				}
			for (let c = 0; c < 3; c++) out[(j * ACROSS + i) * 3 + c] = sum[c]! / (count || 1);
		}
	return out;
}

/** A look to compare: without its brightness and contrast; mirrored for who faces the other way. */
function lookOf(colours: Uint8Array, isMirrored = false): Float32Array {
	const out = new Float32Array(CELLS);
	let mean = 0;
	let weight = 0;
	for (let i = 0; i < CELLS; i++) {
		const w = WEIGHTS[Math.floor(i / 3)]! ** 2;
		mean += colours[i]! * w;
		weight += w;
	}
	mean /= weight;
	let size = 0;
	for (let j = 0; j < DOWN; j++)
		for (let i = 0; i < ACROSS; i++)
			for (let c = 0; c < 3; c++) {
				const to = j * ACROSS + (isMirrored ? ACROSS - 1 - i : i);
				const value = (colours[(j * ACROSS + i) * 3 + c]! - mean) * WEIGHTS[to]!;
				out[to * 3 + c] = value;
				size += value * value;
			}
	const scale = 1 / (Math.sqrt(size) || 1);
	for (let i = 0; i < CELLS; i++) out[i]! *= scale;
	return out;
}

/** The looks known by now, by operator; kept as text between matches. */
export type KeptFaces = Readonly<Record<string, readonly string[]>>;
/** An operator may be met in more than one outfit. */
const OUTFITS = 3;

/** How alike one must be to be known, how much more than anybody else; and when two looks are one person's. */
const KNOWN = 0.73;
const APART = 0.07;
const SAME = 0.8;

/** So many make a page without a shop a board. */
const SURELY = 3;
/** How long after a purchase the new one may take to stand there, and how long before the shop shows it sold. */
const COMES_IN = 4_000;
const CAME_BEFORE = 600;
/** How long one may be dragged about. */
const LIFTED_FOR = 8_000;
/** How long earlier looks at the board are remembered. */
const REMEMBERED = 3_000;

interface Spot {
	readonly key: string;
	readonly stander: Stander;
	/** As they look, moved a little and mirrored, to compare with what is known. */
	readonly seen: readonly Float32Array[];
	readonly colours: Uint8Array;
	readonly look: Float32Array;
	operator: string | null;
	faces: Way | undefined;
	/** Since when this one stands here. */
	since: number;
}

const keyOf = ({ isBench, col, row }: Stander) => (isBench ? `b${col}` : `${col},${row}`);

export class People {
	readonly #tiers: ReadonlyMap<string, number>;
	readonly #known = new Map<string, { readonly colours: Uint8Array; readonly look: Float32Array }[]>();
	/** Who was bought since the page reads: of two that look the same (stand-ins), it is that one. */
	readonly #bought = new Set<string>();
	#pending: {
		readonly operator: string;
		readonly count: number;
		readonly at: number;
		/** Who stood there before. */
		readonly before: readonly Spot[];
	}[] = [];
	#spots: readonly Spot[] = [];
	#earlier: { readonly at: number; readonly spots: readonly Spot[] }[] = [];
	/** Who was taken from where they stood, and is nowhere else yet. */
	#lifted: { readonly spot: Spot; readonly at: number }[] = [];
	#last = "";
	#told: Placed | undefined;
	/** What a page without signs showed last. */
	#glanced = "";
	/** Counts up with each look that was learned. */
	learned = 0;

	constructor(tiers: ReadonlyMap<string, number>, kept: KeptFaces = {}) {
		this.#tiers = tiers;
		for (const [operator, looks] of Object.entries(kept))
			for (const text of looks) {
				const colours = Uint8Array.from(atob(text), (one) => one.charCodeAt(0));
				if (colours.length === CELLS) this.#learn(operator, colours);
			}
		this.learned = 0;
	}

	kept(): KeptFaces {
		return Object.fromEntries(
			[...this.#known].map(([operator, looks]) => [
				operator,
				looks.map(({ colours }) => btoa(String.fromCharCode(...colours))),
			]),
		);
	}

	/** The shop shows these sold just now. */
	bought(operators: readonly string[], at: number): void {
		const before = this.#earlier.findLast((one) => at - one.at >= CAME_BEFORE)?.spots;
		for (const [operator, copies] of Map.groupBy(operators, (id) => id)) {
			this.#bought.add(operator);
			if (before !== undefined) this.#pending.push({ operator, count: copies.length, at, before });
		}
	}

	/** Another match begins: how everybody looks stays known. */
	begin(): void {
		this.#bought.clear();
		[this.#pending, this.#spots, this.#earlier, this.#lifted] = [[], [], [], []];
		[this.#last, this.#told, this.#glanced] = ["", undefined, ""];
	}

	/** Who stands where; `undefined` while the picture changes, or shows no board. */
	see(p: Pixels, frame: Frame, view: View, at: number): Placed | undefined {
		const scale = (p.height - frame.top - frame.bottom) / 1080;
		const standers = readStanders(p, frame, view);
		const before = new Map(this.#spots.map((spot) => [spot.key, spot]));
		const spots: Spot[] = [];
		for (const stander of standers) {
			const spot = this.#spotOf(p, scale, stander, before.get(keyOf(stander)), at);
			// An arrow alone may be the map's own: it counts with somebody known above it, on high ground or on low.
			const isDoubt = spot.stander.tier === undefined && spot.operator === null;
			if (!isDoubt && !spots.some(({ key }) => key === spot.key)) spots.push(spot);
		}
		// Above an open shop there is a board, if an empty one; any other page may only look a little like one.
		if (view === "board" && spots.filter(({ stander }) => stander.tier !== undefined).length < SURELY)
			return undefined;
		this.#follow(spots, at);
		this.#spots = spots;
		this.#earlier = [...this.#earlier.filter((one) => at - one.at < REMEMBERED), { at, spots }];
		this.#teach(at);
		const now: Placed = {
			field: spots
				.filter(({ stander }) => !stander.isBench)
				.map(({ operator, faces, stander: { col, row } }) => ({ operator, col, row, faces: faces ?? null })),
			bench: spots.filter(({ stander }) => stander.isBench).map(({ operator }) => operator),
		};
		// It counts once two looks agree: one is dragged about, or something flies over them.
		const key = JSON.stringify(now);
		if (key === this.#last) this.#told = now;
		this.#last = key;
		return this.#told;
	}

	/**
	 * Who stands on a board without signs, where nothing is known of this match's yet. Only an arrow tells of somebody
	 * there, and some maps have the like of their own: so only who is known by their look counts.
	 */
	glance(p: Pixels, frame: Frame, at: number): Placed | undefined {
		if (this.#told !== undefined) return undefined;
		const scale = (p.height - frame.top - frame.bottom) / 1080;
		const field = readArrows(p, frame).flatMap((stander) => {
			const { operator, faces } = this.#spotOf(p, scale, stander, undefined, at);
			return operator === null ? [] : [{ operator, col: stander.col, row: stander.row, faces: faces ?? null }];
		});
		const key = JSON.stringify(field);
		const isSame = key === this.#glanced;
		this.#glanced = key;
		return isSame && field.length > 0 ? { field, bench: [] } : undefined;
	}

	#spotOf(p: Pixels, scale: number, stander: Stander, before: Spot | undefined, at: number): Spot {
		const colours = coloursOf(p, scale, stander);
		const look = lookOf(colours);
		const seen = [false, true].flatMap((isMirrored) =>
			MOVED.flatMap((dx) => RAISED.map((dy) => lookOf(coloursOf(p, scale, stander, dx, dy), isMirrored))),
		);
		const isSame =
			before !== undefined &&
			before.stander.tier === stander.tier &&
			seen.some((one) => alike(one, before.look) > KNOWN);
		const operator = this.#whoIs(seen, stander.tier);
		return {
			key: keyOf(stander),
			stander,
			seen,
			colours,
			look,
			// What covers one for a moment doesn't make them unknown again.
			operator: operator ?? (isSame ? before.operator : null),
			faces: stander.faces ?? (isSame ? before.faces : undefined),
			since: isSame ? before.since : at,
		};
	}

	#whoIs(seen: readonly Float32Array[], tier: number | undefined): string | null {
		const found = [...this.#known]
			.filter(([operator]) => tier === undefined || this.#tiers.get(operator) === tier)
			.map(([operator, looks]) => ({
				operator,
				score: Math.max(...looks.flatMap(({ look }) => seen.map((one) => alike(one, look)))),
			}))
			.toSorted((a, b) => b.score - a.score);
		const best = found[0];
		if (best === undefined || best.score < KNOWN) return null;
		const near = found.filter(({ score }) => best.score - score < APART);
		if (near.length === 1) return best.operator;
		const own = near.filter(({ operator }) => this.#bought.has(operator));
		return own.length === 1 ? own[0]!.operator : null;
	}

	/**
	 * Who faces away shows their back, which nobody saw when they were bought. One was taken from their place and one of
	 * the same tier that nobody knows stands in a new one, with nobody bought or missing besides: that is the same one.
	 */
	#follow(spots: readonly Spot[], at: number): void {
		const isNew = (spot: Spot) => !this.#spots.some(({ key, since }) => key === spot.key && since === spot.since);
		const isGone = (spot: Spot) => !spots.some(({ key, since }) => key === spot.key && since === spot.since);
		const gone = this.#spots.filter((spot) => spot.stander.tier !== undefined && isGone(spot));
		this.#lifted = [...this.#lifted.filter((one) => at - one.at < LIFTED_FOR), ...gone.map((spot) => ({ spot, at }))];
		// Known ones that stand somewhere again are lifted no more.
		for (const { operator } of spots.filter((spot) => spot.operator !== null && isNew(spot))) {
			const own = this.#lifted.findIndex(({ spot }) => spot.operator === operator);
			if (own >= 0) this.#lifted.splice(own, 1);
		}
		for (const [tier, lifted] of Map.groupBy(this.#lifted, ({ spot }) => spot.stander.tier)) {
			const [one] = lifted;
			const strangers = spots.filter((spot) => spot.operator === null && spot.stander.tier === tier);
			const came = strangers.filter(({ since }) => since >= (one?.at ?? 0));
			const isBought = this.#pending.some(({ operator }) => this.#tiers.get(operator) === tier);
			if (one === undefined || lifted.length !== 1 || came.length !== 1 || isBought) continue;
			const [stranger] = came as [Spot];
			// Seen twice, on the board: a stranger beside it may have been given to the player.
			if (stranger.since === at || stranger.stander.isBench) continue;
			this.#lifted = this.#lifted.filter((other) => other !== one);
			const { operator } = one.spot;
			if (operator === null) continue;
			this.#learn(operator, stranger.colours);
			stranger.operator = operator;
		}
	}

	/**
	 * Whom the last purchase brought: somebody new beside the board, of the tier of the only operator bought just then,
	 * while everybody else of that tier stands where they stood. Anything less certain teaches nothing.
	 */
	#teach(at: number): void {
		this.#pending = this.#pending.filter((one) => at - one.at < COMES_IN);
		for (const [tier, bought] of Map.groupBy(this.#pending, ({ operator }) => this.#tiers.get(operator))) {
			const [first] = bought;
			if (tier === undefined || first === undefined || bought.length !== 1) continue;
			const { operator, count, before } = first;
			const were = before.filter(({ stander }) => stander.tier === tier);
			const now = this.#spots.filter(({ stander }) => stander.tier === tier);
			const isOld = (spot: Spot) => were.some(({ key, since }) => key === spot.key && since === spot.since);
			const came = now.filter((spot) => !isOld(spot));
			const [one] = came;
			if (one === undefined || came.length !== count || now.length !== were.length + count) continue;
			if (came.some(({ stander, seen }) => !stander.isBench || !seen.some((look) => alike(look, one.look) > SAME)))
				continue;
			// Seen twice: it may still be on its way.
			if (came.some(({ since }) => since === at)) continue;
			this.#pending = this.#pending.filter((pending) => pending !== first);
			if (one.operator === operator) continue;
			this.#learn(operator, one.colours);
			for (const spot of came) spot.operator = operator;
		}
	}

	#learn(operator: string, colours: Uint8Array): void {
		const looks = this.#known.get(operator) ?? [];
		this.#known.set(operator, [{ colours, look: lookOf(colours) }, ...looks].slice(0, OUTFITS));
		this.learned++;
	}
}

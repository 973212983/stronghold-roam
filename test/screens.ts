// The game's pages as the reader meets them, drawn from the made-up season: only what it looks at, where it looks.
import { DIGIT_ACROSS, DIGIT_DOWN, DIGITS } from "../read/digit-looks.ts";
import type { Pixels } from "../read/pixels.ts";
import { BONDS, bondIcon, figure, foeIcon, leaderPicture, OPERATORS, portrait } from "./world.ts";

type Colour = readonly [number, number, number];
const WHITE: Colour = [255, 255, 255];

export class Page implements Pixels {
	readonly width: number;
	readonly height: number;
	readonly data: Uint8ClampedArray;
	constructor(width = 1920, height = 1080, ground: Colour = [24, 24, 28]) {
		this.width = width;
		this.height = height;
		this.data = new Uint8ClampedArray(width * height * 4);
		this.box(0, 0, width, height, ground);
	}
	dot(x: number, y: number, [r, g, b]: Colour, solid = 1): void {
		if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
		const at = (y * this.width + x) * 4;
		const over = (c: number, value: number) => {
			this.data[at + c] = this.data[at + c]! * (1 - solid) + value * solid;
		};
		over(0, r);
		over(1, g);
		over(2, b);
		this.data[at + 3] = 255;
	}
	box(x: number, y: number, width: number, height: number, colour: Colour): void {
		for (let j = Math.round(y); j < Math.round(y + height); j++)
			for (let i = Math.round(x); i < Math.round(x + width); i++) this.dot(i, j, colour);
	}
	disc(x: number, y: number, radius: number, colour: Colour): void {
		for (let j = Math.floor(y - radius); j <= y + radius; j++)
			for (let i = Math.floor(x - radius); i <= x + radius; i++)
				if (Math.hypot(i + 0.5 - x, j + 0.5 - y) <= radius) this.dot(i, j, colour);
	}
	/** A part of `picture`, stretched over a box; in one colour where that is given. */
	paste(
		picture: Pixels,
		from: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
		to: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
		colour?: Colour,
	): void {
		for (let j = 0; j < to.height; j++)
			for (let i = 0; i < to.width; i++) {
				const u = Math.floor(from.x + ((i + 0.5) / to.width) * from.width);
				const v = Math.floor(from.y + ((j + 0.5) / to.height) * from.height);
				if (u < 0 || v < 0 || u >= picture.width || v >= picture.height) continue;
				const at = (v * picture.width + u) * 4;
				const [r, g, b, solid] = picture.data.subarray(at, at + 4) as unknown as [number, number, number, number];
				this.dot(Math.round(to.x) + i, Math.round(to.y) + j, colour ?? [r, g, b], solid / 255);
			}
	}
	/** A number around the middle `x`, its top at `y`. */
	number(value: number, x: number, y: number, height: number, colour: Colour): void {
		const digits = [...String(value)].map((text) => DIGITS.find(({ id }) => id === text)!);
		const gap = height * 0.14;
		let left = x - (digits.reduce((sum, { aspect }) => sum + aspect * height + gap, 0) - gap) / 2;
		for (const { look, aspect } of digits) {
			const width = aspect * height;
			const low = Math.min(...look);
			const reach = Math.max(...look) - low;
			for (let j = 0; j < height; j++)
				for (let i = 0; i < width; i++) {
					const cell =
						look[Math.floor((j / height) * DIGIT_DOWN) * DIGIT_ACROSS + Math.floor((i / width) * DIGIT_ACROSS)]!;
					this.dot(Math.round(left) + i, Math.round(y) + j, colour, (cell - low) / reach);
				}
			left += width + gap;
		}
	}
	/** A Roman numeral around the middle `x`, its top at `y`; `slant` is how far it leans, against its height. */
	numeral(value: number, x: number, y: number, height: number, thick: number, slant: number, colour: Colour): void {
		const letters = [..."I II III IV V VI".split(" ")[value - 1]!];
		const gap = 5;
		const widthOf = (letter: string) => (letter === "I" ? thick : height + thick / 2);
		let left = x - (letters.reduce((sum, letter) => sum + widthOf(letter) + gap, 0) - gap) / 2;
		for (const letter of letters) {
			const inner = (widthOf(letter) - thick) / 2;
			for (let j = 0; j < height; j++) {
				const at = left + slant * (height / 2 - j);
				const arms = letter === "I" ? [0] : [(inner * j) / height, inner * (2 - j / height)];
				for (const arm of arms) this.box(at + arm, y + j, thick, 1, colour);
			}
			left += widthOf(letter) + gap;
		}
	}
	/** The same page inside a window: what is around it, in pixels. */
	framed({ top = 0, right = 0, bottom = 0 }: { top?: number; right?: number; bottom?: number }): Page {
		const page = new Page(this.width + right, this.height + top + bottom, [60, 60, 60]);
		const whole = { x: 0, y: 0, width: this.width, height: this.height };
		page.paste(this, whole, { ...whole, y: top });
		return page;
	}
}

export interface Briefed {
	readonly off: readonly string[];
	readonly leader?: string;
	readonly foes?: readonly string[];
	/** The bonds the page has; all of them otherwise. */
	readonly shown?: readonly string[];
	readonly colour?: Colour;
}
/** The colour of the third difficulty's name. */
export const HARDER: Colour = [231, 49, 24];
export const STANDARD: Colour = [246, 163, 41];

export function briefingPage({
	off,
	leader = "enemy_0",
	foes = ["FOE0", "FOE2"],
	shown,
	colour = HARDER,
}: Briefed): Page {
	const page = new Page();
	const unit = 116;
	const [left, top] = [175, 325];
	const r = 43;
	// An icon has this many of a disc's radius to its pixel.
	const half = 80 * 0.0133 * r;
	const all = BONDS.filter(({ id }) => shown?.includes(id) ?? true);
	for (const [i, { id }] of all.entries()) {
		const x = left + (i % 10) * unit;
		const y = top + Math.floor(i / 10) * 1.6 * unit;
		const isOff = off.includes(id);
		page.disc(x, y, r, isOff ? [40, 60, 58] : [40, 170, 140]);
		page.paste(
			bondIcon(id),
			{ x: 0, y: 0, width: 160, height: 160 },
			{ x: x - half, y: y - half, width: half * 2, height: half * 2 },
			isOff ? [96, 104, 102] : [10, 30, 26],
		);
	}
	page.box(left - 20, top - 2.6 * unit, 180, 30, colour);
	const y = top + 1.71 * unit;
	const side = 0.54 * unit;
	page.paste(
		leaderPicture(leader),
		{ x: 0, y: 0, width: 120, height: 120 },
		{ x: left + 10.7 * unit - side, y: y - side, width: side * 2, height: side * 2 },
	);
	for (const [i, foe] of foes.entries()) {
		const small = 0.22 * unit;
		page.paste(
			foeIcon(foe),
			{ x: 0, y: 0, width: 100, height: 100 },
			{
				x: left + 10.3 * unit - small,
				y: y + [0.965, 1.545, 2.125][i]! * unit - small,
				width: small * 2,
				height: small * 2,
			},
			WHITE,
		);
	}
	return page;
}

export interface Card {
	readonly operator?: string;
	readonly price?: number;
	/** The bonds it names, the first on top. */
	readonly bonds?: readonly string[];
}
export interface Shopped {
	/** From the right, as the reader counts; `{}` is a sold card. */
	readonly cards: readonly Card[];
	readonly level?: number;
	readonly upgrade?: number;
	readonly funds?: number;
	readonly round?: number;
	readonly life?: number;
	readonly strip?: readonly { readonly bond: string; readonly active: boolean; readonly layers?: number }[];
	/** The game's look: what colours it draws the bonds in. */
	readonly colours?: keyof typeof COLOURS;
	/** The player's setting: how large the game draws its pages. */
	readonly size?: number;
	/** A look of the shop with bold, slanted numerals. */
	readonly slanted?: boolean;
}

/** An active bond's disc and sign: in one of the game's looks the sign is the dark part. */
const COLOURS = {
	blue: [
		[40, 60, 200],
		[90, 235, 250],
	],
	green: [
		[8, 250, 180],
		[8, 30, 24],
	],
	white: [
		[24, 32, 32],
		[215, 235, 230],
	],
} as const;

/** The top of a match's pages: the round, the team's life, the player's bonds. */
function drawTop(
	page: Page,
	{
		round,
		life,
		strip,
		size: u,
		colours,
		isLeaders = false,
	}: Required<Pick<Shopped, "round" | "life" | "strip" | "size" | "colours">> & { readonly isLeaders?: boolean },
): void {
	const middle = page.width / 2;
	if (!isLeaders) {
		page.box(middle - 240 * u, 30 * u, 60 * u, 40 * u, [90, 240, 250]);
		page.number(round, middle - 211 * u, 39 * u, 21 * u, [10, 20, 24]);
	}
	page.number(life, middle + (isLeaders ? 294 : 263) * u, 40 * u, 22 * u, WHITE);
	const [disc, sign] = COLOURS[colours];
	for (const [i, { bond, active, layers }] of strip.entries()) {
		const at = middle + (i - (strip.length - 1) / 2) * 120 * u;
		const half = (80 / 60.15) * 25 * u;
		page.disc(at, 132 * u, 34 * u, active ? disc : [20, 20, 22]);
		page.paste(
			bondIcon(bond),
			{ x: 0, y: 0, width: 160, height: 160 },
			{ x: at - half, y: 132 * u - half, width: half * 2, height: half * 2 },
			active ? sign : [90, 92, 94],
		);
		if (layers !== undefined) page.number(layers, at, 153 * u, 16 * u, WHITE);
	}
}

export interface Fought extends Pick<Shopped, "round" | "life" | "strip" | "colours" | "size"> {
	readonly down: number;
	readonly of: number;
	/** What is left of the leader, in hundredths. */
	readonly leader?: number;
	/** Somebody else's board is looked at. */
	readonly isOthers?: boolean;
}
/** A battle: the enemies down in the middle at the top, or beside them the leader's life. */
export function battlePage({
	down,
	of,
	round = 1,
	life = 25,
	strip = [],
	colours = "green",
	size: u = 1,
	leader,
	isOthers = false,
}: Fought): Page {
	const page = new Page();
	const middle = page.width / 2;
	const isLeaders = leader !== undefined;
	drawTop(page, { round, life, strip, size: u, colours, isLeaders });
	const x = middle + (isLeaders ? -188 : 27) * u;
	page.number(down, x - 24 * u, 36 * u, 21 * u, [232, 98, 43]);
	page.number(of, x + 26 * u, 36 * u, 21 * u, [225, 225, 225]);
	for (let j = 0; j < 23 * u; j++) page.box(x + (5 - (10 * j) / (23 * u) - 1.5) * u, 35 * u + j, 3 * u, 1, WHITE);
	if (isLeaders) {
		page.box(middle - 63 * u, 44 * u, 256 * u, 9 * u, [60, 16, 28]);
		page.box(middle - 63 * u, 44 * u, (256 * u * leader) / 100, 9 * u, [235, 60, 100]);
	}
	const label = page.height - 157 * u;
	page.box(middle - 236 * u, label - 26 * u, 472 * u, 52 * u, isOthers ? [18, 140, 165] : [22, 22, 24]);
	return page;
}

/** The board while a choice is open: dimmed, without the shop, and with the button back to the choice. */
export function choosingPage({
	round = 1,
	life = 25,
	funds = 4,
	strip = [],
	colours = "green",
	size = 1,
	people = [],
}: Omit<Shopped, "cards"> & { readonly people?: readonly Stood[] }): Page {
	const page = withPeople(
		new Page(),
		people.map((one) => ({ ...one, isCovered: true })),
		true,
	);
	drawTop(page, { round, life, strip, size, colours });
	page.number(funds, page.width - 123 * size, page.height - 299 * size, 22 * size, [255, 214, 40]);
	page.data.forEach((value, i) => {
		if (i % 4 !== 3) page.data[i] = value * 0.72;
	});
	const [x, y] = [page.width - 168 * size, page.height / 2];
	page.box(x - 57 * size, y - 57 * size, 114 * size, 114 * size, [52, 255, 222]);
	page.box(x - 48 * size, y - 48 * size, 96 * size, 96 * size, [60, 195, 170]);
	return page;
}

export function shopPage({
	cards,
	level = 1,
	upgrade = 5,
	funds = 4,
	round = 1,
	life = 25,
	strip = [],
	colours = "blue",
	size = 1,
	slanted = false,
}: Shopped): Page {
	const page = new Page();
	const [w, h] = [page.width, page.height];
	const u = size;
	const edge = (k: number) => w - (282 + k * 243) * u;
	for (const [k, { operator, price, bonds = [] }] of cards.entries()) {
		if (price === undefined) continue;
		const right = edge(k);
		page.box(right - 232 * u, h - 300 * u, 232 * u, 300 * u, [70, 72, 80]);
		if (operator !== undefined)
			page.paste(
				portrait(operator),
				{ x: 64.9, y: 84, width: 89.4, height: 110.6 },
				{ x: right - 94 * u, y: h - 262 * u, width: 84 * u, height: 104 * u },
			);
		const half = (80 / 60.15) * 15.5 * u;
		for (const [i, id] of bonds.toReversed().entries())
			page.paste(
				bondIcon(id),
				{ x: 0, y: 0, width: 160, height: 160 },
				{ x: right - 208 * u - half, y: h - (102.5 + i * 27) * u - half, width: half * 2, height: half * 2 },
				[230, 230, 230],
			);
		page.box(right - 85 * u, h - 300 * u, 48 * u, 38 * u, [16, 16, 16]);
		page.number(price, right - 61 * u, h - 292 * u, 21 * u, WHITE);
	}
	const place = level === 1 ? 4 : level <= 3 ? 5 : 6;
	const x = edge(place) - 82 * u;
	page.number(upgrade, x, h - 292 * u, 21 * u, WHITE);
	if (slanted) page.numeral(level, x - 3 * u, h - 204 * u, 33 * u, 17 * u, 0.22, [235, 235, 235]);
	else page.numeral(level, x, h - 214 * u, 38 * u, 9 * u, 0, [210, 210, 210]);
	page.number(funds, w - 123 * u, h - 299 * u, 22 * u, [255, 214, 40]);
	drawTop(page, { round, life, strip, size, colours });
	return page;
}

export interface Stood {
	/** Nobody: a thing with a sign of its own. */
	readonly operator?: string;
	readonly tier?: number;
	readonly col: number;
	/** `-2` is beside the board. */
	readonly row: number;
	readonly faces?: "right" | "up" | "left" | "down";
	/** Something at the top of the page covers their sign. */
	readonly isCovered?: boolean;
}
/** Where the game draws the signs above who stands in each row, measured on its own screenshots: `col` 0, step, height. */
const ROWS: Readonly<Record<number, readonly [number, number, number]>> = {
	[-2]: [974, 121.4, 595],
	0: [968.5, 109.1, 409.5],
	1: [966.5, 105.3, 318.5],
	2: [965, 101.7, 233.5],
};
/** The same with the shop put away, on a map whose tiles lie half a tile further left. */
const ROWS_ALONE: typeof ROWS = {
	[-2]: [914, 149.2, 784],
	0: [914, 131.5, 538],
	1: [914, 126.1, 424],
	2: [914, 121.2, 319],
};
const TIERS: readonly Colour[] = [
	[150, 150, 150],
	[250, 250, 250],
	[60, 225, 160],
	[45, 195, 225],
	[255, 205, 30],
	[255, 125, 20],
];
const ARROWS = { right: [1, 0], up: [0, -0.8], left: [-1, 0], down: [0, 0.8] } as const;

/** Puts people on a rest's page, the farthest first. */
export function withPeople(page: Page, people: readonly Stood[], isAlone = false): Page {
	const rows = isAlone ? ROWS_ALONE : ROWS;
	const placed = people
		.toSorted((a, b) => b.row - a.row)
		.map((one) => {
			const [zero, step, y] = rows[one.row]!;
			const x = zero + one.col * step;
			return { ...one, x, y, tile: step, feet: y + 127.5, middle: x + 46 };
		});
	for (const { operator, faces, middle, feet, tile } of placed) {
		const size = tile / 121.4;
		if (faces !== undefined) {
			const [dx, dy] = ARROWS[faces];
			page.box(middle + dx * 0.36 * tile - 9, feet + dy * 0.36 * tile - 9, 18, 18, [255, 150, 0]);
		}
		if (operator === undefined) continue;
		page.paste(
			// Who faces away shows their back.
			faces === "up"
				? figure(`char_${900 + Number(/\d+/.exec(operator)![0])}_back`)
				: figure(operator, faces === "left"),
			{ x: 0, y: 0, width: 58, height: 66 },
			{ x: middle - 29 * size, y: feet - 88 * size, width: 58 * size, height: 66 * size },
		);
	}
	for (const { operator, tier = OPERATORS.find(({ id }) => id === operator)?.tier ?? 1, x, y, isCovered } of placed) {
		if (isCovered === true) continue;
		page.box(x - 20, y - 20, 41, 41, TIERS[tier - 1]!);
		page.box(x - 17, y - 17, 35, 35, [30, 28, 26]);
		page.numeral(tier, x, y - 8, 16, 3, 0, TIERS[tier - 1]!);
	}
	return page;
}

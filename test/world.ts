// A small season of made-up bonds and people, with pictures drawn by chance (always the same): the tests hold nothing of
// the game's own.
import type { Pixels } from "../read/pixels.ts";
import type { Bond, Mode, Operator, Season } from "../season.ts";

/** Chance that repeats itself. */
export function chance(seed: number): () => number {
	let state = seed * 2_654_435_761 + 1;
	return () => {
		state = Math.imul(state ^ (state >>> 15), 2_246_822_519) + 0x9e37_79b9;
		return ((state ^ (state >>> 13)) >>> 0) / 2 ** 32;
	};
}

const bond = (id: string, name: string, core: boolean): Bond => ({
	id,
	name,
	core,
	steps: core ? [3, 6] : [2],
	layerSteps: [],
	drawn: true,
	effect: `【${name}】干员攻击力+{0}（受层数影响）`,
	grows: [{ base: 0.2, perLayer: 0.01, max: 0, percent: true, digits: 0 }],
});

const CORES = ["赤", "橙", "黄", "绿", "青", "蓝", "紫", "黑", "白", "灰"];
const OTHERS = ["风", "林", "火", "山", "雷", "雨"];
export const BONDS: readonly Bond[] = [
	...CORES.map((name, i) => bond(`core${i}`, name, true)),
	...OTHERS.map((name, i) => bond(`other${i}`, name, false)),
];

/** 甲1's: layers for its bonds as a rest ends, and more in battle. */
const GAINS = {
	ordinary: { known: [{ bonds: "own", least: 3, most: 7 }], open: false },
	elite: { known: [{ bonds: "own", least: 6, most: 14 }], open: true },
} as const;

/** Three for each tier: `甲1` … `丙6`. */
export const OPERATORS: readonly Operator[] = [1, 2, 3, 4, 5, 6].flatMap((tier) =>
	["甲", "乙", "丙"].map((name, i): Operator => {
		const n = (tier - 1) * 3 + i;
		return {
			id: `char_${100 + n}_test`,
			name: `${name}${tier}`,
			tier,
			price: tier <= 1 ? 2 : 3,
			job: "近卫",
			ground: i !== 1,
			bonds: [`core${n % 10}`, `other${n % 6}`],
			trait: `${name}${tier}的特质`,
			elite: "",
			// 乙2, 丙3 and 甲5 look the same to who hasn't got them.
			standIn: n % 4 === 0 && n > 0 && n < 16 ? "char_999_stand" : null,
			given: false,
			own: false,
			...(name === "甲" && tier === 1 ? { gains: GAINS } : {}),
		};
	}),
);

const mode = (id: string, name: string, difficulty: Mode["difficulty"], together: boolean): Mode => ({
	id,
	name,
	together,
	difficulty,
	without: difficulty === "standard" ? ["other4", "other5"] : [],
	rounds: Array.from({ length: 15 }, (_, i) => ({
		cards: i === 2 || i === 8,
		leader: i >= 13,
	})),
	shop: [
		[5, 3],
		[8, 4],
		[11, 4],
		[12, 5],
		[13, 5],
		[99, 5],
	].map(([upgrade, operators]) => ({ upgrade: upgrade!, operators: operators! })),
});

export const SEASON: Season = {
	version: "26-01-01-00-00-00-test",
	name: "试演",
	bonds: BONDS,
	operators: OPERATORS,
	leaders: ["雪怪", "石像"].flatMap((name, i) => [
		{
			id: `boss_${i}`,
			enemy: `enemy_${i}`,
			name,
			hidden: false,
			life: { mode_hard: 1_200_000 },
			def: 300,
			res: 20,
			armour: { mode_hard: { def: 280, res: 15 } },
			notes: [`${name}会跺脚`],
		},
		{
			id: `boss_${i}_hidden`,
			enemy: `enemy_${i}_2`,
			name,
			hidden: true,
			life: { mode_hard: 2_400_000 },
			def: 500,
			res: 40,
			notes: [`${name}会飞`],
		},
	]),
	foes: ["飞行", "隐匿", "折射"].map((name, i) => ({
		id: `FOE${i}`,
		name,
		text: `此类敌人${name}`,
		picture: `foe${i}_icon`,
		enemies: [{ id: `enemy_9${i}`, name: `${name}兵`, def: 100, res: 0, notes: [] }],
	})),
	modes: [
		mode("solo_hard", "独自困难", "harder", false),
		mode("mode_standard", "标准模拟", "standard", true),
		mode("mode_hard", "绝境模拟", "harder", true),
	],
};

/** A picture of soft spots: of one seed always the same, of another quite different. */
function spots(
	width: number,
	height: number,
	seed: number,
	solid: (light: number, x: number, y: number) => number,
): Pixels {
	const random = chance(seed);
	const across = 7;
	const down = Math.round((across * height) / width);
	const grid = Array.from({ length: (across + 1) * (down + 1) }, () => random() * 255);
	const data = new Uint8ClampedArray(width * height * 4);
	for (let y = 0; y < height; y++)
		for (let x = 0; x < width; x++) {
			const [u, v] = [(x / width) * across, (y / height) * down];
			const [i, j] = [Math.floor(u), Math.floor(v)];
			const at = (a: number, b: number) => grid[(j + b) * (across + 1) + i + a]!;
			const [du, dv] = [u - i, v - j];
			const light = (at(0, 0) * (1 - du) + at(1, 0) * du) * (1 - dv) + (at(0, 1) * (1 - du) + at(1, 1) * du) * dv;
			const to = (y * width + x) * 4;
			data.fill(light, to, to + 3);
			data[to + 3] = solid(light, x, y);
		}
	return { width, height, data };
}

/** A sign: white where it is solid, in the middle of its picture. */
const sign = (seed: number, side: number, reach: number): Pixels => {
	const made = spots(side, side, seed, (light, x, y) =>
		Math.hypot(x - side / 2, y - side / 2) < side * reach && light > 135 ? 255 : 0,
	);
	for (let i = 0; i < made.data.length; i += 4) made.data.fill(255, i, i + 3);
	return made;
};
const whole = () => 255;

export const bondIcon = (id: string): Pixels => sign(1 + BONDS.findIndex((one) => one.id === id), 160, 0.33);
export const foeIcon = (id: string): Pixels => sign(200 + SEASON.foes.findIndex((one) => one.id === id), 100, 0.45);
export const leaderPicture = (enemy: string): Pixels => spots(120, 120, 300 + Number(/\d+/.exec(enemy)![0]), whole);
export const portrait = (operator: string): Pixels => spots(180, 360, Number(/\d+/.exec(operator)![0]), whole);
/** One as they stand on the board, in colour; mirrored for who faces left. */
export function figure(operator: string, isMirrored = false): Pixels {
	const [width, height] = [58, 66];
	const seed = 1_000 + 3 * Number(/\d+/.exec(operator)![0]);
	const layers = [0, 1, 2].map((c) => spots(width, height, seed + c, whole).data);
	const data = new Uint8ClampedArray(width * height * 4);
	for (let y = 0; y < height; y++)
		for (let x = 0; x < width; x++) {
			const from = (y * width + (isMirrored ? width - 1 - x : x)) * 4;
			for (let c = 0; c < 3; c++) data[(y * width + x) * 4 + c] = layers[c]![from]!;
			data[(y * width + x) * 4 + 3] = 255;
		}
	return { width, height, data };
}

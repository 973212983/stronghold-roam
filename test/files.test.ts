// The season's files: read from the game's tables, and made with its pictures.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { deflateSync } from "node:zlib";
import type { Json } from "../core/json.ts";
import { readPng, shrunk, writePng } from "../core/png.ts";
import { portraitsOf } from "../core/portraits.ts";
import { levelsOf, seasonOf } from "../core/season-of.ts";
import type { SentLooks } from "../read/looks.ts";
import { make, type Told, type Work } from "../work.ts";
import { LEVELS, pictureAt, TABLES } from "./game.ts";
import { OPERATORS, portrait, SEASON } from "./world.ts";

const game = (name: string): Json => TABLES[name] ?? null;

describe("the season out of the game's tables", () => {
	const season = seasonOf(game, "26-02-02", (id) => LEVELS[id]);
	const operator = (name: string) => season.operators.find((one) => one.name === name)!;
	it("is the newest of the mode", () => {
		assert.equal(season.name, "新的一期");
		assert.equal(season.version, "26-02-02");
	});
	it("tells a bond's steps and how its numbers grow", () => {
		const [side, craft] = season.bonds;
		assert.deepEqual(
			{
				core: side!.core,
				steps: side!.steps,
				layerSteps: side!.layerSteps,
				effect: side!.effect,
				grows: side!.grows,
			},
			{
				core: true,
				steps: [3, 6],
				layerSteps: [],
				effect: "【炎】干员攻击力+{0}（受层数影响）",
				grows: [{ base: 0.23, perLayer: 0.009, max: 0, percent: true, digits: 0 }],
			},
		);
		assert.deepEqual([craft!.core, craft!.steps, craft!.layerSteps, craft!.drawn], [false, [2], [40], false]);
	});
	it("tells an operator's tier, price, bonds and stand-in", () => {
		const first = operator("甲");
		assert.deepEqual(
			[first.tier, first.price, first.bonds, first.standIn, first.ground, first.own],
			[2, 1, ["yanShip", "swiftShip"], "char_900_stand", false, false],
		);
		assert.equal(first.trait, "<获得时>【炎】层数+2");
	});
	it("adds the players' own operators by where they come from", () => {
		assert.deepEqual([operator("乙").own, operator("乙").bonds], [true, ["yanShip"]]);
		assert.deepEqual([operator("丙").own, operator("丙").bonds], [true, ["emptyShip"]]);
		assert.equal(operator("路人"), undefined);
	});
	it("tells the leader from the hidden one, the foes and the modes", () => {
		assert.deepEqual(
			season.leaders.map(({ name, hidden, notes, def }) => [name, hidden, notes, def]),
			[
				["雪怪", false, ["会跺脚"], 300],
				["雪怪", true, ["会飞"], 500],
			],
		);
		assert.deepEqual(
			season.foes.map(({ id, name, enemies }) => [id, name, enemies.map((one) => one.name)]),
			[["FLY", "飞行", ["小飞机"]]],
		);
		const [mode] = season.modes;
		assert.deepEqual(
			[mode!.name, mode!.together, mode!.difficulty, mode!.without, mode!.shop],
			["绝境模拟", true, "harder", ["swiftShip"], [{ upgrade: 5, operators: 3 }]],
		);
		assert.deepEqual(mode!.rounds, [
			{ cards: false, leader: false },
			{ cards: true, leader: true },
		]);
	});
	it("tells a leader's armour as the level of each mode makes it", () => {
		assert.deepEqual(levelsOf(game).toSorted(), [
			"Act/level_Easy",
			"Act/level_Foes",
			"Act/level_Gone",
			"Act/level_Hard",
		]);
		const [first, hidden] = season.leaders;
		assert.deepEqual([first!.def, first!.res], [300, 10]);
		// In one its defence is taken away, in the other it is stronger.
		assert.deepEqual(first!.armour, { hard: { def: 0, res: 10 }, training: { def: 600, res: 10 } });
		// Its level couldn't be read: nothing is claimed.
		assert.deepEqual(hidden!.armour, {});
		assert.deepEqual(
			season.foes[0]!.enemies.map(({ def, res }) => [def, res]),
			[[100, 45]],
		);
		assert.deepEqual(seasonOf(game, "26-02-02").foes[0]!.enemies[0]!.res, 10);
	});
	it("names every picture a card may show", () => {
		assert.deepEqual(
			portraitsOf(game, season).map(({ operator: one, picture }) => `${one} ${picture}`),
			[
				"char_001_a char_001_a_1",
				"char_001_a char_001_a_snowParty#1",
				"char_900_stand char_900_stand_1",
				"char_002_b char_002_b_2",
			],
		);
	});
});

describe("a PNG file", () => {
	const picture = portrait(OPERATORS[0]!.id);
	it("comes back as it went", () => {
		const again = readPng(writePng(picture));
		assert.deepEqual([again.width, again.height], [180, 360]);
		assert.ok(Buffer.from(again.data).equals(Buffer.from(picture.data)));
	});
	it("is read with every filter, with a palette, and in grey", () => {
		const chunk = (kind: string, body: Buffer) => {
			const size = Buffer.alloc(4);
			size.writeUInt32BE(body.length);
			return Buffer.concat([size, Buffer.from(kind, "latin1"), body, Buffer.alloc(4)]);
		};
		const file = (type: number, depth: number, width: number, lines: number[][], more: Buffer[] = []) => {
			const head = Buffer.alloc(13);
			head.writeUInt32BE(width);
			head.writeUInt32BE(lines.length, 4);
			head[8] = depth;
			head[9] = type;
			return Buffer.concat([
				Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
				chunk("IHDR", head),
				...more,
				chunk("IDAT", deflateSync(Buffer.from(lines.flat()))),
				chunk("IEND", Buffer.alloc(0)),
			]);
		};
		// Five lines of the same two grey pixels, 10 and 30, each written with another filter.
		const grey = readPng(
			file(0, 8, 2, [
				[0, 10, 30],
				[1, 10, 20],
				[2, 0, 0],
				[3, 5, 10],
				[4, 0, 0],
			]),
		);
		assert.deepEqual(
			[...grey.data].filter((_, i) => i % 4 === 0),
			[10, 30, 10, 30, 10, 30, 10, 30, 10, 30],
		);
		const palette = [chunk("PLTE", Buffer.from([1, 2, 3, 4, 5, 6])), chunk("tRNS", Buffer.from([0, 128]))];
		assert.deepEqual([...readPng(file(3, 1, 2, [[0, 0b0100_0000]], palette)).data], [1, 2, 3, 0, 4, 5, 6, 128]);
		assert.throws(() => readPng(file(2, 16, 1, [[0, 0, 0, 0, 0, 0, 0]])), /not read here/);
		assert.throws(() => readPng(Buffer.from("GIF89a..")), /not a PNG/);
	});
	it("is made smaller, never larger", () => {
		const small = shrunk(picture, 90);
		assert.deepEqual([small.width, small.height], [45, 90]);
		assert.equal(shrunk(small, 200), small);
	});
});

describe("the files", () => {
	it("are made of what is missing alone, and the season before goes", async () => {
		const dir = await mkdtemp(join(tmpdir(), "stronghold-files-"));
		try {
			const work: Work = {
				dir,
				key: "new-1",
				release: { version: "26-02-02", client: "1" },
				mirror: "https://art.test/cn",
			};
			await mkdir(join(dir, "old-1"));
			await mkdir(join(dir, work.key));
			const portraits = OPERATORS.map(({ id }) => ({ operator: id, picture: `${id}_Snow#1` }));
			await writeFile(join(dir, work.key, "season.json"), JSON.stringify(SEASON));
			await writeFile(join(dir, work.key, "portraits.json"), JSON.stringify(portraits));
			let asked: string[] = [];
			const without = "char_100_test";
			const get = async (url: string) => {
				asked.push(url);
				const picture = url.includes(without) ? undefined : pictureAt(url.replace("https://art.test/cn/", ""));
				if (picture === undefined) throw new Error("404");
				return writePng(picture);
			};
			const told: Told[] = [];
			await make(work, get, (one) => told.push(one));
			assert.deepEqual(told[0], { step: "season", name: SEASON.name });
			assert.deepEqual(told.at(-1), { step: "done", missing: 2 });
			const looks = JSON.parse(await readFile(join(dir, work.key, "looks.json"), "utf8")) as SentLooks;
			assert.equal(Object.keys(looks.bonds).length, SEASON.bonds.length);
			assert.deepEqual(Object.keys(looks.leaders), ["enemy_0", "enemy_1"]);
			assert.equal(Object.keys(looks.foes).length, 3);
			assert.equal(Object.keys(looks.faces).length, OPERATORS.length - 1);
			assert.ok(
				asked.includes("https://art.test/cn/assets/dyn/arts/charportraits/skins/char_101_test_snow%231.png"),
			);
			assert.ok(existsSync(join(dir, "art", "operator-char_101_test.png")));
			assert.ok(!existsSync(join(dir, "old-1")));
			assert.deepEqual(
				(await readdir(join(dir, "art"))).filter((name) => name.endsWith(".new")),
				[],
			);
			// Again: only the two pictures that were missing.
			asked = [];
			await make(work, get, () => undefined);
			assert.equal(asked.length, 2);
			assert.ok(asked.every((url) => url.includes(without)));
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});

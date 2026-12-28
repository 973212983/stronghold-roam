// The game as the plugin meets it: its tables, cut down to one bond of each kind, and its pictures' addresses.
import type { Json } from "../core/json.ts";
import type { Pixels } from "../read/pixels.ts";
import { bondIcon, foeIcon, leaderPicture, portrait } from "./world.ts";

const effect = (desc: string, board: Record<string, number>, counts: number[], type = "PEOPLE_COUNT") => ({
	desc,
	board,
	counts,
	type,
});
const EFFECTS = {
	yan: effect("【炎】干员<@ba.vup>攻击力+{0:0%}</>（受层数影响）", { atk_base: 0.23, atk_stack: 0.009 }, [3, 6]),
	swift: effect("达到40层", {}, [40], "STACK_COUNT"),
	empty: effect("都来", {}, [2]),
};

const bond = (id: string, name: string, effectId: string, count: number, weight: number) => ({
	bondId: id,
	name,
	effectId,
	activeCount: count,
	weight,
});
const character = (name: string, more: object = {}) => ({
	name,
	profession: "CASTER",
	position: "RANGED",
	rarity: "TIER_6",
	isNotObtainable: false,
	...more,
});

const season = {
	bondInfoDict: {
		yanShip: bond("yanShip", "炎", "yan", 3, 10),
		swiftShip: bond("swiftShip", "迅捷", "swift", 2, 0),
		emptyShip: bond("emptyShip", "协防干员", "empty", 2, 0),
	},
	effectInfoDataDict: Object.fromEntries(Object.entries(EFFECTS).map(([id, { desc }]) => [id, { effectDesc: desc }])),
	effectBuffInfoDataDict: Object.fromEntries(
		Object.entries(EFFECTS).map(([id, { board }]) => [
			id,
			[{ key: "buff", blackboard: Object.entries(board).map(([key, value]) => ({ key, value, valueStr: null })) }],
		]),
	),
	effectDescParamDataDict: Object.fromEntries(
		Object.entries(EFFECTS).map(([id, { counts, type }]) => [
			id,
			{
				phaseType: type,
				bondPhaseCountList: counts,
				descParamInfos: [{ descParamBase: "ATK_BASE", descParamPerStack: "ATK_STACK", descParamMax: 0 }],
			},
		]),
	),
	charShopChessDatas: {
		chess_1: {
			charId: "char_001_a",
			chessLevel: 2,
			goldenChessId: "chess_1_gold",
			backupCharId: "char_900_stand",
			isHidden: false,
		},
	},
	charChessDataDict: {
		chess_1: {
			bondIds: ["yanShip", "swiftShip"],
			garrisonIds: ["cheap"],
			desc: "<获得时>【炎】层数+2",
		},
		chess_1_gold: { desc: "<获得时>【炎】层数+4" },
	},
	garrisonDataDict: {
		cheap: { effectType: "SERVER_CHESS_PRICE", blackboard: [{ key: "price", value: 2, valueStr: null }] },
	},
	shopCharChessInfoData: { 2: [{ purchasePrice: 3 }], 5: [{ purchasePrice: 3 }] },
	diyChessDict: { 5: "TIER_6" },
	constData: { fallbackBondId: "emptyShip", systemCustomChar: [] },
	bossInfoDict: {
		boss_1: { isHidingBoss: false, bloodDataDict: { hard: 100 } },
		boss_2: { isHidingBoss: true, bloodDataDict: { hard: 200 } },
	},
	specialEnemyInfoDict: { one: { type: "FLY", specialEnemyKey: "enemy_10", isInFirstHalf: true } },
	modeDataDict: {
		training: { name: "入门", modeType: "LOCAL", sortId: 0 },
		hard: {
			name: "绝境模拟",
			modeType: "MULTI",
			modeDifficulty: "HARD",
			inactiveBondIdList: ["swiftShip"],
			sortId: 1,
		},
	},
	battleDataDict: {
		hard: {
			1: [{ isSpPrepare: false }],
			2: [
				{ isSpPrepare: true, bossId: "boss_1", levelId: "Act/level_Hard" },
				{ isSpPrepare: true, bossId: "boss_2", levelId: "Act/level_Gone" },
			],
		},
		training: { 1: [{ isSpPrepare: false, bossId: "boss_1", levelId: "Act/level_Easy" }] },
	},
	shopLevelDataDict: { hard: { 1: { initialUpgradePrice: 5, charChessCount: 3 } } },
};

const notes = [
	{ text: "会跺脚", textFormat: "NORMAL" },
	{ text: "隐秘核心", textFormat: "TITLE" },
	{ text: "会飞", textFormat: "NORMAL" },
];
const is = (value: number) => ({ m_defined: true, m_value: value });
const enemy = (id: string, def: number) => ({
	Key: id,
	Value: [
		{ level: 0, enemyData: { attributes: { def: is(def), magicResistance: is(10) } } },
		// Stronger, and what isn't said of it is as before.
		{ level: 1, enemyData: { attributes: { def: is(def * 2), magicResistance: { m_defined: false, m_value: 0 } } } },
	],
});
const skin = (id: string, picture: string) => ({ charId: id, tmplId: null, portraitId: picture });

export const TABLES: Readonly<Record<string, Json>> = JSON.parse(
	JSON.stringify({
		activity_table: {
			autoChessData: {
				versionInfoDict: {
					V2: { activityId: "act", startTime: 200, seasonName: "新的一期" },
					V1: { activityId: "act", startTime: 100, seasonName: "旧的一期" },
				},
				bondInfoDict: {
					yanShip: { isPower: true, powerIdList: ["yan"] },
					swiftShip: { isPower: false },
					emptyShip: { isPower: false },
				},
				bossInfoDict: {
					boss_1: { enemyId: "enemy_1", handbookEnemyId: "enemy_1" },
					boss_2: { enemyId: "enemy_2", handbookEnemyId: "enemy_1" },
				},
				enemyTypeDatas: {
					FLY: { name: "特训敌人·飞行", description: "会飞", icon: "fly_icon", involveRandom: true },
					SPECIAL: { name: "特异", description: "", icon: "special_icon", involveRandom: false },
				},
				constData: { enemyDataLevelId: "Act/level_Foes" },
				turnInfoDataDict: {
					hard: { 1: { isBossTurn: false }, 2: { isBossTurn: true } },
				},
			},
			activity: { AUTOCHESS: { act: { V1: {}, V2: season } } },
		},
		character_table: {
			characters: {
				char_001_a: character("甲"),
				char_002_b: character("乙", { mainPower: { nationId: "yan" }, position: "MELEE" }),
				char_003_c: character("丙", { nationId: "sami" }),
				char_004_d: character("路人", { rarity: "TIER_4" }),
				token_1: character("召唤物", { profession: "TOKEN" }),
			},
		},
		char_patch_table: { patchChars: {} },
		enemy_handbook_table: {
			enemyData: {
				enemy_1: { name: "雪怪", abilityList: notes },
				enemy_2: { name: "雪怪·怒", abilityList: [] },
				enemy_10: { name: "小飞机", abilityList: [] },
			},
		},
		enemy_database: { enemies: [enemy("enemy_1", 300), enemy("enemy_2", 500), enemy("enemy_10", 100)] },
		skin_table: {
			charSkins: {
				a1: skin("char_001_a", "char_001_a_1"),
				a2: skin("char_001_a", "char_001_a_snowParty#1"),
				s1: skin("char_900_stand", "char_900_stand_1"),
				b2: skin("char_002_b", "char_002_b_2"),
				d1: skin("char_004_d", "char_004_d_1"),
				none: skin("char_002_b", ""),
			},
		},
	}),
);

const inLevel = (id: string, level: number, attributes: object | null) => ({
	enemyDbRefs: [
		{ id: "enemy_other", level: 0, overwrittenData: null },
		{ id, level, overwrittenData: attributes && { attributes } },
	],
});
/** The levels, but for one nobody can read. */
export const LEVELS: Readonly<Record<string, Json>> = JSON.parse(
	JSON.stringify({
		"Act/level_Hard": inLevel("enemy_1", 0, { def: is(0), magicResistance: { m_defined: false, m_value: 77 } }),
		"Act/level_Easy": inLevel("enemy_1", 1, null),
		"Act/level_Foes": inLevel("enemy_10", 0, { magicResistance: is(45) }),
	}),
);

/** The picture at a place of the mirror, if the game has one there. */
export function pictureAt(path: string): Pixels | undefined {
	const name = decodeURIComponent(path.split("/").at(-1)!).replace(/\.png$/, "");
	if (path.includes("bondicon")) return bondIcon(name.replace("icon_", ""));
	if (path.includes("enemytypeicon")) return foeIcon(`FOE${/\d/.exec(name)![0]}`);
	if (path.includes("/enemies/")) return leaderPicture(name);
	return /charportraits|charavatars/.test(path) ? portrait(name) : undefined;
}

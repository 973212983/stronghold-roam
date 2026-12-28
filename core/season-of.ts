// The newest season of the mode out of the game's tables, as `Season` (`../season.ts`). The game calls the mode "auto
// chess": operators are its pieces.
import type { Armour, Bond, Foe, Growth, Leader, Mode, Operator, Season } from "../season.ts";
import { gainsOf, roomOf } from "./gains-of.ts";
import type { Levels, Tables } from "./game.ts";
import { at, entries, isTrue, type Json, list, num, text } from "./json.ts";
import { boardOf, PROFESSIONS, plain } from "./words.ts";

export const SEASON_TABLES = [
	"activity_table",
	"character_table",
	"char_patch_table",
	"enemy_handbook_table",
	"enemy_database",
	"skin_table",
] as const;

/** The highest an own operator (自选编队) may cost: only their rarity is asked for. */
const OWN_TIER = 5;

/** The mode's tables, and the season's among them: a season's changes come as a version of its own beside the one before. */
function newestOf(game: Tables) {
	const shared = at(game("activity_table"), "autoChessData");
	const newest = entries(shared, "versionInfoDict")
		.toSorted(([, a], [, b]) => num(a, "startTime") - num(b, "startTime"))
		.at(-1);
	const data = newest && at(game("activity_table"), "activity", "AUTOCHESS", text(newest[1], "activityId"), newest[0]);
	if (newest === undefined || data === undefined) throw new Error("the game's tables hold no season of this mode");
	return { shared, data, name: text(newest[1], "seasonName") };
}

/** The levels an enemy of the season may be made otherwise in: the leaders' own, and the one that lists the foes. */
export function levelsOf(game: Tables): string[] {
	const { shared, data } = newestOf(game);
	return [
		...new Set([
			...leaderLevels(data).map(({ level }) => level),
			...[text(shared, "constData", "enemyDataLevelId")].filter((id) => id !== ""),
		]),
	];
}

/** Which level a leader is met in, by mode. */
const leaderLevels = (data: Json) =>
	entries(data, "battleDataDict").flatMap(([mode, rounds]) =>
		entries(rounds).flatMap(([, levels]) =>
			list(levels).flatMap((level) => {
				const [leader, id] = [text(level, "bossId"), text(level, "levelId")];
				return leader === "" || id === "" ? [] : [{ mode, leader, level: id }];
			}),
		),
	);

export function seasonOf(game: Tables, version: string, levels: Levels = () => undefined): Season {
	const { shared, data, name } = newestOf(game);
	const characters = new Map([
		...entries(game("character_table"), "characters"),
		...entries(game("char_patch_table"), "patchChars"),
	]);
	const bonds = bondsOf(shared, data);
	return {
		version,
		name,
		bonds,
		operators: operatorsOf(shared, data, characters, bonds),
		leaders: leadersOf(game, shared, data, levels),
		foes: foesOf(game, shared, data, levels),
		modes: modesOf(shared, data),
	};
}

const effectOf = (data: Json, id: string) => plain(text(data, "effectInfoDataDict", id, "effectDesc"));

function bondsOf(shared: Json | undefined, data: Json): Bond[] {
	return entries(data, "bondInfoDict").map(([id, bond]): Bond => {
		const effect = text(bond, "effectId");
		const about = at(data, "effectDescParamDataDict", effect);
		const phases = list(about, "bondPhaseCountList").filter(
			(step) => typeof step === "number" && step > 0,
		) as number[];
		const byPeople = text(about, "phaseType") === "PEOPLE_COUNT" && phases.length > 0;
		const { text: said, grows } = growing(data, effect);
		const gives = list(data, "effectBuffInfoDataDict", effect).find(
			(buff) => text(buff, "key") === "bond_activated_add_layer",
		);
		const given = boardOf(at(gives, "blackboard"));
		return {
			id,
			name: plain(text(bond, "name")),
			core: isTrue(shared, "bondInfoDict", id, "isPower"),
			steps: byPeople ? phases : [num(bond, "activeCount")],
			layerSteps: byPeople ? [] : phases,
			drawn: num(bond, "weight") > 0,
			effect: said,
			grows,
			...(gives === undefined
				? {}
				: {
						gives: {
							layers: given.get("layer") ?? 0,
							members: given.get("count") ?? 0,
							more: given.get("more_layer") ?? given.get("layer") ?? 0,
						},
					}),
		};
	});
}

/** An effect whose numbers grow with a bond's layers: its text, and the numbers for its slots. */
function growing(data: Json, effect: string): { readonly text: string; readonly grows: readonly Growth[] } {
	const board = new Map(
		list(data, "effectBuffInfoDataDict", effect).flatMap((buff) => [...boardOf(at(buff, "blackboard"))]),
	);
	const infos = list(data, "effectDescParamDataDict", effect, "descParamInfos");
	const grows: Growth[] = [];
	const said = effectOf(data, effect).replace(
		/\{(\d+)(?::([^{}]*))?\}/g,
		(slot, i: string, format: string | undefined) => {
			const info = infos[Number(i)];
			const base = board.get(text(info, "descParamBase").toLowerCase());
			if (base === undefined) return slot;
			grows.push({
				base,
				perLayer: board.get(text(info, "descParamPerStack").toLowerCase()) ?? 0,
				max: num(info, "descParamMax"),
				percent: format?.endsWith("%") ?? false,
				digits: format?.split(".")[1]?.replace(/[^0]/g, "").length ?? 0,
			});
			return `{${grows.length - 1}}`;
		},
	);
	return { text: said, grows };
}

function operatorsOf(
	shared: Json | undefined,
	data: Json,
	characters: ReadonlyMap<string, Json>,
	bonds: readonly Bond[],
): Operator[] {
	const base = (id: string) => {
		const character = characters.get(id) ?? null;
		return {
			id,
			name: plain(text(character, "name")) || id,
			job: PROFESSIONS[text(character, "profession")] ?? "",
			ground: text(character, "position") !== "RANGED",
		};
	};
	const room = roomOf(data);
	const traitBy = (id: string) => at(data, "garrisonDataDict", id);
	const traitsOf = (piece: Json | undefined) =>
		list(piece, "garrisonIds").map((trait) => at(data, "garrisonDataDict", String(trait)));
	const pieces = entries(data, "charShopChessDatas").flatMap(([id, piece]): Operator[] => {
		const operator = text(piece, "charId");
		if (operator === "") return [];
		const tier = num(piece, "chessLevel");
		const own = at(data, "charChessDataDict", id);
		const traits = traitsOf(own);
		const golden = at(data, "charChessDataDict", text(piece, "goldenChessId"));
		const cheaper = traits.find((trait) => text(trait, "effectType") === "SERVER_CHESS_PRICE");
		const standIn = text(piece, "backupCharId");
		return [
			{
				...base(operator),
				tier,
				price:
					num(data, "shopCharChessInfoData", String(tier), 0, "purchasePrice") -
					(boardOf(at(cheaper, "blackboard")).get("price") ?? 0),
				bonds: list(own, "bondIds").map(String),
				trait: plain(text(own, "desc")),
				elite: plain(text(golden, "desc")),
				gains: { ordinary: gainsOf(traits, room, traitBy), elite: gainsOf(traitsOf(golden), room, traitBy) },
				standIn: standIn === "" || standIn === operator ? null : standIn,
				given: isTrue(piece, "isHidden"),
				own: false,
			},
		];
	});
	return [...pieces, ...ownOperators(shared, data, characters, bonds, new Set(pieces.map(({ id }) => id)), base)];
}

/** The six-star operators a player may bring beside the season's: they belong to the bonds of their sides. */
function ownOperators(
	shared: Json | undefined,
	data: Json,
	characters: ReadonlyMap<string, Json>,
	bonds: readonly Bond[],
	known: ReadonlySet<string>,
	base: (id: string) => Pick<Operator, "id" | "name" | "job" | "ground">,
): Operator[] {
	const rarities = new Set(entries(data, "diyChessDict").map(([, rarity]) => String(rarity)));
	const sides = new Map(
		bonds
			.filter(({ core }) => core)
			.flatMap(({ id }) =>
				list(shared, "bondInfoDict", id, "powerIdList").map((side) => [String(side), id] as const),
			),
	);
	const helpers = new Set(list(data, "constData", "systemCustomChar").map(String));
	return [...characters].flatMap(([id, character]): Operator[] => {
		const playable = text(character, "profession") in PROFESSIONS && !isTrue(character, "isNotObtainable");
		if (!playable || known.has(id) || helpers.has(id) || !rarities.has(text(character, "rarity"))) return [];
		const powers = [at(character, "mainPower"), ...list(character, "subPower"), character].flatMap((power) =>
			["nationId", "groupId", "teamId"].map((key) => sides.get(text(power, key))),
		);
		const own = [...new Set(powers.filter((bond) => bond !== undefined))];
		return [
			{
				...base(id),
				tier: OWN_TIER,
				price: num(data, "shopCharChessInfoData", String(OWN_TIER), 0, "purchasePrice"),
				bonds: own.length > 0 ? own : [text(data, "constData", "fallbackBondId")],
				trait: "",
				elite: "",
				standIn: null,
				given: false,
				own: true,
			},
		];
	});
}

/** One of an enemy's numbers, where it is given at all. */
function given(attributes: Json | undefined, name: string): number | undefined {
	const value = at(attributes, name);
	return isTrue(value, "m_defined") ? num(value, "m_value") : undefined;
}

/** An enemy's armour in a level: what the level itself says, else what the list of enemies does at that strength. */
function armourIn(game: Tables, level: Json | undefined, id: string): Armour | undefined {
	const here = list(level, "enemyDbRefs").find((enemy) => text(enemy, "id") === id);
	if (here === undefined) return undefined;
	const known = list(
		list(game("enemy_database"), "enemies").find((enemy) => text(enemy, "Key") === id),
		"Value",
	);
	const places = [
		at(here, "overwrittenData", "attributes"),
		at(
			known.find((one) => num(one, "level") === num(here, "level")),
			"enemyData",
			"attributes",
		),
		at(known[0], "enemyData", "attributes"),
	];
	const [def, res] = ["def", "magicResistance"].map(
		(name) => places.map((place) => given(place, name)).find((value) => value !== undefined) ?? 0,
	) as [number, number];
	return { def, res };
}

/** What the game says about an enemy, and how well it is armoured. */
function enemyOf(game: Tables, id: string) {
	const page = at(game("enemy_handbook_table"), "enemyData", id);
	const stats = at(
		list(game("enemy_database"), "enemies").find((enemy) => text(enemy, "Key") === id),
		"Value",
		0,
		"enemyData",
	);
	const notes = list(page, "abilityList").map((line) => ({
		text: plain(text(line, "text")),
		isTitle: text(line, "textFormat") === "TITLE",
	}));
	return {
		name: plain(text(page, "name")) || plain(text(stats, "name", "m_value")) || id,
		def: num(stats, "attributes", "def", "m_value"),
		res: num(stats, "attributes", "magicResistance", "m_value"),
		notes,
	};
}

function leadersOf(game: Tables, shared: Json | undefined, data: Json, levels: Levels): Leader[] {
	const places = leaderLevels(data);
	return entries(data, "bossInfoDict").map(([id, leader]): Leader => {
		const own = at(shared, "bossInfoDict", id);
		const hidden = isTrue(leader, "isHidingBoss");
		const enemy = text(own, "enemyId");
		const stats = enemyOf(game, enemy);
		// One page tells both: from its title on, what the leader does as the hidden one.
		const { notes, name } = enemyOf(game, text(own, "handbookEnemyId") || enemy);
		const from = notes.findIndex(({ isTitle }) => isTitle);
		return {
			id,
			enemy,
			name,
			hidden,
			life: Object.fromEntries(entries(leader, "bloodDataDict").map(([mode, life]) => [mode, Number(life)])),
			def: stats.def,
			res: stats.res,
			armour: Object.fromEntries(
				places.flatMap(({ mode, leader: other, level }) => {
					const armour = other === id ? armourIn(game, levels(level), enemy) : undefined;
					return armour === undefined ? [] : [[mode, armour] as const];
				}),
			),
			notes: (from < 0 ? notes : hidden ? notes.slice(from + 1) : notes.slice(0, from))
				.filter(({ isTitle }) => !isTitle)
				.map((note) => note.text),
		};
	});
}

function foesOf(game: Tables, shared: Json | undefined, data: Json, levels: Levels): Foe[] {
	const listed = levels(text(shared, "constData", "enemyDataLevelId"));
	const special = entries(data, "specialEnemyInfoDict");
	return entries(shared, "enemyTypeDatas")
		.filter(([, kind]) => isTrue(kind, "involveRandom"))
		.map(
			([id, kind]): Foe => ({
				id,
				name: plain(text(kind, "name")).replace(/^.*·/, ""),
				text: plain(text(kind, "description")),
				picture: text(kind, "icon"),
				enemies: special
					.filter(([, enemy]) => text(enemy, "type") === id)
					.map(([, enemy]) => {
						const key = text(enemy, "specialEnemyKey");
						const { notes, ...rest } = enemyOf(game, key);
						const said = notes.filter(({ isTitle }) => !isTitle).map((note) => note.text);
						return { id: key, ...rest, ...armourIn(game, listed, key), notes: said };
					}),
			}),
		);
}

/** The colours a mode's name comes in, by the game's word for how hard it is. */
const DIFFICULTIES: Readonly<Record<string, Mode["difficulty"]>> = {
	FUNNY: "standard",
	FAST: "hard",
	NORMAL: "hard",
	HARD: "harder",
	ABYSS: "hardest",
};

function modesOf(shared: Json | undefined, data: Json): Mode[] {
	return entries(data, "modeDataDict")
		.filter(([, mode]) => text(mode, "modeType") !== "LOCAL")
		.toSorted(([, a], [, b]) => num(a, "sortId") - num(b, "sortId"))
		.map(
			([id, mode]): Mode => ({
				id,
				name: plain(text(mode, "name")),
				together: text(mode, "modeType") === "MULTI",
				difficulty: DIFFICULTIES[text(mode, "modeDifficulty")] ?? null,
				without: list(mode, "inactiveBondIdList").map(String),
				rounds: entries(data, "battleDataDict", id)
					.toSorted(([a], [b]) => Number(a) - Number(b))
					.map(([round, levels]) => {
						const turn = at(shared, "turnInfoDataDict", id, round);
						return {
							cards: list(levels).some((level) => isTrue(level, "isSpPrepare")),
							leader: isTrue(turn, "isBossTurn"),
						};
					}),
				shop: entries(data, "shopLevelDataDict", id)
					.toSorted(([a], [b]) => Number(a) - Number(b))
					.map(([, level]) => ({
						upgrade: num(level, "initialUpgradePrice"),
						operators: num(level, "charChessCount"),
					})),
			}),
		);
}

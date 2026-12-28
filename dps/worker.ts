// Works out what the operators on a board do to the match's leader, in a process of its own: some take a second, and
// all of it goes when this ends. The formulas and their numbers are those of stronghold-dps-calculator (`engine/`,
// `data/`); here a board is put as it wants it, and its answer as the page shows it. Runs on plain Node.
//
// The numbers were taken from the game's tables of one day. An operator whose tier, bonds or trait the season tells
// otherwise by now, or a bond whose numbers changed, is left out of the answer: better none than an old one.
import { readFile } from "node:fs/promises";
import type { DamageAsk, DamageDone, Training } from "../contract.ts";
import type { Operator, Season } from "../season.ts";
import bondsJson from "./data/generated/bonds.json" with { type: "json" };
import bossesJson from "./data/generated/bosses.json" with { type: "json" };
import metaJson from "./data/generated/meta.json" with { type: "json" };
import operatorsJson from "./data/generated/operators.json" with { type: "json" };
import skillsJson from "./data/generated/skills.json" with { type: "json" };
import { calculate } from "./engine/index.ts";
import type { BondData, BondSetting, BossData, CalcResult, OperatorData, SkillData } from "./engine/types.ts";

export interface DamageWork {
	/** The season's file, to tell what has changed since. */
	readonly season: string;
	readonly ask: DamageAsk;
}

const OPERATORS = operatorsJson as unknown as readonly OperatorData[];
const BONDS = new Map((bondsJson as unknown as readonly BondData[]).map((bond) => [bond.bondId, bond]));
const BOSSES = bossesJson as unknown as readonly BossData[];
const SKILLS = skillsJson as unknown as Readonly<Record<string, SkillData>>;
const CULTIVATION: Readonly<Record<Training, number>> = { none: 1, one: 1001, two: 2001, two60: 2060 };
/** The bond whose members swallow who stands in front of them. */
const SWALLOWING = "egirShip";
/** What it says where the prey of an 阿戈尔 operator isn't given: the page has its own words for that. */
const NOT_ASKED = "未填写吞噬";
const NOTES_MAX = 12;
const PARTS_MAX = 12;

const bare = (text: string | null | undefined) =>
	(text ?? "").replace(/<(?:[@$][^<>]*|\/[a-z]*)>/gi, "").replace(/\\n|\s/g, "");
const short = (text: string) => bare(text).slice(0, 300);
const whole = (value: number) => (Number.isFinite(value) ? Math.round(value) : 0);
const tenth = (value: number) => (Number.isFinite(value) ? Math.round(value * 10) / 10 : null);

/** The calculator's operator for the season's, if nothing it goes by has changed. */
function sameIn(operator: Operator): OperatorData | undefined {
	const found =
		OPERATORS.find(({ charId }) => charId === operator.id) ??
		// The one with more than one form has another id there.
		OPERATORS.find(({ name, shopLevel }) => name === operator.name && shopLevel === operator.tier);
	if (found === undefined) return undefined;
	if (operator.own) return found.diy === true ? found : undefined;
	const isSame =
		found.shopLevel === operator.tier &&
		found.bondIds.toSorted().join() === operator.bonds.toSorted().join() &&
		bare(found.tiers.a.chessDesc) === bare(operator.trait) &&
		bare(found.tiers.b.chessDesc) === bare(operator.elite);
	return isSame ? found : undefined;
}

/** The bonds whose numbers aren't those of the season any more. */
function changedBonds(season: Season): ReadonlySet<string> {
	return new Set(
		season.bonds
			.filter(({ id, grows, steps }) => {
				const bond = BONDS.get(id);
				if (bond === undefined || bond.activeCount !== steps[0]) return true;
				const numbers = new Set(bond.buffs.flatMap(({ blackboard }) => Object.values(blackboard.nums)));
				return grows.some(({ base, perLayer }) => [base, perLayer].some((one) => one !== 0 && !numbers.has(one)));
			})
			.map(({ id }) => id),
	);
}

/** Where a step of a sum comes from, in the players' words. */
function sourceOf(source: string, label: string): string {
	const [kind = "", id = ""] = source.split(":");
	if (kind === "bond") return BONDS.get(id)?.name ?? "盟约";
	if (kind === "skill") return "技能";
	if (kind === "talent") return "天赋";
	if (kind === "garrison") return "特质";
	if (kind === "potential") return "潜能";
	if (kind === "cultivateEffectList") return "练度";
	return /^[\w:.]*$/.test(label) ? "其他" : short(label);
}

/** The attack as a sum people can follow: `392 · 潜能 +23 · 练度 ×1.1 · 精准 +34%`. */
function attackOf(result: CalcResult): string {
	const steps = (result.skill ?? result.normal).stats.derivation.atk;
	return steps
		.flatMap(({ op, value, source, label }, i) => {
			if (i === 0) return [`${Math.round(value)}`];
			const from = sourceOf(source, label);
			if (op === "add") return value === 0 ? [] : [`${from} ${value > 0 ? "+" : ""}${Math.round(value)}`];
			if (op === "pct")
				return value === 0 ? [] : [`${from} ${value > 0 ? "+" : ""}${Math.round(value * 1000) / 10}%`];
			return op === "mul" && value !== 1 ? [`${from} ×${Math.round(value * 1000) / 1000}`] : [];
		})
		.join(" · ")
		.slice(0, 600);
}

type Skill = DamageDone["pieces"][number]["skills"][number];

function skillOf(id: string, isUsual: boolean, result: CalcResult): Skill {
	const phase = result.skill ?? result.normal;
	const cycle = result.cycle;
	return {
		id,
		name: SKILLS[id]?.name ?? id,
		isUsual,
		average: whole(result.totalDamage.value / result.totalDamage.durationSec),
		during: result.skill === null ? null : whole(result.skill.dps),
		before: whole(result.normal.dps),
		every: cycle === null ? null : tenth(cycle.spRecoverSec),
		lasts: cycle === null ? null : tenth(cycle.skillDurationSec),
		isNear: result.accuracy === "approx",
		attack: whole(phase.stats.atk),
		interval:
			tenth(phase.stats.attackInterval * 10) === null ? 0 : Math.round(phase.stats.attackInterval * 100) / 100,
		from: attackOf(result),
		parts: phase.components
			.filter(({ countsTowardDps, dps }) => countsTowardDps && dps > 0)
			.toSorted((a, b) => b.dps - a.dps)
			.slice(0, PARTS_MAX)
			.map(({ label, damageType, perHit, dps }) => ({
				name: short(label).slice(0, 80),
				kind:
					damageType === "arts"
						? "arts"
						: damageType === "true"
							? "true"
							: damageType === "elemental"
								? "elemental"
								: "physical",
				hit: whole(perHit),
				dps: whole(dps),
			})),
		notes: [
			...new Set(
				[...(result.assumptions ?? []), ...result.notes].filter((note) => !note.includes(NOT_ASKED)).map(short),
			),
		].slice(0, NOTES_MAX),
	};
}

export function damageOf(season: Season, ask: DamageAsk): DamageDone {
	const boss = BOSSES.find(({ bossId }) => bossId === ask.leader);
	const attributes = boss?.attributes;
	if (boss === undefined || attributes == null || boss.hpByMode[ask.mode] === undefined)
		return { target: null, pieces: [] };
	const changed = changedBonds(season);
	const known = new Map(season.operators.map((operator) => [operator.id, operator]));
	const cultivation = CULTIVATION[ask.training];
	const pieces = ask.pieces.map(({ operator: id, elite, isNear, eats }) => {
		const none = { operator: id, elite, skills: [] };
		const operator = known.get(id);
		const found = operator && sameIn(operator);
		if (operator === undefined || found === undefined) return none;
		// One of its bonds counts otherwise now: so would its numbers.
		if (ask.bonds.some(({ bond }) => changed.has(bond) && found.bondIds.includes(bond))) return none;
		const eaten = eats === null ? undefined : known.get(eats.operator);
		const prey = eaten && sameIn(eaten);
		const swallowed =
			prey === undefined || eats === null
				? 0
				: prey.tiers[eats.elite ? "b" : "a"].attributes.atk *
					(metaJson.cultivation[`${cultivation}` as "1"]?.atk ?? 1);
		const bonds = ask.bonds
			.filter(({ bond }) => BONDS.has(bond) && !changed.has(bond))
			.map(
				({ bond, layers, members }): BondSetting => ({
					bondId: bond,
					stacks: Math.min(999, layers),
					activeChars: members,
					inRange: isNear,
					...(bond === SWALLOWING && swallowed > 0 ? { devouredAtk: swallowed } : {}),
				}),
			);
		const skills = found.skillIds.flatMap((skillId, i): Skill[] => {
			try {
				const result = calculate({
					charId: found.charId,
					tier: elite ? "b" : "a",
					skillId,
					equips: [],
					bonds,
					bossId: boss.bossId,
					modeId: ask.mode,
					cultivation,
					potential: ask.potential,
					...(operator.own ? { diyShopLevel: operator.tier } : {}),
				});
				return [skillOf(skillId, i === found.defaultSkillIndex, result)];
			} catch {
				// A skill the calculator has no way for; the others are told.
				return [];
			}
		});
		return { ...none, skills };
	});
	return { target: { name: boss.name, def: attributes.def, res: attributes.magicResistance }, pieces };
}

if (process.argv[2] !== undefined && import.meta.main) {
	const { season, ask } = JSON.parse(process.argv[2]) as DamageWork;
	process.stdout.write(JSON.stringify(damageOf(JSON.parse(await readFile(season, "utf8")) as Season, ask)));
}

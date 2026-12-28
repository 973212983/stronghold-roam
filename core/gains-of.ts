// The layers a trait may add in a round, out of the game's own fields for it (`garrisonDataDict`). What a trait gives the
// moment an operator is bought (`SERVER_GAIN`) or as a rest begins (`SERVER_PREP_START`) is in the layers a shop shows
// already; what is left of the round is the rest's end, the battle and its end.
import type { Gain, Gains, Raise } from "../season.ts";
import { type Json, num, text } from "./json.ts";
import { boardOf } from "./words.ts";

/** The most operators on the field, and beside it. */
export interface Room {
	readonly field: number;
	readonly bench: number;
}
/** A trait by its id: one may hand another out. */
export type TraitBy = (id: string) => Json | undefined;

const TIERS = 6;
/** What an operator sells for, as long as nothing raises it. */
const SELLS = 1;
/** The game's names for tiles around an operator who faces right. */
const RANGES: Readonly<Record<string, Raise["whose"]>> = { "1-1": "front", "x-4": "around" };
const BESIDE: Readonly<Record<string, "front" | "behind">> = { "1-1": "front", "b-4": "behind" };

interface Found {
	readonly gains?: readonly Gain[];
	readonly raise?: Raise;
	readonly copies?: true;
	readonly echo?: number;
	/** More comes of it, which hangs on who stands where. */
	readonly open?: true;
	/** More comes of it, and nobody can say how much. */
	readonly vague?: true;
}
const VAGUE: Found = { open: true, vague: true };

function foundOf(trait: Json, room: Room, byId: TraitBy, sells: number): Found {
	const event = text(trait, "eventType");
	const effect = text(trait, "effectType");
	const words = wordsOf(trait);
	const board = boardOf((trait as { readonly blackboard?: Json }).blackboard);
	const at = (key: string) => board.get(key) ?? 0;
	const named = (words.get("bond_id") ?? words.get("bond") ?? "").split(",").filter((id) => id !== "");
	const bonds = named.length === 0 || named[0] === "SELF" ? "own" : named;

	if (event === "IN_BATTLE") {
		if (effect !== "ADD_BOND") return {};
		if (words.get("garrison_trigger_buff_key")?.endsWith("bondstackmax"))
			return raiseOf(byId(words.get("garrison_trigger_buff_garrison_key") ?? ""));
		if (board.has("max_add") || board.has("max_factor")) return raiseOf(trait);
		const given = words.get("give_garrison_id");
		if (given !== undefined) {
			// The trait handed over is the other's own from then on.
			const other = byId(given);
			const echo = boardOf((other as { readonly blackboard?: Json } | undefined)?.blackboard).get("extra_cnt");
			if (echo !== undefined) return { open: true, echo };
			const theirs = other === undefined ? VAGUE : foundOf(other, room, byId, sells);
			if (theirs.vague === true || theirs.gains === undefined) return VAGUE;
			// To everybody of a bond, each with a limit of their own; else to who stands in front.
			const of = words.get("check_bond_id");
			if (of !== undefined)
				return { gains: theirs.gains.map((gain) => ({ ...gain, to: "members", of, handed: true })) };
			return { open: true, gains: theirs.gains.map((gain) => ({ ...gain, to: "front", handed: true })) };
		}
		if (board.has("extra_cnt")) return VAGUE;
		const kind = words.get("bond_type");
		// Layers for the battle alone are gone after it.
		if (kind === undefined || at("bond_add_as_tmp") > 0) return {};
		const most = at("max_add_count_per_battle");
		if (most <= 0) return VAGUE;
		const battle = { in: "battle" as const, ...(at("bond_add_count") > 0 ? { step: at("bond_add_count") } : {}) };
		if (kind === "bond_allinrange") {
			const to = BESIDE[words.get("bond_range_id") ?? ""];
			return to === undefined ? VAGUE : { open: true, gains: [{ bonds: "own", least: 0, most, to, ...battle }] };
		}
		return kind === "bond_by_id" || kind === "bond_self" ? { gains: [{ bonds, least: 0, most, ...battle }] } : VAGUE;
	}

	const away = words.get("conditionkey") === "character_target_inboard" ? {} : { away: true as const };
	const one = (gain: Omit<Gain, "bonds" | "away"> & { readonly bonds?: Gain["bonds"] }): Found => ({
		gains: [{ bonds, ...gain, ...away }],
	});
	if (event === "SERVER_REFRESH_SHOP")
		return effect === "SERVER_GAIN_BOND_LAYER_BY_REFRESH_CNT" ? one({ least: 0, most: at("layer") }) : {};
	if (event !== "SERVER_PREP_FIN" && event !== "SERVER_BATTLE_FIN") return {};
	const when = event === "SERVER_PREP_FIN" ? ({ in: "rest" } as const) : {};
	/** So many for each of something, up to a limit where there is one. */
	const forEach = (of: NonNullable<Gain["each"]>["of"], room: number, many: number, certain: boolean) =>
		one({ least: 0, most: at("max") > 0 ? at("max") : room * many, each: { of, many, certain }, ...when });
	/** The same for the operator and who stands next to them. */
	const beside = (least: number, most: number): Found => {
		const to = words.get("dir");
		if (to !== "front" && to !== "behind") return { ...one({ least, most, ...when }), ...VAGUE };
		const gain = { bonds: "own", least, most, ...when, ...away } as const;
		return { open: true, gains: [gain, { ...gain, to }] };
	};
	switch (effect) {
		case "SERVER_ADD_BOND":
		case "SERVER_ADD_BOND_CHESS_ALL":
			return one({ least: at("count"), most: at("count"), ...when });
		case "SERVER_ADD_BOND_ACTIVATED_MOST_LAYER":
			return one({ bonds: "top", least: at("count"), most: at("count"), ...when });
		case "SERVER_ADD_BOND_POSITION":
			return beside(at("count"), at("count"));
		// What they sell for may just have gone up.
		case "SERVER_ADD_BOND_POSITION_COUNT_SELL_PRICE":
			return beside(at("multi") * SELLS, at("multi") * sells);
		case "SERVER_ADD_BOND_IN_HAND":
			return { open: true, ...one({ bonds: "own", least: at("count"), most: at("count"), to: "bench", ...when }) };
		case "SERVER_FRONT_SAME_EFFECT_PREP_FIN":
			return { open: true, copies: true };
		case "SERVER_ADD_ACTIVATED_BOND_BY_ALIVE_CHAR":
		case "SERVER_ADD_BOND_BOARD_EQUIP_CHAR":
			return forEach("field", room.field, at("count"), false);
		case "SERVER_ADD_BOND_ROUND_COIN_COST":
		case "SERVER_ADD_BOND_BOARD_SELL_PRICE":
			return at("max") > 0 ? one({ least: 0, most: at("max"), ...when }) : VAGUE;
		case "SERVER_ADD_REFRESH_CNT_MULTIPLIER_BOND_LAYER":
			return at("max_layer") > 0 ? one({ least: 0, most: at("max_layer"), ...when }) : VAGUE;
		case "SERVER_ADD_BOND_METHOD":
			switch (words.get("add_method")) {
				case "hand_count":
					return forEach("bench", room.bench, at("multi"), true);
				case "same_bond_diff_lv":
					return forEach("tiers", TIERS, at("multi"), true);
				case "same_row":
					return forEach("row", room.field, at("multi"), true);
				case "round_gain_char":
					return one({ least: 0, most: at("max") > 0 ? at("max") : room.field * at("multi"), ...when });
				default:
					return VAGUE;
			}
		// Layers for the battle alone made lasting ones: how many there are, the battle decides.
		case "SERVER_CONVERT_TEMP_BOND":
			return one({ least: 0, most: at("count") });
		case "SERVER_CONVERT_TEMP_BOND_BY_BOND_CHAR":
			return forEach("field", room.field, at("count"), false);
		default:
			// One this file doesn't know.
			return /BOND|SAME_EFFECT|TRIGGER/.test(effect) ? VAGUE : {};
	}
}

/** What a trait adds to the limits of others. */
function raiseOf(trait: Json | undefined): Found {
	if (trait === undefined) return VAGUE;
	const words = wordsOf(trait);
	const board = boardOf((trait as { readonly blackboard?: Json }).blackboard);
	const range = words.get("range_id");
	const whose = range === undefined ? "sharing" : RANGES[range];
	const bonds = words.get("filter_bond_ids")?.split(",");
	if (whose === undefined || (whose === "sharing" && board.get("filter_bond_by_self") !== 1)) return VAGUE;
	return {
		open: true,
		raise: {
			whose,
			...(bonds === undefined ? {} : { bonds }),
			add: board.get("max_add") ?? 0,
			factor: board.get("max_factor") ?? 0,
		},
	};
}

/** A trait's fields that hold words. */
function wordsOf(trait: Json): ReadonlyMap<string, string> {
	const { blackboard } = trait as { readonly blackboard?: Json };
	const all = Array.isArray(blackboard) ? (blackboard as readonly Json[]) : [];
	return new Map(
		all.flatMap((field) => {
			const said = text(field, "valueStr");
			return said === "" ? [] : [[text(field, "key"), said] as const];
		}),
	);
}

export function gainsOf(traits: readonly (Json | undefined)[], room: Room, byId: TraitBy = () => undefined): Gains {
	const own = traits.filter((trait) => trait !== undefined && trait !== null && typeof trait === "object") as Json[];
	const dearer = own.find((trait) => text(trait, "effectType") === "SERVER_SELF_SELL_PRICE_DELTA");
	const sells =
		SELLS + (boardOf((dearer as { readonly blackboard?: Json } | undefined)?.blackboard ?? null).get("max") ?? 0);
	const found = own.map((trait) => foundOf(trait, room, byId, sells));
	// The game's tables hold such a trait twice, as what sets it off and as what it does.
	const echo = found.reduce((sum, one) => sum + (one.echo ?? 0), 0);
	const raises = [...new Map(found.flatMap(({ raise }) => (raise ? [[JSON.stringify(raise), raise]] : []))).values()];
	return {
		known: found.flatMap(({ gains = [] }) => gains.filter(({ most }) => most > 0)),
		open: found.some(({ open }) => open === true),
		...(raises.length === 0 ? {} : { raises }),
		...(echo === 0 ? {} : { echo }),
		...(found.some(({ copies }) => copies) ? { copies: true as const } : {}),
		...(found.some(({ vague }) => vague) ? { vague: true as const } : {}),
	};
}

/** The room a match has, by the game's own numbers. */
export const roomOf = (data: Json): Room => ({
	field: num(data, "constData", "maxBattleChessCnt") || 8,
	bench: num(data, "constData", "maxDeckChessCnt") || 10,
});

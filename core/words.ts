// The game's own texts made plain: rich text tags dropped, numbers filled in.
import { type Json, list, num, text } from "./json.ts";

/** A text as people read it. What the game writes in angle brackets (`<战斗中>`) stays. */
export const plain = (value: string) =>
	value
		.replace(/<(?:[@$][^<>]*|\/[a-z]*|(?:color|size|p|image)[ =][^<>]*|[ib])>/gi, "")
		.replace(/\\n|\r\n?/g, "\n")
		.replace(/[ \t]*\n\s*/g, "\n")
		.trim();

/** The numbers of an effect, by lower-case name. */
export const boardOf = (value: Json | undefined): ReadonlyMap<string, number> =>
	new Map(
		list(value)
			.filter((entry) => text(entry, "valueStr") === "")
			.map((entry) => [text(entry, "key").toLowerCase(), num(entry, "value")]),
	);

export const PROFESSIONS: Readonly<Record<string, string>> = {
	PIONEER: "先锋",
	WARRIOR: "近卫",
	TANK: "重装",
	SNIPER: "狙击",
	CASTER: "术师",
	MEDIC: "医疗",
	SUPPORT: "辅助",
	SPECIAL: "特种",
};

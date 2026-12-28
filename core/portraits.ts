// Which pictures of an operator a card of the shop may show: their own, before and after promotion, and those of their
// outfits, whichever the player wears.
import type { Season } from "../season.ts";
import type { Tables } from "./game.ts";
import { entries, text } from "./json.ts";

export interface Portrait {
	readonly operator: string;
	/** The picture's name: `char_185_frncat_2`, `char_185_frncat_marthe#12`. */
	readonly picture: string;
}

export function portraitsOf(game: Tables, season: Season): Portrait[] {
	const shown = new Set(season.operators.flatMap(({ id, standIn }) => (standIn === null ? [id] : [id, standIn])));
	const found = entries(game("skin_table"), "charSkins").flatMap(([, skin]): Portrait[] => {
		// An operator with a second profession has pictures under a name of its own.
		const operator = text(skin, "tmplId") || text(skin, "charId");
		const picture = text(skin, "portraitId");
		return shown.has(operator) && picture !== "" ? [{ operator, picture }] : [];
	});
	return [...new Map(found.map((one) => [one.picture, one])).values()];
}

// The looks the reader compares a screen with (`../read/looks.ts`), made of the game's own pictures: how each of them is
// cut is how the game shows it on its pages.

import { GLYPH_HALF, GLYPH_SCALE } from "../read/briefing.ts";
import { FACE, GLYPH } from "../read/looks.ts";
import { around, LIGHT, look, type Pixels, SOLID, type Value } from "../read/pixels.ts";

/** What a card of the shop shows clearly of an operator's portrait (180 by 360), clear of its name and signs. */
const CARD = { x: 64.9, y: 84.0, width: 89.4, height: 110.6 };

const sent = (cells: Float32Array): string => Buffer.from(cells.map((cell) => Math.round(cell))).toString("base64");

/** A portrait lies over the card's own grey. */
const OVER: Value = (red, green, blue, solid) =>
	(LIGHT(red, green, blue, solid) * solid) / 255 + 128 * (1 - solid / 255);

/** A bond's icon, as large as its disc shows it. */
export const bondLook = (icon: Pixels): string =>
	sent(look(icon, around(icon.width / 2, icon.height / 2, GLYPH_HALF / GLYPH_SCALE), GLYPH, SOLID));

export const foeLook = (icon: Pixels): string =>
	sent(look(icon, around(icon.width / 2, icon.height / 2, icon.width / 2), GLYPH, SOLID));

export const leaderLook = (picture: Pixels): string =>
	sent(look(picture, around(picture.width / 2, picture.height / 2, picture.width / 2), GLYPH, LIGHT));

export function faceLook(portrait: Pixels): string {
	const scale = portrait.width / 180;
	const box = { x: CARD.x * scale, y: CARD.y * scale, width: CARD.width * scale, height: CARD.height * scale };
	return sent(look(portrait, box, FACE, OVER));
}

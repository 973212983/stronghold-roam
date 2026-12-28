// What the made-up season's screens are read with, as the server would make it.
import { bondLook, faceLook, foeLook, leaderLook } from "../core/looks-of.ts";
import { BONDS, bondIcon, foeIcon, leaderPicture, OPERATORS, portrait, SEASON } from "./world.ts";

export const LOOKS = {
	bonds: Object.fromEntries(BONDS.map(({ id }) => [id, bondLook(bondIcon(id))])),
	leaders: Object.fromEntries(["enemy_0", "enemy_1"].map((id) => [id, leaderLook(leaderPicture(id))])),
	foes: Object.fromEntries(SEASON.foes.map(({ id }) => [id, foeLook(foeIcon(id))])),
	faces: Object.fromEntries(
		["char_999_stand", ...OPERATORS.map((one) => one.id)].map((id) => [id, [faceLook(portrait(id))]]),
	),
};

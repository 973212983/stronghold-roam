// What the reading page tells the server and what it hears back, checked on the way in. The page takes only the types.
import { arr, bool, int, lit, nullable, obj, PersonId, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { Battle, Brief, CARDS_MAX, GameId, Match, Now, Placed, ReadPhase, Standing } from "./contract.ts";

const GIFTS_MAX = 3;

export const Told = obj({
	/** One open tab: of two, the one that began to read last is heard. */
	page: str({ min: 8, max: 40 }),
	/** Counts up with each word of a tab: one that was sent again is heard once. */
	seq: int({ min: 0 }),
	/** `null`: the tab reads nothing. */
	phase: nullable(ReadPhase),
	/** The tab has just begun to read. */
	begins: bool(),
	word: nullable(
		union([
			obj({ kind: lit("briefing"), brief: Brief }),
			obj({ kind: lit("shop"), now: Now, bought: arr(GameId, { max: CARDS_MAX }) }),
			obj({ kind: lit("gift"), offered: arr(GameId, { max: GIFTS_MAX }) }),
			obj({ kind: lit("took"), operator: nullable(GameId) }),
			obj({ kind: lit("placed"), placed: Placed }),
			obj({ kind: lit("battle"), battle: Battle }),
		]),
	),
});
export type Told = Static<typeof Told>;

/** A word with the key that says whose it is. */
export const Said = obj({ key: str({ max: 100 }), told: Told });
export type Said = Static<typeof Said>;

/** What a player's tab is told back: their own match and what it asks them. */
export const Heard = obj({
	person: PersonId,
	match: nullable(Match),
	/** The room they are in. */
	room: nullable(obj({ number: int(), people: int() })),
	gift: nullable(arr(GameId)),
	/** Who stands where on the squad's boards. */
	standings: arr(Standing),
	/** Another tab of theirs reads now. */
	isTaken: bool(),
});
export type Heard = Static<typeof Heard>;

/** The answer to a word, with the season's files to read with. */
export interface Answer extends Heard {
	readonly files: string | null;
	readonly hasLooks: boolean;
	readonly progress: number | null;
	/** Another one after the server's side of the plugin began anew: what the page told by then may be told again. */
	readonly start: string;
	/** The page's code as it is served now: a tab with another goes on with its own. */
	readonly build: string;
}

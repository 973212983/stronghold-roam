// What becomes of what the reading page tells (`../reader/page.ts`): a briefing puts the player in its match, their shop
// and layers go to their seat, and what they buy to their hand. The same rules as on the squad's page
// (`../page/reading.ts`), as one pure step on the matches: here each word is told once, in order.
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import type { Brief, Match, Now, Room } from "../contract.ts";
import { begun, handWith, isNext, lookedAt, type Player, seated, seatOf, shownTo, UNKNOWN } from "./match.ts";
import { filledIn, sameNow } from "./now.ts";

export type Word =
	| { readonly kind: "briefing"; readonly brief: Brief }
	| { readonly kind: "shop"; readonly now: Now; readonly bought: readonly string[] }
	/** Three operators, one of which the player took: the screen doesn't say which. */
	| { readonly kind: "gift"; readonly offered: readonly string[] }
	| { readonly kind: "took"; readonly operator: string | null };

/** What is remembered of a player between two words. */
export interface Memory {
	/** The briefing told last: its page may be opened again in the middle of the match. */
	readonly begun: string;
	readonly told: Now | null;
	readonly gift: readonly string[] | null;
	/** The gift that was answered: its page may stay on the screen for a while. */
	readonly answered: string;
}
export const FRESH: Memory = { begun: "", told: null, gift: null, answered: "" };

const keyOf = ({ off, leader }: Brief) => JSON.stringify([off.toSorted(), leader]);

/** The match a player sits in just now, and their seat. */
function placeOf(matches: readonly Match[], { person }: Player, at: number, room: Room | undefined) {
	const match = shownTo(matches, person, at, room);
	const seat = match && seatOf(match, person);
	return match === undefined || seat === undefined ? undefined : { match, seat };
}

export function followed(
	matches: readonly Match[],
	memory: Memory,
	player: Player,
	word: Word,
	at: EpochMs,
	id: string,
	room?: Room,
): { readonly matches: readonly Match[]; readonly memory: Memory } {
	switch (word.kind) {
		case "briefing": {
			const key = keyOf(word.brief);
			if (key === memory.begun) return { matches, memory };
			return {
				matches: begun(matches, player, word.brief, at, id, room).matches,
				memory: { ...memory, begun: key, told: null },
			};
		}
		case "gift": {
			if (word.offered.join() === memory.answered) return { matches, memory };
			return { matches, memory: { ...memory, gift: word.offered } };
		}
		case "took": {
			const next = { ...memory, gift: null, answered: memory.gift?.join() ?? memory.answered };
			const place = placeOf(matches, player, at, room);
			const { operator } = word;
			if (operator === null || place === undefined || !memory.gift?.includes(operator))
				return { matches, memory: next };
			const held = seated(matches, place.match.id, player, at, (seat) => handWith(seat, [{ operator, by: 1 }]));
			return { matches: held ?? matches, memory: next };
		}
		case "shop": {
			const place = placeOf(matches, player, at, room);
			// A shop of a match nobody told of: the page came late, or the next match began unseen.
			const isNew = place === undefined || isNext(place.seat, word.now);
			const now = filledIn(word.now, isNew ? null : (memory.told ?? place.seat.now));
			const there = isNew ? begun(matches, player, UNKNOWN, at, id, room) : { matches, id: place.match.id };
			const next = { ...memory, begun: isNew ? "" : memory.begun, told: now, answered: "" };
			// What was bought just as the match changed is nobody's to tell.
			const bought = isNew ? [] : word.bought;
			if (!isNew && bought.length === 0 && sameNow(place.seat.now, now)) return { matches, memory: next };
			const changes = bought.map((operator) => ({ operator, by: 1 }));
			const told = seated(there.matches, there.id, player, at, (seat) => lookedAt(handWith(seat, changes), now));
			return { matches: told ?? there.matches, memory: next };
		}
	}
}

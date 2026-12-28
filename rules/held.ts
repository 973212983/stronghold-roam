// What a player holds beside what their screen shows: whom one more copy makes elite, and who was noted down as bought
// but is nowhere to be seen any more. And how old what is known of them is.
import type { Board } from "./board.ts";
import { ELITE } from "./gain.ts";

/** Whether one more copy makes three of a kind: an elite operator. */
export const isNearElite = (own: number) => own % ELITE === ELITE - 1;

/**
 * Whom the person holds by what was noted, though neither their board nor the places beside it show one: most likely
 * sold, which no screen tells. Nobody while anything there isn't recognised: it could be them.
 */
export function unseenOf({ mine, placed }: Board): readonly string[] {
	const stands = mine && placed.get(mine.person);
	if (mine === undefined || stands === undefined) return [];
	const seen = [...stands.field.map(({ operator }) => operator), ...stands.bench];
	if (seen.length === 0 || seen.includes(null)) return [];
	return mine.hand.flatMap(({ operator, count }) => (count > 0 && !seen.includes(operator) ? [operator] : []));
}

const MINUTE = 60_000;
/** A round with its battle takes less: what is older is of a round long over. */
const OLD_MINUTES = 5;
export const minutesSince = (at: number, now: number) => Math.max(0, Math.floor((now - at) / MINUTE));
export const isOld = (at: number, now: number) => minutesSince(at, now) >= OLD_MINUTES;

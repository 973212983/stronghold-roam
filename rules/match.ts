// How matches change: pure steps on the squad's list of them. Who sits in a room (`rooms.ts`) plays its matches: the
// first briefing seen there begins one for all, and another briefing the next. Outside a room a match is its player's
// alone. A page opened in the middle of a match knows nothing of its briefing: in a room it is in the match the others
// play, else in one of its own (`UNKNOWN`) until the briefing is seen.
import type { EpochMs, PersonId } from "@earendil-works/pi-roam/v1";
import { type Brief, type Match, type Now, type Room, SEATS_MAX, type Seat } from "../contract.ts";
import { idIn, isOf, isRoomed } from "./rooms.ts";

export interface Player {
	readonly person: PersonId;
	readonly name: string;
}

const HOUR = 3_600_000;
/** How long after its start a briefing still means the same match: one takes less than an hour. */
const SAME_FOR = HOUR;
/** What a squad remembers. */
const KEPT_FOR = 12 * HOUR;
const KEPT = 24;
/** The most different operators in a hand: more than anyone holds. */
const HAND_MAX = 80;

/** How many bonds only one of two briefings leaves out. */
const apart = (a: readonly string[], b: readonly string[]) =>
	a.filter((one) => !b.includes(one)).length + b.filter((one) => !a.includes(one)).length;
const agree = <T>(a: T | null, b: T | null) => a === null || b === null || a === b;
/** Where so many bonds are left out, no two matches come this near each other. */
const MANY = 8;
const NEAR = 2;

/**
 * Whether two briefings tell of one match. What one of them couldn't read settles nothing; and a bond read wrongly, or
 * put right by hand, is no other match while the leader isn't another. Then neither is one that seems to be of a match
 * alone, or of another mode: the game shows the briefing in more than one look, and some are easily taken for another.
 */
export function sameBrief(a: Brief, b: Brief): boolean {
	if (!agree(a.leader, b.leader)) return false;
	if (Math.min(a.off.length, b.off.length) >= MANY) return apart(a.off, b.off) <= NEAR;
	return a.alone === b.alone && agree(a.mode, b.mode) && apart(a.off, b.off) === 0;
}

/** The briefing of a match nobody saw begin. */
export const UNKNOWN: Brief = { off: [], mode: null, alone: false, leader: null, foes: [] };
export const isUnknown = ({ off, mode, leader }: Brief) => off.length === 0 && mode === null && leader === null;

export const seatOf = (match: Match, person: PersonId): Seat | undefined =>
	match.seats.find((seat) => seat.person === person);

const newSeat = ({ person, name }: Player, now: EpochMs): Seat => ({
	person,
	name,
	hand: [],
	now: null,
	at: now,
});

/** What a player plays: their room's matches, and those they have to themselves. The newest first. */
const playedBy = (matches: readonly Match[], person: PersonId, room: Room | undefined) =>
	matches.filter((match) =>
		isRoomed(match) ? room !== undefined && isOf(match, room) : seatOf(match, person) !== undefined,
	);

const withoutSeat = (match: Match, person: PersonId): Match[] => {
	const seats = match.seats.filter((seat) => seat.person !== person);
	return seats.length === 0 ? [] : [{ ...match, seats }];
};

/** The player is in match `id` too now, and not in `before`: what they had there comes along. */
function moved(matches: readonly Match[], id: string, player: Player, now: EpochMs, before?: Match): Match[] {
	const seat = (before && seatOf(before, player.person)) ?? newSeat(player, now);
	return matches.flatMap((match) => {
		if (match.id === id)
			return [seatOf(match, player.person) === undefined ? { ...match, seats: [...match.seats, seat] } : match];
		return match === before ? withoutSeat(match, player.person) : [match];
	});
}

/** One of two briefings of a match may tell more than the other. */
const together = (known: Brief, brief: Brief): Brief => ({
	...known,
	mode: known.mode ?? brief.mode,
	leader: known.leader ?? brief.leader,
	foes: known.foes.length >= brief.foes.length ? known.foes : brief.foes,
});

/**
 * The player saw a briefing, or a shop of a match nobody told of (`UNKNOWN`): they are in its match, a new one if there
 * is none.
 */
export function begun(
	matches: readonly Match[],
	player: Player,
	brief: Brief,
	now: EpochMs,
	id: string,
	room?: Room,
): { readonly matches: Match[]; readonly id: string } {
	// Who plays alone does so in a room too.
	const group = brief.alone ? undefined : room;
	const own = playedBy(matches, player.person, room).filter((match) => now - match.at < SAME_FOR);
	const newest = own.find((match) => (group === undefined ? !isRoomed(match) : isOf(match, group)));
	const isMine = (match: Match) => seatOf(match, player.person) !== undefined;
	const isFree = (match: Match) => isMine(match) || (isRoomed(match) && match.seats.length < SEATS_MAX);
	/** What the player had before anybody knew which match it was. */
	const before = own.find((match) => isMine(match) && isUnknown(match.brief));

	if (isUnknown(brief)) {
		// The others of the room are in a match already that this player isn't in.
		if (newest !== undefined && isRoomed(newest) && !isMine(newest) && isFree(newest))
			return { matches: moved(matches, newest.id, player, now), id: newest.id };
	} else {
		const known = own.find((match) => !isUnknown(match.brief) && sameBrief(match.brief, brief) && isFree(match));
		if (known !== undefined) {
			const learned = matches.map((match) =>
				match === known ? { ...known, brief: together(known.brief, brief) } : match,
			);
			return { matches: moved(learned, known.id, player, now, before), id: known.id };
		}
		if (newest !== undefined && isUnknown(newest.brief) && isFree(newest)) {
			const learned = matches.map((match) => (match === newest ? { ...newest, brief } : match));
			return {
				matches: moved(learned, newest.id, player, now, before === newest ? undefined : before),
				id: newest.id,
			};
		}
	}
	const made = { id: idIn(group, id), at: now, brief, seats: [newSeat(player, now)] };
	return { matches: [made, ...matches.filter(({ at }) => now - at < KEPT_FOR)].slice(0, KEPT), id: made.id };
}

/** The match a player sits in just now, whatever its room. */
const seatedNow = (matches: readonly Match[], person: PersonId, room: Room | undefined, now: number) =>
	playedBy(matches, person, room).find((match) => seatOf(match, person) !== undefined && now - match.at < SAME_FOR);

/**
 * The player stepped into `room` in the middle of a match: theirs is the room's from then on, or, where the room plays
 * one already that may be the same, they take their seat there with what they hold. Who plays nothing just now takes a
 * seat in the room's. `id`: for a match that gets a new one.
 */
export function brought(matches: readonly Match[], player: Player, room: Room, now: EpochMs, id: string): Match[] {
	const own = seatedNow(matches, player.person, undefined, now);
	const there = matches.find((match) => isOf(match, room) && now - match.at < SAME_FOR);
	const seat = own && seatOf(own, player.person);
	if (own === undefined || seat === undefined || own.brief.alone) {
		if (there === undefined || there.seats.length >= SEATS_MAX) return [...matches];
		return moved(matches, there.id, player, now);
	}
	if (there === undefined) {
		const made = { ...own, id: idIn(room, id), seats: [seat] };
		return matches.flatMap((match) => (match === own ? [made, ...withoutSeat(own, player.person)] : [match]));
	}
	const isSame = isUnknown(there.brief) || isUnknown(own.brief) || sameBrief(there.brief, own.brief);
	const sits = seatOf(there, player.person) !== undefined;
	if (!isSame || (!sits && there.seats.length >= SEATS_MAX)) return [...matches];
	const brief = isUnknown(there.brief) ? own.brief : together(there.brief, own.brief);
	const seats = [...there.seats.filter(({ person }) => person !== player.person), seat];
	return matches.flatMap((match) =>
		match === there ? [{ ...there, brief, seats }] : match === own ? withoutSeat(own, player.person) : [match],
	);
}

/** The player left `room` in the middle of a match: they go on by themselves, with what they hold. */
export function taken(matches: readonly Match[], person: PersonId, room: Room, now: EpochMs, id: string): Match[] {
	const there = matches.find((match) => isOf(match, room) && seatOf(match, person) !== undefined);
	const seat = there && seatOf(there, person);
	if (there === undefined || seat === undefined || now - there.at >= SAME_FOR) return [...matches];
	return [
		{ ...there, id, seats: [seat] },
		...matches.flatMap((match) => (match === there ? withoutSeat(there, person) : [match])),
	];
}

/** Whether a player may change anything of a match: it is their room's, or theirs. */
export const mayChange = (match: Match, person: PersonId, room: Room | undefined) =>
	playedBy([match], person, room).length > 0;

/** The list with one match changed; `undefined` when there is no such match. */
function inMatch(matches: readonly Match[], id: string, change: (match: Match) => Match): Match[] | undefined {
	return matches.some((match) => match.id === id)
		? matches.map((match) => (match.id === id ? change(match) : match))
		: undefined;
}

export const bondSet = (matches: readonly Match[], id: string, bond: string, off: boolean) =>
	inMatch(matches, id, (match) => {
		const others = match.brief.off.filter((one) => one !== bond);
		return { ...match, brief: { ...match.brief, off: off ? [...others, bond] : others } };
	});

export const briefSet = (matches: readonly Match[], id: string, part: Partial<Pick<Brief, "leader" | "mode">>) =>
	inMatch(matches, id, (match) => ({ ...match, brief: { ...match.brief, ...part } }));

/** The caller's seat changed; they take one first if they have none and there is one. */
export function seated(
	matches: readonly Match[],
	id: string,
	player: Player,
	now: EpochMs,
	change: (seat: Seat) => Seat = (seat) => seat,
): Match[] | undefined {
	return inMatch(matches, id, (match) => {
		const own = seatOf(match, player.person);
		if (own === undefined && (!isRoomed(match) || match.seats.length >= SEATS_MAX)) return match;
		const seats = own === undefined ? [...match.seats, newSeat(player, now)] : match.seats;
		return {
			...match,
			seats: seats.map((seat) => (seat.person === player.person ? { ...change(seat), at: now } : seat)),
		};
	});
}

export function handWith(seat: Seat, changes: readonly { readonly operator: string; readonly by: number }[]): Seat {
	const counts = new Map(seat.hand.map(({ operator, count }) => [operator, count]));
	for (const { operator, by } of changes) counts.set(operator, Math.min(99, (counts.get(operator) ?? 0) + by));
	const hand = [...counts].flatMap(([operator, count]) => (count > 0 ? [{ operator, count }] : []));
	return { ...seat, hand: hand.slice(0, HAND_MAX) };
}

export const lookedAt = (seat: Seat, now: Now): Seat => ({ ...seat, now });

/** How long a match stays the one a page shows. */
const SHOWN_FOR = 2 * HOUR;
/** How long after their screen last changed somebody still plays the match before the room's newest. */
const STILL_FOR = HOUR / 6;

/**
 * The match a player's page shows: the newest of their room or their own. Who still plays the one before, as their
 * screen tells, stays in that one until it shows the next.
 */
export function shownTo(
	matches: readonly Match[],
	person: PersonId | undefined,
	now: number,
	room?: Room,
): Match | undefined {
	if (person === undefined) return undefined;
	const fresh = playedBy(matches, person, room).filter(({ at }) => now - at < SHOWN_FOR);
	const mine = fresh.find((match) => seatOf(match, person) !== undefined);
	const seat = mine && seatOf(mine, person);
	return seat !== undefined && seat.now !== null && now - seat.at < STILL_FOR ? mine : fresh[0];
}

/** The match a room plays just now, for who looks on. */
export const playedIn = (matches: readonly Match[], room: Room, now: number): Match | undefined =>
	matches.find((match) => isOf(match, room) && now - match.at < SHOWN_FOR);

/**
 * Whether a player's screen shows the match after the one they sit in: its round is behind, and so is its shop's level.
 * Neither ever falls in a match; a digit read wrongly takes only one of them along.
 */
const BACK = 2;
export function isNext(seat: Seat | undefined, { round, level }: Pick<Now, "round" | "level">): boolean {
	const before = seat?.now;
	if (before?.round == null || before.level === null || round === null || level === null) return false;
	return round <= before.round - BACK && level < before.level;
}

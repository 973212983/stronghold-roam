// Rooms: who plays together. A player opens one and the others step in; from then on every match of theirs is the
// room's, until they leave. Outside a room each has their own matches to themselves. Pure steps on the squad's list.
//
// Which room a match is of, its id says: `<room>.<rest>`. The matches' own shape stays as it is stored.
import type { EpochMs, PersonId } from "@earendil-works/pi-roam/v1";
import { type Match, type Room, SEATS_MAX } from "../contract.ts";
import type { Player } from "./match.ts";

/** A room where nobody began a match for so long is closed. */
const OPEN_FOR = 12 * 3_600_000;
const ROOMS_MAX = 40;
const LOWEST = 1000;
const HIGHEST = 9999;

export const isOpen = (room: Room, now: number) => now - room.at < OPEN_FOR;
export const roomOf = (rooms: readonly Room[], person: PersonId | undefined, now: number): Room | undefined =>
	rooms.find((room) => isOpen(room, now) && room.people.some((one) => one.person === person));

export const isRoomed = ({ id }: Pick<Match, "id">) => id.includes(".");
export const isOf = (match: Pick<Match, "id">, room: Room) => match.id.startsWith(`${room.id}.`);
/** `id` as one of the room's; a match's id is at most 40 letters. */
export const idIn = (room: Room | undefined, id: string) =>
	room === undefined ? id : `${room.id}.${id.replaceAll(/[.-]/g, "").slice(-30)}`;

const without = (rooms: readonly Room[], person: PersonId, now: number): Room[] =>
	rooms.flatMap((room) => {
		const people = room.people.filter((one) => one.person !== person);
		return people.length === 0 || !isOpen(room, now) ? [] : [{ ...room, people }];
	});

/** The player opens a room, `chance` (from 0 up to 1) picks its number. */
export function opened(rooms: readonly Room[], player: Player, now: EpochMs, id: string, chance: number): Room[] {
	const others = without(rooms, player.person, now);
	const taken = new Set(others.map(({ number }) => number));
	let number = LOWEST + Math.floor(chance * (HIGHEST - LOWEST + 1));
	while (taken.has(number)) number = number === HIGHEST ? LOWEST : number + 1;
	return [{ id, number, at: now, people: [{ ...player }] }, ...others].slice(0, ROOMS_MAX);
}

/** The player steps into a room, out of any other; `undefined`: it is full or gone. */
export function entered(rooms: readonly Room[], id: string, player: Player, now: EpochMs): Room[] | undefined {
	const room = rooms.find((one) => one.id === id && isOpen(one, now));
	if (room === undefined) return undefined;
	if (room.people.some(({ person }) => person === player.person)) return [...rooms];
	if (room.people.length >= SEATS_MAX) return undefined;
	const others = without(rooms, player.person, now);
	return others.map((one) => (one.id === id ? { ...one, people: [...one.people, { ...player }] } : one));
}

export const leftRoom = (rooms: readonly Room[], person: PersonId, now: EpochMs): Room[] => without(rooms, person, now);

/** A match began in it. */
export const usedRoom = (rooms: readonly Room[], id: string, now: EpochMs): Room[] =>
	rooms.map((room) => (room.id === id ? { ...room, at: now } : room));

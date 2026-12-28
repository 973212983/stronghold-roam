// The squad's rooms as they are stored (`TheRooms`), the one place that opens, enters and leaves them (`Lobby`), and
// what the squad's page has of them (`SquadRooms`). Who steps in or out in the middle of a match takes along what they
// hold there. Who may do what is asked here; the rules are in `rules/rooms.ts` and `rules/match.ts`.
import {
	arr,
	epochNow,
	type FacetHost,
	forbidden,
	invalid,
	method,
	obj,
	PersonId,
	type PiRoamPrincipal,
	str,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { admitSquad } from "./admit.ts";
import { type Match, Room, type SquadId, SquadKind, SquadRooms } from "./contract.ts";
import { plain, TheMatches } from "./matches.ts";
import { messages } from "./messages.ts";
import { strongholdPlugin } from "./plugin.ts";
import { keepSeat, TheRecords } from "./records.ts";
import { brought, type Player, shownTo, taken } from "./rules/match.ts";
import { entered, leftRoom, opened, roomOf, usedRoom } from "./rules/rooms.ts";
import { Boards } from "./standing.ts";

export const TheRooms = strongholdPlugin.thingValue(SquadKind, "room-list", {
	version: 1,
	schema: arr(Room),
	empty: [],
});

const Who = obj({ person: PersonId, name: str() });
const Entering = obj({ person: PersonId, name: str(), room: str() });

export const Lobby = strongholdPlugin.local("lobby", {
	version: 1,
	params: { squad: str<SquadId>() },
	members: {
		open: method(Who),
		enter: method(Entering),
		leave: method(Who),
		/** A match began in a room: it stays open. */
		used: method(obj({ room: str() })),
	},
});

const plainRooms = (draft: readonly Room[]): Room[] => JSON.parse(JSON.stringify(draft)) as Room[];
const newRoomId = () => uuidv7().replaceAll("-", "").slice(-8);

export function serveLobby(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Lobby, ({ squad }, self) => {
		const rooms = TheRooms.at(self, squad);
		const matches = TheMatches.at(self, squad);
		const boards = self.get(Boards, { squad });
		const records = self.get(TheRecords, {});

		/** Changes the rooms, and brings the player's match along. */
		const change = async (
			player: Player,
			step: (now: readonly Room[]) => Room[] | undefined,
			ctx: Parameters<typeof rooms.update>[1],
		) => {
			const before = roomOf(rooms.value.value, player.person, epochNow());
			let after: Room | undefined;
			await rooms.update((draft) => {
				const next = step(plainRooms(draft));
				if (next === undefined)
					throw invalid("args", "stronghold: no such room, or a full one", {
						message: messages.message("noRoom"),
					});
				after = roomOf(next, player.person, epochNow());
				return next;
			}, ctx);
			if (before?.id === after?.id) return null;
			let shown: Match | undefined;
			let done: { before: readonly Match[]; after: readonly Match[] } = { before: [], after: [] };
			await matches.update((draft) => {
				const now = plain(draft);
				let next = now;
				if (before !== undefined) next = taken(next, player.person, before, epochNow(), uuidv7());
				if (after !== undefined) next = brought(next, player, after, epochNow(), uuidv7());
				shown = shownTo(next, player.person, epochNow(), after);
				done = { before: now, after: next };
				return next;
			}, ctx);
			if (shown !== undefined) await boards.follow({ person: player.person, match: shown.id }, ctx);
			await keepSeat(records, squad, done, player, null, ctx);
			return null;
		};
		return {
			open: (player, ctx) =>
				change(player, (now) => opened(now, player, epochNow(), newRoomId(), Math.random()), ctx),
			enter: ({ room, ...player }, ctx) => change(player, (now) => entered(now, room, player, epochNow()), ctx),
			leave: (player, ctx) => change(player, (now) => leftRoom(now, player.person, epochNow()), ctx),
			used: async ({ room }, ctx) => {
				await rooms.update((draft) => usedRoom(plainRooms(draft), room, epochNow()), ctx);
				return null;
			},
		};
	});
	host.serve(
		SquadRooms,
		({ squad }, principal, { plays }, self) => {
			const rooms = TheRooms.at(self, squad);
			const lobby = self.get(Lobby, { squad });
			const player = (): Player => {
				if (principal.kind !== "person" || !plays) throw forbidden("stronghold: only who plays at the squad");
				return { person: principal.person, name: principal.name };
			};
			return {
				rooms: self.derive([rooms.value], ([now]) => now),
				open: (ctx) => lobby.open(player(), ctx),
				enter: ({ room }, ctx) => lobby.enter({ ...player(), room }, ctx),
				leave: (ctx) => lobby.leave(player(), ctx),
			};
		},
		{ admit: admitSquad },
	);
}

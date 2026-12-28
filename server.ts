// The server's side: the season's files (`keeper.ts`, `files.ts`), the squad's rooms (`lobby.ts`), and its matches, a
// value changed only by the rules (`rules/match.ts`). A page tells what its screen showed; whose seat that is, the server knows by itself.
import {
	allow,
	type Ctx,
	constant,
	defineFacet,
	deny,
	epochNow,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { type Match, SquadKind, StrongholdData } from "./contract.ts";
import { serveDamage } from "./damage.ts";
import { serveDesk } from "./desk.ts";
import { serveFiles } from "./files.ts";
import { StrongholdKeeper, serveKeeper } from "./keeper.ts";
import { serveKeys } from "./keys.ts";
import { Lobby, serveLobby, TheRooms } from "./lobby.ts";
import { plain, TheMatches } from "./matches.ts";
import { messages } from "./messages.ts";
import { serveReader } from "./reader-server.ts";
import { keepSeat, serveRecords, TheRecords } from "./records.ts";
import {
	begun,
	bondSet,
	briefSet,
	handWith,
	lookedAt,
	mayChange,
	type Player,
	seated,
	shownTo,
} from "./rules/match.ts";
import { isOf, roomOf } from "./rules/rooms.ts";
import { serveStanding } from "./standing.ts";

const ADMITTED = constant(allow({}));
const NONE: readonly Match[] = [];
const PEOPLE_ONLY = constant(deny("stronghold: people only"));

function playerOf(ctx: Ctx<PiRoamPrincipal>): Player {
	const principal = ctx.principal;
	if (principal?.kind !== "person") throw forbidden("stronghold: only people play");
	return { person: principal.person, name: principal.name };
}

export default defineFacet((host) => {
	serveKeeper(host);
	serveFiles(host);
	serveKeys(host);
	serveStanding(host);
	serveRecords(host);
	serveDamage(host);
	serveLobby(host);
	serveDesk(host);
	serveReader(host);
	host.serve(
		StrongholdData,
		(_params, _principal, _admitted, self) => {
			const keeper = self.get(StrongholdKeeper, {});
			return {
				status: self.derive([keeper.status], ([now]) => now),
				check: (ctx) => keeper.check(ctx),
			};
		},
		{ admit: (_params, principal) => (principal.kind === "person" ? ADMITTED : PEOPLE_ONLY) },
	);
	thingServer(host, SquadKind, {
		values: [TheMatches, TheRooms],
		deleted: async (thing, ctx) => {
			await (await ctx.get(TheRecords, {})).clear({ squad: thing }, ctx);
		},
		implement: ({ thing, self }) => {
			const matches = TheMatches.at(self, thing);
			const rooms = TheRooms.at(self, thing);
			const lobby = self.get(Lobby, { squad: thing });
			const records = self.get(TheRecords, {});
			const gone = () => invalid("args", "stronghold: no such match", { message: messages.message("noMatch") });
			/** One step on a match the caller plays; one that names another's, or none there is, is refused. */
			const change = async (
				id: string,
				ctx: Ctx<PiRoamPrincipal>,
				step: (now: readonly Match[], id: string, player: Player) => Match[] | undefined,
				/** What a screen shows goes to the match its player is in, though it got another id meanwhile. */
				isScreen = false,
			) => {
				const player = playerOf(ctx);
				const room = roomOf(rooms.value.value, player.person, epochNow());
				let done = { before: NONE, after: NONE };
				await matches.update((draft) => {
					const now = plain(draft);
					const named = now.find((match) => match.id === id && mayChange(match, player.person, room));
					const match = named ?? (isScreen ? shownTo(now, player.person, epochNow(), room) : undefined);
					const next = match && step(now, match.id, player);
					if (next === undefined) throw gone();
					done = { before: now, after: next };
					return next;
				}, ctx);
				await keepSeat(records, thing, done, player, null, ctx);
				return null;
			};
			return {
				matches: () => matches.value,
				begin: async (brief, ctx) => {
					const player = playerOf(ctx);
					const room = roomOf(rooms.value.value, player.person, epochNow());
					let id = "";
					let isNew = false;
					let done = { before: NONE, after: NONE };
					await matches.update((draft) => {
						const now = plain(draft);
						const next = begun(now, player, brief, epochNow(), uuidv7(), room);
						id = next.id;
						isNew = !now.some((match) => match.id === id);
						done = { before: now, after: next.matches };
						return next.matches;
					}, ctx);
					await keepSeat(records, thing, done, player, null, ctx);
					if (room !== undefined && isNew && isOf({ id }, room)) await lobby.used({ room: room.id }, ctx);
					return id;
				},
				setBond: ({ match, bond, off }, ctx) => change(match, ctx, (now, id) => bondSet(now, id, bond, off)),
				setLeader: ({ match, leader }, ctx) => change(match, ctx, (now, id) => briefSet(now, id, { leader })),
				setMode: ({ match, mode }, ctx) => change(match, ctx, (now, id) => briefSet(now, id, { mode })),
				join: ({ match }, ctx) => {
					const room = rooms.value.value.find((one) => isOf({ id: match }, one));
					if (room === undefined) throw gone();
					return lobby.enter({ ...playerOf(ctx), room: room.id }, ctx);
				},
				leave: (_match, ctx) => lobby.leave(playerOf(ctx), ctx),
				hold: ({ match, changes }, ctx) =>
					change(
						match,
						ctx,
						(now, id, player) => seated(now, id, player, epochNow(), (seat) => handWith(seat, changes)),
						true,
					),
				look: ({ match, now: seen }, ctx) =>
					change(
						match,
						ctx,
						(now, id, player) => seated(now, id, player, epochNow(), (seat) => lookedAt(seat, seen)),
						true,
					),
			};
		},
	});
});

// The server's side of the reading page: what each
// player's tab reads and what becomes of it (`SquadReads`), the addresses that lead to the page (`ReaderAddresses`), and
// all of it for the squad's page (`ReaderDesk`).
import {
	arr,
	epochNow,
	type FacetHost,
	forbidden,
	int,
	method,
	nullable,
	obj,
	PersonId,
	type PiRoamPrincipal,
	type Static,
	sleep,
	str,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { MachineForwards } from "@earendil-works/pi-roam/v1/ports";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { ForwardCarriers } from "@earendil-works/pi-roam/v1/server/ports";
import { admitPlayer } from "./admit.ts";
import { GameId, type Match, ReaderDesk, ReadPhase, type SquadId } from "./contract.ts";
import { Readers } from "./keys.ts";
import { Lobby, TheRooms } from "./lobby.ts";
import { plain, TheMatches } from "./matches.ts";
import { strongholdPlugin } from "./plugin.ts";
import { ReaderPort } from "./reader-port.ts";
import { factsOf, keepSeat, kept, TheRecords } from "./records.ts";
import { FRESH, followed, type Memory } from "./rules/follow.ts";
import { type Player, seatOf, shownTo } from "./rules/match.ts";
import { isOf, roomOf } from "./rules/rooms.ts";
import { Boards } from "./standing.ts";
import { Heard, Told } from "./told.ts";

const MINUTE = 60_000;
const RENEW = 10 * MINUTE;
/** A tab that says nothing for so long is gone; the browser may slow a hidden one down to a word a minute. */
const SILENT_FOR = 2 * MINUTE;

const Squad = str<SquadId>();
const Tab = obj({ person: PersonId, phase: nullable(ReadPhase), gift: nullable(arr(GameId)) });
type Tab = Static<typeof Tab>;

export const SquadReads = strongholdPlugin.local("squad-reads", {
	version: 3,
	params: { squad: Squad },
	members: {
		tabs: arr(Tab),
		tell: method(obj({ person: PersonId, name: str(), told: Told }), Heard),
		took: method(obj({ person: PersonId, name: str(), operator: nullable(GameId) })),
	},
});

const Lead = obj({ port: int(), own: nullable(str()), open: nullable(str()) });
const ReaderAddresses = strongholdPlugin.local("reader-addresses", {
	version: 1,
	params: {},
	members: { leads: arr(Lead) },
});

const NO_FORWARDS: MachineForwards = { status: { kind: "none" }, forwards: [] };
/** What one player's tabs told so far. */
interface Telling {
	memory: Memory;
	/** The tab that is heard, and its last word. */
	page: string;
	seq: number;
	phase: ReadPhase | null;
	at: number;
}

export function serveDesk(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(SquadReads, ({ squad }, self) => {
		const matches = TheMatches.at(self, squad);
		const rooms = TheRooms.at(self, squad);
		const lobby = self.get(Lobby, { squad });
		const boards = self.get(Boards, { squad });
		const records = self.get(TheRecords, {});
		const roomFor = (person: PersonId) => roomOf(rooms.value.value, person, epochNow());
		const tabs = self.writable<Tab[]>([]);
		const tellings = new Map<PersonId, Telling>();
		const show = () => {
			const next = [...tellings].flatMap(([person, { phase, memory }]) =>
				phase === null && memory.gift === null
					? []
					: [{ person, phase, gift: memory.gift === null ? null : [...memory.gift] }],
			);
			if (JSON.stringify(next) !== JSON.stringify(tabs.value)) tabs.set(next);
		};
		const tellingOf = (person: PersonId): Telling => {
			let known = tellings.get(person);
			if (known === undefined) {
				known = { memory: FRESH, page: "", seq: -1, phase: null, at: 0 };
				tellings.set(person, known);
			}
			return known;
		};
		const follow = async (
			telling: Telling,
			player: Player,
			word: NonNullable<Told["word"]>,
			ctx: Parameters<typeof matches.update>[1],
		) => {
			if (word.kind === "placed" || word.kind === "battle") {
				const match = shownTo(matches.value.value, player.person, epochNow(), roomFor(player.person));
				if (match === undefined || seatOf(match, player.person) === undefined) return;
				const whose = { squad, ...player, of: factsOf(match) };
				if (word.kind === "battle") return kept(records.battle({ ...whose, battle: word.battle }, ctx));
				await boards.put({ person: player.person, match: match.id, placed: word.placed }, ctx);
				return kept(records.board({ ...whose, placed: word.placed }, ctx));
			}
			let { memory } = telling;
			// A gift that is only offered changes nothing of the matches.
			if (word.kind === "gift") memory = followed([], memory, player, word, epochNow(), "").memory;
			else {
				const room = roomFor(player.person);
				let isNew = false;
				let done: { before: readonly Match[]; after: readonly Match[] } = { before: [], after: [] };
				await matches.update((draft) => {
					const now = plain(draft);
					const next = followed(now, telling.memory, player, word, epochNow(), uuidv7(), room);
					memory = next.memory;
					done = { before: now, after: next.matches };
					const newest = next.matches[0];
					isNew = room !== undefined && newest !== undefined && isOf(newest, room) && newest.id !== now[0]?.id;
					return [...next.matches];
				}, ctx);
				if (isNew) await lobby.used({ room: room!.id }, ctx);
				await keepSeat(records, squad, done, player, word.kind === "took" ? "given" : "bought", ctx);
			}
			telling.memory = memory;
		};
		self.onLive(async (ctx) => {
			for (;;) {
				await sleep(MINUTE / 2, ctx);
				for (const telling of tellings.values())
					if (telling.phase !== null && Date.now() - telling.at > SILENT_FOR) telling.phase = null;
				show();
			}
		});
		return {
			tabs: self.derive([tabs], ([now]) => now),
			tell: async ({ person, name, told }, ctx) => {
				const telling = tellingOf(person);
				// The tab that begins is heard from then on, and so is one that read before this server knew of it.
				if (told.page !== telling.page && (told.begins || (telling.page === "" && told.phase !== null))) {
					telling.page = told.page;
					telling.seq = -1;
				}
				const isHeard = told.page === telling.page;
				if (isHeard) {
					telling.phase = told.phase;
					telling.at = Date.now();
				}
				// What a player took, any of their pages may say; what the screen shows, only the tab that reads.
				if (!isHeard && told.word?.kind === "took") await follow(telling, { person, name }, told.word, ctx);
				if (isHeard && told.seq > telling.seq) {
					telling.seq = told.seq;
					if (told.word !== null) {
						try {
							await follow(telling, { person, name }, told.word, ctx);
						} catch (error) {
							// It is told again, and must not count as heard then.
							telling.seq = told.seq - 1;
							throw error;
						}
					}
				}
				show();
				const room = roomFor(person);
				const match = shownTo(matches.value.value, person, epochNow(), room);
				return {
					person,
					match: match === undefined ? null : plain([match])[0]!,
					room: room === undefined ? null : { number: room.number, people: room.people.length },
					gift: telling.memory.gift === null ? null : [...telling.memory.gift],
					standings: boards.standings.value.filter((one) => one.match === match?.id),
					isTaken: !isHeard && telling.phase !== null,
				};
			},
			took: async ({ person, name, operator }, ctx) => {
				await follow(tellingOf(person), { person, name }, { kind: "took", operator }, ctx);
				show();
				return null;
			},
		};
	});

	host.serve(ReaderAddresses, (_params, self) => {
		const carriers = self.registry(ForwardCarriers);
		const device = self.get(OneThing, { kind: ThisDevice.name });
		const forwards = self.follow(carriers, async (table, observer, ctx) => {
			const carrier = table.get(ThisDevice.name)?.value;
			return carrier === undefined
				? { value: NO_FORWARDS, detach: () => {} }
				: carrier.follow(device.thing.value as Parameters<typeof carrier.follow>[0], observer, ctx);
		});
		self.retryOn(carriers);
		return {
			leads: self.derive([forwards], ([now]) =>
				now.forwards.map(({ port, url, publicUrl }) => ({ port, own: url, open: publicUrl })),
			),
		};
	});

	host.serve(
		ReaderDesk,
		({ squad }, principal, _admitted, self) => {
			if (principal.kind !== "person") throw forbidden("stronghold: only people play");
			const { person, name } = principal;
			const readers = self.get(Readers, {});
			const reads = self.get(SquadReads, { squad });
			const { port } = self.get(ReaderPort, {});
			const { leads } = self.get(ReaderAddresses, {});
			const key = self.writable<string | null>(null);
			self.onLive(async (ctx) => {
				for (;;) {
					key.set(await readers.enter({ squad, person, name }, ctx));
					await sleep(RENEW, ctx);
				}
			});
			// `STRONGHOLD_READ_ADDRESS` names the page's address where something else than a port forward leads to it.
			const given = process.env.STRONGHOLD_READ_ADDRESS ?? null;
			const lead = self.derive([leads, port], ([all, at]) => all.find((one) => one.port === at) ?? null);
			const tab = self.derive([reads.tabs], ([all]) => all.find((one) => one.person === person) ?? null);
			return {
				port: self.derive([port], ([at]) => at),
				own: self.derive([lead], ([one]) => given ?? one?.own ?? null),
				open: self.derive([lead], ([one]) => given ?? one?.open ?? null),
				key: self.derive([key], ([now]) => now),
				phase: self.derive([tab], ([now]) => now?.phase ?? null),
				gift: self.derive([tab], ([now]) => now?.gift ?? null),
				took: ({ operator }, ctx) => reads.took({ person, name, operator }, ctx),
			};
		},
		{ admit: admitPlayer },
	);
}

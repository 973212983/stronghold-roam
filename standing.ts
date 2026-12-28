// The squad's boards just now (`SquadStanding`): kept in memory for as long as somebody looks, one for each player.
import {
	arr,
	type FacetHost,
	forbidden,
	method,
	obj,
	PersonId,
	type PiRoamPrincipal,
	str,
} from "@earendil-works/pi-roam/v1";
import { admitSquad } from "./admit.ts";
import { type SquadId, SquadStanding, Standing } from "./contract.ts";
import { TheMatches } from "./matches.ts";
import { strongholdPlugin } from "./plugin.ts";
import { factsOf, kept, TheRecords } from "./records.ts";
import { seatOf } from "./rules/match.ts";

export const Boards = strongholdPlugin.local("boards", {
	version: 2,
	params: { squad: str<SquadId>() },
	members: {
		standings: arr(Standing),
		put: method(Standing),
		/** The player's match goes on as another one: their board with it. */
		follow: method(obj({ person: PersonId, match: str() })),
	},
});

export function serveStanding(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Boards, (_params, self) => {
		const standings = self.writable<Standing[]>([]);
		return {
			standings: self.derive([standings], ([now]) => now),
			put: async (standing) => {
				standings.set([...standings.value.filter(({ person }) => person !== standing.person), standing]);
				return null;
			},
			follow: async ({ person, match }) => {
				standings.set(standings.value.map((one) => (one.person === person ? { ...one, match } : one)));
				return null;
			},
		};
	});
	host.serve(
		SquadStanding,
		({ squad }, principal, { plays }, self) => {
			const boards = self.get(Boards, { squad });
			const records = self.get(TheRecords, {});
			const matches = TheMatches.at(self, squad);
			return {
				standings: self.derive([boards.standings], ([now]) => now),
				stand: async ({ match, placed }, ctx) => {
					if (principal.kind !== "person" || !plays) throw forbidden("stronghold: only who plays at the squad");
					const { person, name } = principal;
					await boards.put({ person, match, placed }, ctx);
					const own = matches.value.value.find(({ id }) => id === match);
					if (own !== undefined && seatOf(own, person) !== undefined)
						await kept(records.board({ squad, person, name, of: factsOf(own), placed }, ctx));
					return null;
				},
			};
		},
		{ admit: admitSquad },
	);
}

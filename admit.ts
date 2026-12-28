// Who gets what a squad's players share beside its matches: whoever plays there (`admitPlayer`), or whoever sees the
// squad, and whether they play (`admitSquad`); for as long as they do.
import {
	type Admission,
	type AdmitSelf,
	allow,
	deny,
	type JsonValue,
	type PiRoamPrincipal,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, givesTo } from "@earendil-works/pi-roam/v1/server";
import type { SquadId } from "./contract.ts";

interface Place {
	readonly workspace: WorkspaceId;
	readonly squad: SquadId;
}
const ALLOWED = allow({});
type Plays = { readonly plays: boolean };
const PLAYS: Admission<Plays> = allow({ plays: true });
const LOOKS_ON: Admission<Plays> = allow({ plays: false });
const PLAYERS_ONLY: Admission<never> = deny("stronghold: only for who plays at the squad");
const SQUAD_ONLY: Admission<never> = deny("stronghold: only for who sees the squad");

/** What the caller's ticks at the squad admit to; nothing for who isn't a person. */
const byTicks = <Admitted extends JsonValue>(
	{ workspace, squad }: Place,
	principal: PiRoamPrincipal,
	self: AdmitSelf,
	admission: (ticks: readonly string[]) => Admission<Admitted>,
) =>
	self.derive([givesTo(self, workspace, callerOfPrincipal(principal))], ([given]) =>
		admission(principal.kind === "person" && Object.hasOwn(given, squad) ? given[squad]!.ticks : []),
	);

export const admitPlayer = (place: Place, principal: PiRoamPrincipal, self: AdmitSelf) =>
	byTicks(place, principal, self, (ticks) => (ticks.includes("play") ? ALLOWED : PLAYERS_ONLY));

export const admitSquad = (place: Place, principal: PiRoamPrincipal, self: AdmitSelf) =>
	byTicks<Plays>(place, principal, self, (ticks) =>
		ticks.includes("play") ? PLAYS : ticks.includes("read") ? LOOKS_ON : SQUAD_ONLY,
	);

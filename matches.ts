// The squad's matches as they are stored: one value for each squad, changed only by the rules (`rules/match.ts`).
import { type Match, Matches, SquadKind } from "./contract.ts";
import { strongholdPlugin } from "./plugin.ts";

export const TheMatches = strongholdPlugin.thingValue(SquadKind, "matches", {
	version: 1,
	schema: Matches,
	empty: [],
});

/** The stored matches as plain data: the transaction's draft is never kept or mixed into the next value. */
export const plain = (draft: Matches): Match[] => JSON.parse(JSON.stringify(draft)) as Match[];

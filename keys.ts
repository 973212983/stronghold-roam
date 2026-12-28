// The keys of the reading page: each lets its holder tell of one player's screen at one squad, and see what that player
// plays. A key is made for who Pi lets play there, and works for a while after their squad page was last open. What is
// stored is only what tells a key again (its hash), so a page that reads goes on reading while the plugin is updated or
// Pi starts anew; the key itself is known to the page alone.
import { createHash, randomBytes } from "node:crypto";
import {
	arr,
	EpochMs,
	epochNow,
	type FacetHost,
	method,
	nullable,
	obj,
	PersonId,
	type PiRoamPrincipal,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import type { SquadId } from "./contract.ts";
import { strongholdPlugin } from "./plugin.ts";

/** How long a key works after the squad's page was last open: a match takes less than an hour. */
const KEY_FOR = 120 * 60_000;
/** Each start of the server gives a player a new one; the last few stay good for the tabs that have them. */
const KEPT = 6;

const Squad = str<SquadId>();
const Holder = obj({ hash: str(), squad: Squad, person: PersonId, name: str(), until: EpochMs });
export type Holder = Static<typeof Holder>;

const Holders = strongholdPlugin.document("reader-keys", {
	version: 1,
	schema: obj({ holders: arr(Holder) }),
	initial: () => ({ holders: [] }),
});

export const Readers = strongholdPlugin.local("readers", {
	version: 2,
	params: {},
	members: {
		/** Whose key it is. */
		holder: method(str(), nullable(Holder)),
		/** The player's key at the squad; it and those they had before are good for a while from now. */
		enter: method(obj({ squad: Squad, person: PersonId, name: str() }), str()),
	},
});

const hashOf = (key: string) => createHash("sha256").update(key).digest("base64url");

export function serveKeys(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Readers, (_params, self) => {
		const stored = self.document(Holders);
		/** Those made since the server started, to give the same one again. */
		const known = new Map<string, string>();
		return {
			holder: async (key) => {
				const hash = hashOf(key);
				const found = stored.value.holders.find((one) => one.hash === hash && one.until > epochNow());
				return found === undefined ? null : { ...found };
			},
			enter: async ({ squad, person, name }, ctx) => {
				const now = epochNow();
				const whose = `${squad} ${person}`;
				const key = known.get(whose) ?? randomBytes(24).toString("base64url");
				known.set(whose, key);
				const hash = hashOf(key);
				const until = (now + KEY_FOR) as EpochMs;
				await stored.change((draft) => {
					const valid = draft.holders.filter((one) => one.until > now).map((one) => ({ ...one }));
					const isOwn = (one: Holder) => one.squad === squad && one.person === person;
					const own = valid.filter((one) => isOwn(one) && one.hash !== hash).slice(0, KEPT - 1);
					const next = [{ hash, squad, person, name, until }, ...own.map((one) => ({ ...one, until }))];
					draft.holders = [...next, ...valid.filter((one) => !isOwn(one))];
				}, ctx);
				return key;
			},
		};
	});
}

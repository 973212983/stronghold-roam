// The shapes of the game's tables, which players work out anew after every client update and share at
// github.com/MooncellWiki/OpenArknightsFBS: one commit per client version ("Update 2.8.01").
import { parseSchema, type Schema } from "./flat.ts";
import { list, text } from "./json.ts";
import { type Get, json } from "./official.ts";

const REPOSITORY = "MooncellWiki/OpenArknightsFBS";

export type Schemas = (table: string) => Promise<Schema | undefined>;

const parts = (version: string) => version.split(".").map(Number);
/** Whether client `a` is `b` or came after it. */
function atLeast(a: string, b: string): boolean {
	const [left, right] = [parts(a), parts(b)];
	for (let i = 0; i < 3; i++) if (left[i] !== right[i]) return (left[i] ?? 0) > (right[i] ?? 0);
	return true;
}

/** The commit for a client: the newest one for it or, where it brought no change, for a client before it. */
export function commitFor(client: string, commits: readonly { readonly sha: string; readonly message: string }[]) {
	return commits.find(({ message }) => {
		const updated = /^Update (\d+(?:\.\d+)+)/.exec(message)?.[1];
		return updated !== undefined && atLeast(client, updated);
	})?.sha;
}

/** How to read the tables of a client version. */
export async function schemasFor(client: string, get: Get): Promise<Schemas> {
	const answer = json(await get(`https://api.github.com/repos/${REPOSITORY}/commits?per_page=100`));
	const commit = commitFor(
		client,
		list(answer).map((entry) => ({ sha: text(entry, "sha"), message: text(entry, "commit", "message") })),
	);
	if (commit === undefined) throw new Error(`no table shapes known for client ${client}`);
	const known = new Map<string, Promise<Schema | undefined>>();
	return (table) => {
		const asked =
			known.get(table) ??
			get(`https://raw.githubusercontent.com/${REPOSITORY}/${commit}/FBS/${table}.fbs`).then(
				(body) => parseSchema(body.toString("utf8")),
				(error: Error) => {
					if (/answered 404$/.test(error.message)) return undefined;
					throw error;
				},
			);
		known.set(table, asked);
		return asked;
	};
}

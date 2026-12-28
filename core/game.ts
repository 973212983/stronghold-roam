// The game's data tables at one version, as plain values.
import { textAssets } from "./bundle.ts";
import { decode, Mismatch } from "./flat.ts";
import { type Json, list, num, text } from "./json.ts";
import { filesOf, type Get, type Release } from "./official.ts";
import { schemasFor } from "./schemas.ts";

/** A signature stands before each table's data. */
const SIGNATURE = 128;

/** A table by its name, as decoded. */
export type Tables = (name: string) => Json;
/** A level by its id as the tables write it; nothing where it can't be read. */
export type Levels = (id: string) => Json | undefined;
/** A version's tables, and its levels once it is known which are needed. */
export interface Game {
	readonly tables: Tables;
	levels(ids: readonly string[]): Promise<Levels>;
}

/** An asset's path without the mark of its table's shape: `excel/skin_tabled7e521.bytes` is `excel/skin_table.bytes`. */
const plainPath = (path: string) =>
	path.replace(/^dyn\//, "").replace(/(?<=_(?:table|data|const|database|text))[0-9a-f]{6}(?=\.bytes$)/, "");

const PLACES: Readonly<Record<string, string>> = {
	enemy_database: "gamedata/levels/enemydata/enemy_database.bytes",
};
/** What the levels' shape is called where the shapes come from. */
const LEVEL = "prts___levels";
/** `Activities/ACT3AUTOCHESS/level_x_S` is `gamedata/levels/activities/act3autochess/level_x_s.bytes`. */
const levelPath = (id: string) => `gamedata/levels/${id.toLowerCase()}.bytes`;
const pathOf = (table: string) => PLACES[table] ?? `gamedata/excel/${table}.bytes`;

/** The game changed its tables' shape, and nobody worked the new one out yet. */
export class Unreadable extends Error {}

export async function readGame(release: Release, names: readonly string[], get: Get): Promise<Game> {
	const [files, schemas] = await Promise.all([filesOf(release.version, get), schemasFor(release.client, get)]);
	const manifest = await schemas("resource_manifest");
	if (manifest === undefined) throw new Error("no shape known for the game's index");
	const index = decode(manifest, (await files.read(files.index)).subarray(SIGNATURE));
	const bundles = list(index, "bundles").map((bundle) => text(bundle, "name"));
	const holder = new Map(
		list(index, "assetToBundleList").map((asset) => [
			plainPath(text(asset, "path") || text(asset, "assetName")),
			bundles[num(asset, "bundleIndex")] ?? "",
		]),
	);
	const read = async (name: string): Promise<readonly [string, Json]> => {
		const path = pathOf(name);
		const file = holder.get(path);
		if (file === undefined) throw new Unreadable(name);
		const [schema, data] = await Promise.all([schemas(name), files.read(file)]);
		const body = textAssets(data).find((asset) => plainPath(asset.path ?? asset.name) === path)?.data;
		try {
			if (schema === undefined || body === undefined) throw new Mismatch(name);
			return [name, decode(schema, body.subarray(SIGNATURE))];
		} catch (error) {
			throw error instanceof Mismatch ? new Unreadable(name) : error;
		}
	};
	const tables = new Map(await Promise.all(names.map(read)));
	return {
		tables: (name) => tables.get(name) ?? null,
		levels: async (ids) => {
			const found = new Map<string, Json>();
			// Many lie in one bundle: each is fetched once.
			const wanted = Map.groupBy(new Set(ids), (id) => holder.get(levelPath(id)));
			const schema = await schemas(LEVEL);
			if (schema === undefined) return () => undefined;
			for (const [file, all] of wanted) {
				if (file === undefined) continue;
				const assets = new Map(
					textAssets(await files.read(file)).map((asset) => [plainPath(asset.path ?? asset.name), asset.data]),
				);
				for (const id of all) {
					const body = assets.get(levelPath(id));
					try {
						if (body !== undefined) found.set(id, decode(schema, body.subarray(SIGNATURE)));
					} catch (error) {
						if (!(error instanceof Mismatch)) throw error;
					}
				}
			}
			return (id) => found.get(id);
		},
	};
}

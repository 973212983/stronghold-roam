// Makes a season's files, in a process of its own: reading the game's tables and hundreds of pictures takes memory and
// time that go back when this ends. Runs on plain Node, so nothing of Pi's may be imported here.
//
// In the folder it is given: `<key>/season.json` (the season as `../season.ts` has it) and `<key>/looks.json` (what the
// reader compares a screen with), and `art/` with the small pictures the page shows. It tells how far it is, a line of
// JSON at a time. A second run does only what is missing: a picture comes to the mirror some hours after an update.
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { setPriority } from "node:os";
import { join } from "node:path";
import { readGame } from "./core/game.ts";
import { bondLook, faceLook, foeLook, leaderLook } from "./core/looks-of.ts";
import { type Get, getUntil, type Release } from "./core/official.ts";
import { readPng, shrunk, writePng } from "./core/png.ts";
import { type Portrait, portraitsOf } from "./core/portraits.ts";
import { levelsOf, SEASON_TABLES, seasonOf } from "./core/season-of.ts";
import type { SentLooks } from "./read/looks.ts";
import type { Pixels } from "./read/pixels.ts";
import type { Season } from "./season.ts";

export interface Work {
	readonly dir: string;
	readonly key: string;
	readonly release: Release;
	/** Where the game's pictures are, unpacked. */
	readonly mirror: string;
}
export type Told =
	| { readonly step: "season"; readonly name: string }
	| { readonly step: "looks"; readonly done: number; readonly all: number }
	/** `missing`: how many pictures nobody has yet. */
	| { readonly step: "done"; readonly missing: number };

const AT_ONCE = 6;
const ART = "assets/dyn/arts";
const MODE_ART = "assets/dyn/ui/autochess/[uc]autochesscommon/arts";
const OUTER_ART = "assets/dyn/ui/autochess/[uc]autochessouter/arts";

type Tell = (told: Told) => void;

/** Written whole or not at all: another process may be reading. */
async function keep(path: string, body: string | Buffer): Promise<void> {
	await writeFile(`${path}.new`, body);
	await rename(`${path}.new`, path);
}

const readJson = async <T>(path: string): Promise<T | undefined> =>
	existsSync(path) ? (JSON.parse(await readFile(path, "utf8")) as T) : undefined;

/** A picture of the game: what is made of it. */
interface Picture {
	readonly path: string;
	/** Its small copy for the page, and how large that is. */
	readonly copy?: { readonly name: string; readonly side: number };
	readonly look?: { readonly id: string; of(picture: Pixels): string };
}

const picturesOf = (season: Season, portraits: readonly Portrait[]): Picture[] => [
	...season.bonds.map(
		({ id }): Picture => ({
			path: `${MODE_ART}/bondicon/icon_${id.toLowerCase()}.png`,
			copy: { name: `bond-${id}`, side: 64 },
			look: { id: `bond ${id}`, of: bondLook },
		}),
	),
	...season.leaders.map(
		({ enemy }): Picture => ({
			path: `${ART}/enemies/${enemy}.png`,
			copy: { name: `leader-${enemy}`, side: 128 },
			look: { id: `leader ${enemy}`, of: leaderLook },
		}),
	),
	...season.foes.map(
		({ id, picture }): Picture => ({
			path: `${OUTER_ART}/enemytypeicon/${picture}.png`,
			copy: { name: `foe-${id}`, side: 64 },
			look: { id: `foe ${id}`, of: foeLook },
		}),
	),
	...season.operators.map(
		({ id }): Picture => ({
			path: `${ART}/charavatars/${id}.png`,
			copy: { name: `operator-${id}`, side: 96 },
		}),
	),
	// The mirror writes every name in lower case; the table doesn't.
	...portraits.map(
		({ picture }): Picture => ({
			path: `${ART}/charportraits/${picture.includes("#") ? "skins/" : ""}${picture.toLowerCase()}.png`,
			look: { id: `face ${picture}`, of: faceLook },
		}),
	),
];

async function makeSeason({ dir, key, release }: Work, get: Get) {
	const at = (name: string) => join(dir, key, name);
	const known = {
		season: await readJson<Season>(at("season.json")),
		portraits: await readJson<Portrait[]>(at("portraits.json")),
	};
	if (known.season !== undefined && known.portraits !== undefined)
		return { season: known.season, portraits: known.portraits };
	const { tables, levels } = await readGame(release, SEASON_TABLES, get);
	const season = seasonOf(tables, release.version, await levels(levelsOf(tables)));
	const portraits = portraitsOf(tables, season);
	await mkdir(join(dir, key), { recursive: true });
	await keep(at("portraits.json"), JSON.stringify(portraits));
	await keep(at("season.json"), JSON.stringify(season));
	return { season, portraits };
}

/** Fetches what isn't there yet; answers the looks by id, and how many pictures nobody has. */
async function makePictures({ dir, mirror }: Work, pictures: readonly Picture[], get: Get, tell: Tell) {
	const looksFile = join(dir, "looks-known.json");
	const art = join(dir, "art");
	await mkdir(art, { recursive: true });
	const looks = new Map(Object.entries((await readJson<Record<string, string>>(looksFile)) ?? {}));
	const copyOf = ({ copy }: Picture) => (copy === undefined ? undefined : join(art, `${copy.name}.png`));
	const open = pictures.filter((picture) => {
		const copy = copyOf(picture);
		return (copy !== undefined && !existsSync(copy)) || (picture.look !== undefined && !looks.has(picture.look.id));
	});
	let done = pictures.length - open.length;
	let missing = 0;
	const next = open.values();
	tell({ step: "looks", done, all: pictures.length });
	const worker = async () => {
		for (const picture of next) {
			try {
				const url = `${mirror}/${picture.path.split("/").map(encodeURIComponent).join("/")}`;
				const pixels = readPng(await get(url));
				if (picture.look !== undefined) looks.set(picture.look.id, picture.look.of(pixels));
				const copy = copyOf(picture);
				if (copy !== undefined) await keep(copy, writePng(shrunk(pixels, picture.copy!.side)));
			} catch {
				// Not there yet, or of a kind nobody can read: the page shows a name instead, and the reader does without.
				missing++;
			}
			done++;
			if (done % 25 === 0) {
				tell({ step: "looks", done, all: pictures.length });
				await keep(looksFile, JSON.stringify(Object.fromEntries(looks)));
			}
		}
	};
	await Promise.all(Array.from({ length: AT_ONCE }, worker));
	await keep(looksFile, JSON.stringify(Object.fromEntries(looks)));
	return { looks, missing };
}

function looksFor(season: Season, portraits: readonly Portrait[], looks: ReadonlyMap<string, string>): SentLooks {
	const named = (kind: string, ids: readonly string[]) =>
		Object.fromEntries(
			ids.flatMap((id) => {
				const look = looks.get(`${kind} ${id}`);
				return look === undefined ? [] : [[id, look]];
			}),
		);
	const faces = Object.fromEntries(
		[...Map.groupBy(portraits, ({ operator }) => operator)].flatMap(([operator, pictures]) => {
			const found = pictures.map(({ picture }) => looks.get(`face ${picture}`)).filter((look) => look !== undefined);
			return found.length === 0 ? [] : [[operator, found]];
		}),
	);
	return {
		bonds: named(
			"bond",
			season.bonds.map(({ id }) => id),
		),
		// A hidden leader is never on a briefing, and looks like the one before.
		leaders: named(
			"leader",
			season.leaders.filter(({ hidden }) => !hidden).map(({ enemy }) => enemy),
		),
		foes: named(
			"foe",
			season.foes.map(({ id }) => id),
		),
		faces,
	};
}

export async function make(work: Work, get: Get, tell: Tell): Promise<void> {
	const { dir, key } = work;
	const { season, portraits } = await makeSeason(work, get);
	tell({ step: "season", name: season.name });
	const { looks, missing } = await makePictures(work, picturesOf(season, portraits), get, tell);
	await keep(join(dir, key, "looks.json"), JSON.stringify(looksFor(season, portraits, looks)));
	// The seasons before are only in the way now.
	for (const entry of await readdir(dir, { withFileTypes: true }))
		if (entry.isDirectory() && entry.name !== key && entry.name !== "art")
			await rm(join(dir, entry.name), { recursive: true, force: true });
	tell({ step: "done", missing });
}

if (import.meta.main) {
	// The Pi and everything else on this machine come first.
	setPriority(15);
	try {
		await make(JSON.parse(process.argv[2]!) as Work, getUntil(), (told) => {
			process.stdout.write(`${JSON.stringify(told)}\n`);
		});
	} catch (error) {
		// The pages show this line.
		process.stderr.write(error instanceof Error ? error.message : String(error));
		process.exitCode = 1;
	}
}

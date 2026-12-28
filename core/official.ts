// The game's own servers: which version is out, and that version's files. Old versions stay there for a year and more,
// so any two can be compared without keeping a copy.
import { setTimeout as wait } from "node:timers/promises";
import { unzipOne } from "./bundle.ts";
import { type Json, list, num, text } from "./json.ts";

const CONFIG = "https://ak-conf.hypergryph.com/config/prod/official/network_config";

export type Get = (url: string) => Promise<Buffer>;

/** Reads public addresses until `ends`; tries again when a server or the way there fails for a moment. */
export const getUntil =
	(ends?: AbortSignal): Get =>
	async (url) => {
		for (let left = 3; ; left--) {
			try {
				const answer = await fetch(url, {
					signal: AbortSignal.any([AbortSignal.timeout(90_000), ...(ends ? [ends] : [])]),
				});
				if (answer.ok) return Buffer.from(await answer.arrayBuffer());
				const lasting = answer.status < 500 && answer.status !== 429;
				if (lasting || left === 0) throw new Refused(`${new URL(url).host} answered ${answer.status}`);
			} catch (error) {
				if (error instanceof Refused || left === 0 || ends?.aborted) throw error;
			}
			await wait((4 - left) * 2_000, undefined, ends ? { signal: ends } : {});
		}
	};

/** The server answered and said no: asking again won't help. */
class Refused extends Error {}

export const json = (body: Buffer): Json => JSON.parse(body.toString("utf8")) as Json;

/** A version of the game's resources, and the client it is for. */
export interface Release {
	readonly version: string;
	readonly client: string;
}

/** Where the game says its files and its version are. */
async function addresses(get: Get) {
	const content = json(Buffer.from(text(json(await get(CONFIG)), "content")));
	const network = ["configs", text(content, "funcVer"), "network"];
	return {
		files: text(content, ...network, "hu"),
		version: text(content, ...network, "hv").replace("{0}", "Android"),
	};
}

export async function currentRelease(get: Get): Promise<Release> {
	const answer = json(await get((await addresses(get)).version));
	const release = { version: text(answer, "resVersion"), client: text(answer, "clientVersion") };
	if (release.version === "" || release.client === "") throw new Error("the game's version answer changed its shape");
	return release;
}

/** A file of a version: its name, and a mark that changes with its content. */
export interface GameFile {
	readonly name: string;
	readonly mark: string;
	readonly size: number;
}

export interface Files {
	readonly index: string;
	readonly all: readonly GameFile[];
	read(name: string): Promise<Buffer>;
}

export async function filesOf(version: string, get: Get): Promise<Files> {
	const root = `${(await addresses(get)).files}/Android/assets/${version}`;
	const listed = json(await get(`${root}/hot_update_list.json`));
	return {
		index: text(listed, "manifestName"),
		all: list(listed, "abInfos").map((file) => ({
			name: text(file, "name"),
			mark: `${text(file, "name")} ${text(file, "md5")}`,
			size: num(file, "totalSize"),
		})),
		read: async (name) => unzipOne(await get(`${root}/${servedName(name)}`)),
	};
}

/** A file's name on the server: `anon/1f.bin` is `anon_1f.dat`. */
export const servedName = (name: string) =>
	`${name
		.replace(/\.[^./]*$/, "")
		.replaceAll("/", "_")
		.replaceAll("#", "__")}.dat`;

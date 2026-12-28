// Serves the season's files to the page, below the plugin's own address: `/x/local.stronghold/<key>/season.json`,
// `/x/local.stronghold/art/bond-yanShip.png`. They are the game's, the same for everyone, and say nothing of this Pi or
// its people.
import { open } from "node:fs/promises";
import { join } from "node:path";
import { contribute, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Http, type HttpResponse, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { filesIn, StrongholdKeeper } from "./keeper.ts";
import { strongholdPlugin } from "./plugin.ts";

const KINDS = [
	// A season's address changes with it.
	{
		is: /^[\w-]{1,120}\/(?:season|looks)\.json$/,
		mime: "application/json; charset=utf-8",
		cache: "public, max-age=31536000, immutable",
	},
	{ is: /^art\/[a-z]{1,12}-\w{1,60}\.png$/, mime: "image/png", cache: "public, max-age=604800" },
] as const;

/** One of the season's files with how it is served; nothing for any other path. */
export async function seasonFile(dir: string, path: string) {
	const kind = KINDS.find(({ is }) => is.test(path));
	if (kind === undefined) return undefined;
	try {
		await using file = await open(join(dir, path));
		return { ...kind, body: await file.readFile() };
	} catch {
		return undefined;
	}
}

async function fileAt(dir: string, path: string): Promise<HttpResponse> {
	const file = await seasonFile(dir, path);
	if (file === undefined) return { kind: "error", status: 404 };
	const { body } = file;
	return {
		kind: "bytes",
		mime: file.mime,
		size: body.length,
		read: async (offset, length) => body.subarray(offset, offset + length),
		inline: true,
		headers: { "Cache-Control": file.cache },
	};
}

export function serveFiles(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, strongholdPlugin.id("files"), (self) => {
		const runtime = self.registry(ServerRuntime);
		// Nobody has to have the page open: the season is there when a match begins.
		self.get(StrongholdKeeper, {});
		self.contribute(Http, {
			routes: {
				[`GET ${strongholdPlugin.route("*")}`]: {
					// The game's own files: whoever reaches this Pi may have them, signed in or not.
					public: true,
					handler: (request) => fileAt(filesIn(runtime.value.cacheDir), request.params["*"] ?? ""),
				},
			},
		});
	});
}

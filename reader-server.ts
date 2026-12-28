// Serves the reading page (`reader/page.ts`), alone on a port of this machine and for loopback only: Pi's own port is
// never forwarded, and in the frame Radius shows Pi in, no page may share a window. An owner gives the port an address
// with a port forward (the squad page's button).
//
// Anybody may have the page: its code and the season's files are the same for everyone. Telling anything, and seeing a
// match, takes a player's key (`desk.ts`), which the squad's page puts behind the address's `#`: no server on the way
// sees it. The page's code is the plugin's own TypeScript with its types taken out, file by file, so nothing is built.

import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { readdir, readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import type { AddressInfo } from "node:net";
import { setTimeout as wait } from "node:timers/promises";
import { pluginFile } from "@earendil-works/chord/plugins";
import {
	type Context,
	checkValue,
	contribute,
	type FacetHost,
	type PiRoamPrincipal,
	sleep,
	untilAborted,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import type { SquadId } from "./contract.ts";
import { SquadReads } from "./desk.ts";
import { seasonFile } from "./files.ts";
import { filesIn, StrongholdKeeper } from "./keeper.ts";
import { Readers } from "./keys.ts";
import { strongholdPlugin } from "./plugin.ts";
import { ReaderPort } from "./reader-port.ts";
import { type Answer, Said } from "./told.ts";

/** `STRONGHOLD_READ_PORT` names another one where this is taken. */
const PORT = Number(process.env.STRONGHOLD_READ_PORT ?? 8797);
const MINUTE = 60_000;
/** How long an answer under way may take once the port closes. */
const LAST_WORDS = 2_000;
/** Says that it is this page that doesn't know the key, and not something on the way to it. */
const EXPIRED = "X-Stronghold-Expired";
/** The longest word: a shop with every bond is a few thousand letters. */
const LONGEST = 64 * 1024;

/** What the page runs: nothing else of the plugin is handed out. */
const CODE = /^(?:(?:reader|read|rules)\/[a-z-]+|words)\.ts$/;
const HTML = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>卫戍协议</title>
<link rel="stylesheet" href="/reader/page.css">
<script type="module" src="/reader/page.ts"></script>
</head>
<body></body>
</html>
`;
const HEADERS = {
	"Content-Security-Policy":
		"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
	"Cross-Origin-Opener-Policy": "same-origin",
	"Referrer-Policy": "no-referrer",
	"X-Content-Type-Options": "nosniff",
};

interface File {
	readonly mime: string;
	readonly cache: string;
	readonly body: string | Buffer;
}
const fresh = (mime: string, body: string): File => ({ mime: `${mime}; charset=utf-8`, cache: "no-cache", body });

/** The page's file at `path`; `dir`: where the season's are. */
async function fileAt(path: string, dir: string): Promise<File | undefined> {
	if (path === "") return fresh("text/html", HTML);
	if (path === "reader/page.css") return fresh("text/css", await readFile(pluginFile("reader/page.css"), "utf8"));
	if (path.startsWith("season/")) return seasonFile(dir, path.slice("season/".length));
	if (!CODE.test(path)) return undefined;
	try {
		return fresh("text/javascript", stripTypeScriptTypes(await readFile(pluginFile(path), "utf8")));
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
		throw error;
	}
}

/** A mark of the page's code, another one for each version of it. */
async function buildOf(): Promise<string> {
	const hash = createHash("sha256");
	for (const folder of ["reader", "read", "rules"])
		for (const name of (await readdir(pluginFile(folder))).toSorted())
			hash.update(name).update(await readFile(pluginFile(`${folder}/${name}`)));
	hash.update(await readFile(pluginFile("words.ts")));
	return hash.digest("base64url").slice(0, 12);
}

async function bodyOf(request: IncomingMessage): Promise<unknown> {
	const parts: Buffer[] = [];
	let size = 0;
	for await (const part of request as AsyncIterable<Buffer>) {
		size += part.length;
		if (size > LONGEST) return undefined;
		parts.push(part);
	}
	try {
		return JSON.parse(Buffer.concat(parts).toString("utf8"));
	} catch {
		return undefined;
	}
}

export function serveReader(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ReaderPort, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		const { status } = self.get(StrongholdKeeper, {});
		const readers = self.get(Readers, {});
		const port = self.writable<number | null>(null);

		self.onLive(async (ctx) => {
			/** Each squad's reads, held once for as long as the page is served. */
			const squads = new Map<SquadId, ReturnType<typeof readsOf>>();
			const readsOf = (squad: SquadId) => ctx.get(SquadReads, { squad });
			const start = randomUUID();
			const build = await buildOf();
			/** What is being answered just now. */
			const answering = new Set<Promise<unknown>>();

			const tell = async (request: IncomingMessage, response: ServerResponse, context: Context) => {
				const said = await bodyOf(request);
				if (said === undefined || checkValue(Said, said) !== undefined)
					return response.writeHead(400, HEADERS).end();
				const { key, told } = said as Said;
				const holder = await readers.holder(key, context);
				if (holder === null) return response.writeHead(401, { ...HEADERS, [EXPIRED]: "1" }).end();
				const { squad, person, name } = holder;
				let reads = squads.get(squad);
				if (reads === undefined) {
					reads = readsOf(squad);
					squads.set(squad, reads);
					reads.catch(() => squads.delete(squad));
				}
				const heard = await (await reads).tell({ person, name, told }, context);
				const { key: files, looks, progress } = status.value;
				const answer: Answer = { ...heard, files, hasLooks: looks, progress, start, build };
				return response
					.writeHead(200, { ...HEADERS, "Cache-Control": "no-store", "Content-Type": "application/json" })
					.end(JSON.stringify(answer));
			};
			const answer = async (request: IncomingMessage, response: ServerResponse) => {
				const path = (request.url ?? "/").split("?")[0]!.slice(1);
				if (path === "told" && request.method === "POST") return tell(request, response, ctx);
				if (request.method !== "GET" && request.method !== "HEAD") return response.writeHead(405, HEADERS).end();
				const file = await fileAt(path, filesIn(runtime.value.cacheDir));
				if (file === undefined) return response.writeHead(404, HEADERS).end();
				return response
					.writeHead(200, { ...HEADERS, "Cache-Control": file.cache, "Content-Type": file.mime })
					.end(file.body);
			};
			const server = createServer((request, response) => {
				const done = answer(request, response)
					.catch(() => {
						if (response.headersSent) response.destroy();
						else response.writeHead(503, HEADERS).end();
					})
					.finally(() => answering.delete(done));
				answering.add(done);
			});
			try {
				while (port.value === null) {
					server.listen(PORT, "127.0.0.1");
					// Another program may have the port: it is asked for again until that one lets go.
					await once(server, "listening").then(
						() => port.set((server.address() as AddressInfo).port),
						() => sleep(MINUTE / 4, ctx),
					);
				}
				await untilAborted(ctx);
			} finally {
				// An update of the plugin ends this: a word that was heard gets its answer, or it would be told again.
				server.close();
				await Promise.race([Promise.allSettled([...answering]), wait(LAST_WORDS)]);
				server.closeAllConnections();
			}
		});
		return { port: self.derive([port], ([now]) => now) };
	});
	// Nobody has to have the squad's page open for the reading page to answer.
	contribute(host, strongholdPlugin.id("reader-run"), (self) => {
		self.get(ReaderPort, {});
	});
}

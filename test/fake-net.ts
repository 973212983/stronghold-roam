// Answers the plugin's downloads: the game's version, and its pictures as the made-up season has them. In the test's own
// process and, through NODE_OPTIONS, in the one that makes the files. Any other request goes its way.
import { writePng } from "../core/png.ts";
import { pictureAt } from "./game.ts";
import { SEASON } from "./world.ts";

const MIRROR = /^https:\/\/raw\.githubusercontent\.com\/ArknightsAssets\/ArknightsAssets2\/cn\//;
const config = {
	content: JSON.stringify({
		funcVer: "V1",
		configs: { V1: { network: { hu: "https://hu.hypergryph.com", hv: "https://hv.hypergryph.com/{0}/version" } } },
	}),
};
const version = { resVersion: SEASON.version, clientVersion: "1.0.0" };

const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
	const url = String(input);
	if (url.startsWith("https://ak-conf.hypergryph.com/")) return Response.json(config);
	if (url.startsWith("https://hv.hypergryph.com/")) return Response.json(version);
	if (!MIRROR.test(url)) return real(input, init);
	const picture = pictureAt(url.replace(MIRROR, ""));
	return picture === undefined ? new Response("", { status: 404 }) : new Response(new Uint8Array(writePng(picture)));
};

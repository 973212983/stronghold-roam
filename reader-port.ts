// The port of this machine the reading page is on; `null` while another program has it.
import { int, nullable } from "@earendil-works/pi-roam/v1";
import { strongholdPlugin } from "./plugin.ts";

export const ReaderPort = strongholdPlugin.local("reader-port", {
	version: 1,
	params: {},
	members: { port: nullable(int()) },
});

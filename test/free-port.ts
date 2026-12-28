// A port of this machine nobody listens on.
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export const freePort = async () => {
	const server = createServer().listen(0, "127.0.0.1");
	await once(server, "listening");
	const { port } = server.address() as AddressInfo;
	await new Promise((closed) => server.close(closed));
	return port;
};

// The reading page's port, on a real server: who may tell, what is told once, and what anybody gets to see.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	PI_WORKSPACE,
	ThingsList,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { owner, person, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { type Battle, type Brief, type Now, ReaderDesk, SquadKind, SquadRecords, SquadRooms } from "../contract.ts";
import { keyOf } from "../keeper.ts";
import type { Answer, Told } from "../told.ts";
import "./fake-net.ts";
import { freePort } from "./free-port.ts";
import { pluginCopy, updated } from "./plugin-copy.ts";
import { OPERATORS, SEASON } from "./world.ts";

const BRIEF: Brief = { off: ["core1"], mode: "mode_hard", alone: false, leader: "boss_1", foes: [] };
const card = OPERATORS[0]!.id;
const now = (funds: number): Now => ({
	round: 3,
	life: 20,
	funds,
	level: 2,
	upgrade: 5,
	cards: [card, null],
	bonds: [{ bond: "core0", active: true, count: 12 }],
});

describe("the reading page's port", () => {
	let server: Awaited<ReturnType<typeof testServer>>;
	let base = "";
	let files = "";
	let copy: Awaited<ReturnType<typeof pluginCopy>>;
	const options = process.env.NODE_OPTIONS;
	before(async () => {
		files = await mkdtemp(join(tmpdir(), "stronghold-reader-"));
		const key = keyOf(SEASON.version);
		await mkdir(join(files, key));
		await writeFile(join(files, key, "season.json"), JSON.stringify(SEASON));
		await writeFile(join(files, key, "portraits.json"), "[]");
		const port = await freePort();
		base = `http://127.0.0.1:${port}`;
		Object.assign(process.env, {
			STRONGHOLD_FILES: files,
			STRONGHOLD_READ_PORT: String(port),
			STRONGHOLD_READ_ADDRESS: "https://read.example",
			NODE_OPTIONS: `--import=${new URL("./fake-net.ts", import.meta.url)}`,
		});
		copy = await pluginCopy();
		server = await testServer({ plugins: [copy.root] }, context);
	});
	after(async () => {
		await server.close(context);
		for (const name of ["FILES", "READ_PORT", "READ_ADDRESS"]) delete process.env[`STRONGHOLD_${name}`];
		if (options === undefined) delete process.env.NODE_OPTIONS;
		else process.env.NODE_OPTIONS = options;
		await copy.remove();
		await rm(files, { recursive: true, force: true });
	});

	const get = (path: string) => fetch(`${base}/${path}`);
	const post = (body: unknown) => fetch(`${base}/told`, { method: "POST", body: JSON.stringify(body) });
	const told = (part: Partial<Told>): Told => ({
		page: "page-one",
		seq: 0,
		phase: "watching",
		begins: false,
		word: null,
		...part,
	});
	/** What the owner's page has of the squad: its key first of all. */
	const desk = async <T>(use: (held: { key: string; own: string | null; gift: unknown }) => T | Promise<T>) => {
		const mine = await server.client(await owner(server, context), context);
		return mine.root(async (ctx) => {
			const list = await ctx.get(ThingsList, { workspace: PI_WORKSPACE, kind: SquadKind.name, from: "" });
			const { rows } = await until(list.list, (all) => all.rows.length === 1, within("the squad", ctx));
			const squad = idOf(SquadKind, rows[0]!)!;
			const held = await ctx.get(ReaderDesk, { workspace: PI_WORKSPACE, squad });
			const key = await until(held.key, (one) => one !== null, within("the key", ctx));
			return use({ key: key!, own: held.own.value, gift: held.gift.value });
		}, context);
	};

	it("hands out its page and the season to anybody, and nothing else", async () => {
		for (let i = 0; (await get("").catch(() => undefined))?.status !== 200; i++) {
			assert.ok(i < 100, "the port answers");
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		const page = await get("");
		assert.match(page.headers.get("content-security-policy")!, /default-src 'none'.*frame-ancestors 'none'/);
		// Every file the page's code asks for is there, as plain JavaScript.
		const seen = new Set<string>();
		const follow = async (path: string): Promise<void> => {
			if (seen.has(path)) return;
			seen.add(path);
			const answer = await get(path);
			assert.equal(answer.status, 200, path);
			assert.match(answer.headers.get("content-type")!, /^text\/javascript/);
			const text = await answer.text();
			const next = [...text.matchAll(/(?:from|import)\s*"([^"]+)"/g)].map(([, to]) => to!);
			for (const to of next) {
				assert.match(to, /^\.\.?\//, `${path} asks for ${to}`);
				await follow(new URL(to, `${base}/${path}`).pathname.slice(1));
			}
		};
		await follow("reader/page.ts");
		assert.ok(seen.has("read/reader.ts") && seen.has("rules/board.ts"));
		assert.equal((await get("reader/page.css")).status, 200);
		assert.equal((await get(`season/${keyOf(SEASON.version)}/season.json`)).status, 200);
		for (const path of [
			"desk.ts",
			"plugin.json",
			"test/world.ts",
			"read/../desk.ts",
			"read/%2e%2e/desk.ts",
			"season/ready.json",
			"told",
		])
			assert.equal((await get(path)).status, 404, path);
	});

	it("takes words only with a player's key", async () => {
		assert.equal((await post({ key: "x".repeat(32), told: told({}) })).status, 401);
		assert.equal((await post({ told: told({}) })).status, 400);
		await desk(async ({ key, own }) => {
			assert.equal(own, "https://read.example");
			const bad = { ...told({}), word: { kind: "shop", now: { cards: "all" }, bought: [] } };
			assert.equal((await post({ key, told: bad })).status, 400);
			assert.equal((await post({ key, told: { ...told({}), page: "x".repeat(70_000) } })).status, 400);
		});
	});

	it("does what one tab tells once, and leaves another tab alone", async () => {
		await desk(async ({ key }) => {
			const say = async (part: Partial<Told>) => {
				const answer = await post({ key, told: told(part) });
				assert.equal(answer.status, 200);
				return (await answer.json()) as Answer;
			};
			await say({ seq: 0, begins: true, word: { kind: "briefing", brief: BRIEF } });
			await say({ seq: 1, word: { kind: "shop", now: now(8), bought: [] } });
			const bought = { seq: 2, word: { kind: "shop" as const, now: now(6), bought: [card] } };
			await say(bought);
			// Its answer got lost, so it is sent again.
			const again = await say(bought);
			assert.deepEqual(again.match!.brief, BRIEF);
			assert.deepEqual(again.match!.seats[0]!.hand, [{ operator: card, count: 1 }]);
			assert.equal(again.match!.seats[0]!.now!.funds, 6);

			// Who stands where is told on as it is, and stays with its match.
			const placed = { field: [{ operator: card, col: 1, row: 0, faces: "right" as const }], bench: [null] };
			const stands = await say({ seq: 3, word: { kind: "placed", placed } });
			assert.deepEqual(stands.standings, [{ person: stands.person, match: stands.match!.id, placed }]);

			// A second tab that only looks on takes nothing over; one that begins to read does.
			const looks = await say({ page: "page-two", phase: null });
			assert.deepEqual([looks.isTaken, looks.match!.id], [true, again.match!.id]);
			assert.equal((await say({ seq: 4 })).isTaken, false);
			assert.equal((await say({ page: "page-two", begins: true })).isTaken, false);
			const late = await say({ seq: 5, word: { kind: "shop", now: now(1), bought: [card] } });
			assert.equal(late.isTaken, true);
			assert.deepEqual(late.match!.seats[0]!.hand, [{ operator: card, count: 1 }]);
		});
	});

	it("gives a key to who plays at the squad, for themselves alone", async () => {
		const bo = await person(server, { name: "Bo" }, context);
		const cy = await person(server, { name: "Cy" }, context);
		const mine = await server.client(await owner(server, context), context);
		const squad = await mine.root(async (ctx) => {
			const list = await ctx.get(ThingsList, { workspace: PI_WORKSPACE, kind: SquadKind.name, from: "" });
			const { rows } = await until(list.list, (all) => all.rows.length === 1, within("the squad", ctx));
			const thing = idOf(SquadKind, rows[0]!)!;
			const share = withTicks(await ctx.get(Workspace, { workspace: PI_WORKSPACE }), "share")!;
			for (const [one, role] of [
				[bo, "participant"],
				[cy, "viewer"],
			] as const)
				await share.setRole({ party: { kind: "person", person: one.person }, role, thing }, ctx);
			return thing;
		}, context);
		const keyFor = async (who: typeof bo) => {
			const client = await server.client(who, context);
			return client.root(async (ctx) => {
				const held = await ctx.get(ReaderDesk, { workspace: PI_WORKSPACE, squad });
				return until(held.key, (one) => one !== null, within("the key", ctx));
			}, context);
		};
		const his = (await keyFor(bo))!;
		await desk(({ key }) => assert.notEqual(his, key));
		const heard = (await (await post({ key: his, told: told({}) })).json()) as Answer;
		// The owner's match isn't his to see here: he sits in none.
		assert.deepEqual([heard.person, heard.match], [bo.person, null]);
		await assert.rejects(keyFor(cy));
	});

	it("puts each round on record, takes it along into a room, and keeps it through an update", async () => {
		const mine = await server.client(await owner(server, context), context);
		const squadOf = async (ctx: Parameters<Parameters<typeof mine.root>[0]>[0]) => {
			const list = await ctx.get(ThingsList, { workspace: PI_WORKSPACE, kind: SquadKind.name, from: "" });
			const { rows } = await until(list.list, (all) => all.rows.length === 1, within("the squad", ctx));
			return idOf(SquadKind, rows[0]!)!;
		};
		/** The owner's rounds of the newest match on record. */
		const onRecord = () =>
			mine.root(async (ctx) => {
				const squad = await squadOf(ctx);
				const held = await ctx.get(SquadRecords, { workspace: PI_WORKSPACE, squad });
				const [game] = await until(held.games, (all) => all.length > 0, within("a record", ctx));
				const kept = await held.rounds({ match: game!.match }, ctx);
				return { game: game!, games: held.games.value.length, rounds: kept.players[0]!.rounds };
			}, context);
		const room = (use: "open" | "leave") =>
			mine.root(async (ctx) => {
				const held = await ctx.get(SquadRooms, { workspace: PI_WORKSPACE, squad: await squadOf(ctx) });
				await held[use](ctx);
			}, context);
		await desk(async ({ key }) => {
			let seq = 0;
			const say = async (word: Told["word"]) => {
				for (let i = 0; ; i++) {
					const body = { key, told: told({ page: "page-record", seq, begins: seq === 0, word }) };
					const answer = await post(body).catch(() => undefined);
					if (answer?.status === 200) break;
					assert.ok(i < 100, `it answers, not ${answer?.status}`);
					await new Promise((resolve) => setTimeout(resolve, 100));
				}
				seq++;
			};
			const battle = (part: Partial<Battle>): Told["word"] => ({
				kind: "battle",
				battle: { since: 0, round: 3, life: 20, down: 0, of: 12, leader: null, bonds: [], ...part },
			});
			await say({ kind: "briefing", brief: { ...BRIEF, off: ["core2", "core3"], leader: "boss_0" } });
			await say({ kind: "shop", now: now(8), bought: [] });
			await say({ kind: "shop", now: { ...now(6), cards: [null, null] }, bought: [card] });
			await say({
				kind: "placed",
				placed: { field: [{ operator: card, col: 1, row: 0, faces: "right" }], bench: [] },
			});
			await say(battle({}));
			await say(battle({ since: 9, down: 5, life: 18, bonds: [{ bond: "core0", active: true, count: 17 }] }));
			const first = await onRecord();
			assert.deepEqual(first.game.people.length, 1);
			assert.deepEqual(
				[first.game.mode, first.game.leader, first.game.rounds],
				[{ id: "mode_hard", name: "绝境模拟" }, { id: "boss_0", name: "雪怪" }, 3],
			);
			assert.deepEqual(first.game.off, ["core2", "core3"]);
			assert.deepEqual([first.game.people[0]!.round, first.game.people[0]!.life], [3, 18]);
			assert.deepEqual(first.rounds[0]!.hand, [{ operator: card, count: 1 }]);

			// The room's match has another id: the rounds go along, and out of it again.
			await room("open");
			const inside = await onRecord();
			assert.ok(inside.game.match.includes(".") && inside.game.match !== first.game.match);
			assert.deepEqual([inside.games, inside.rounds], [first.games, first.rounds]);
			await room("leave");

			await updated(copy.root);
			await server.apply(context);
			await say({ kind: "shop", now: { ...now(9), round: 4, life: 17 }, bought: [] });
			const { games, rounds } = await onRecord();
			assert.equal(games, first.games);
			assert.deepEqual(
				rounds.map(({ round }) => round),
				[3, 4],
			);
			const [played] = rounds;
			assert.deepEqual(
				played!.steps.map(({ at: _at, ...step }) => step),
				[
					{ kind: "got", operator: card, by: 1, has: 1, how: "bought", when: "rest", sec: null },
					{ kind: "life", from: 20, to: 18, when: "battle", sec: 9 },
					{ kind: "layers", bond: "core0", from: 12, to: 17, when: "battle", sec: 9 },
					{ kind: "life", from: 18, to: 17, when: "after", sec: null },
					{ kind: "layers", bond: "core0", from: 17, to: 12, when: "after", sec: null },
				],
			);
			assert.deepEqual([played!.battle!.down, played!.battle!.of], [5, 12]);
			assert.equal(played!.board!.field[0]!.operator, card);
		});
		assert.deepEqual(server.errors, []);
	});

	it("goes on through an update of the plugin: the key, the match, the hand and the room", async () => {
		const mine = await server.client(await owner(server, context), context);
		/** What the owner's page has of the rooms, once `use` is done with them. */
		const rooms = (use?: "open" | "leave") =>
			mine.root(async (ctx) => {
				const list = await ctx.get(ThingsList, { workspace: PI_WORKSPACE, kind: SquadKind.name, from: "" });
				const { rows } = await until(list.list, (all) => all.rows.length === 1, within("the squad", ctx));
				const held = await ctx.get(SquadRooms, { workspace: PI_WORKSPACE, squad: idOf(SquadKind, rows[0]!)! });
				if (use !== undefined) await held[use](ctx);
				const wanted = use === "leave" ? 0 : 1;
				return until(held.rooms, (all) => all.length === wanted, within("the room", ctx));
			}, context);
		await desk(async ({ key }) => {
			const say = async (part: Partial<Told>) => {
				for (let i = 0; ; i++) {
					// The port is closed for a moment while the new code takes over: the page asks again.
					const answer = await post({ key, told: told({ page: "page-three", ...part }) }).catch(() => undefined);
					if (answer?.status === 200) return (await answer.json()) as Answer;
					assert.notEqual(answer?.status, 401);
					assert.ok(i < 100, `it answers again, not ${answer?.status}`);
					await new Promise((resolve) => setTimeout(resolve, 100));
				}
			};
			await say({ seq: 0, begins: true, word: { kind: "shop", now: now(8), bought: [] } });
			const [room] = await rooms("open");
			assert.deepEqual([room!.people.length, room!.number >= 1000], [1, true]);
			const before = await say({ seq: 1, word: { kind: "shop", now: now(6), bought: [card] } });
			assert.equal(before.room!.number, room!.number);
			assert.ok(before.match!.id.startsWith(`${room!.id}.`));
			const held = before.match!.seats[0]!.hand;

			await updated(copy.root);
			await server.apply(context);
			const after = await say({ seq: 2 });
			for (let i = 0; after.start === before.start; i++) {
				assert.ok(i < 100, "the new code answers");
				await new Promise((resolve) => setTimeout(resolve, 100));
				Object.assign(after, await say({ seq: 2 }));
			}
			assert.notEqual(after.build, before.build);
			assert.deepEqual([after.match, after.room, after.isTaken], [before.match, before.room, false]);
			const more = await say({ seq: 3, word: { kind: "shop", now: now(4), bought: [card] } });
			assert.deepEqual(more.match!.seats[0]!.hand, [{ operator: card, count: held[0]!.count + 1 }]);
			await rooms("leave");
			const alone = await say({ seq: 4 });
			assert.deepEqual([alone.room, alone.match!.seats[0]!.hand], [null, more.match!.seats[0]!.hand]);
			assert.ok(!alone.match!.id.includes("."));
		});
		assert.deepEqual(server.errors, []);
	});
	it("lets who only looks on see the rooms, and open none", async () => {
		const dee = await person(server, { name: "Dee" }, context);
		const mine = await server.client(await owner(server, context), context);
		const squad = await mine.root(async (ctx) => {
			const list = await ctx.get(ThingsList, { workspace: PI_WORKSPACE, kind: SquadKind.name, from: "" });
			const { rows } = await until(list.list, (all) => all.rows.length === 1, within("the squad", ctx));
			const thing = idOf(SquadKind, rows[0]!)!;
			const share = withTicks(await ctx.get(Workspace, { workspace: PI_WORKSPACE }), "share")!;
			await share.setRole({ party: { kind: "person", person: dee.person }, role: "viewer", thing }, ctx);
			return thing;
		}, context);
		const hers = await server.client(dee, context);
		await hers.root(async (ctx) => {
			const held = await ctx.get(SquadRooms, { workspace: PI_WORKSPACE, squad });
			assert.deepEqual(held.rooms.value, []);
			await assert.rejects(held.open(ctx), /only who plays/);
		}, context);
	});
});

// The damage of the board in a real browser, on a real server: read from the screen, worked out in its own process, and
// shown beside the board. Runs with PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, openPage, owner, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { StrongholdApp } from "../contract.ts";
import { keyOf } from "../keeper.ts";
import type { Season } from "../season.ts";
import "./fake-net.ts";
import { freePort } from "./free-port.ts";
import { card, hands, id, OFF, PAGE } from "./hands.ts";
import { pluginCopy } from "./plugin-copy.ts";
import { briefingPage, shopPage, withPeople } from "./screens.ts";
import { OPERATORS, SEASON } from "./world.ts";

/** The made-up season with a leader, a mode and an operator the calculator knows. */
const KNOWN: Season = {
	...SEASON,
	operators: OPERATORS.map((one) => (one.name === "甲6" ? { ...one, name: "维什戴尔", own: true } : one)),
	leaders: SEASON.leaders.map((one) => (one.id === "boss_1" ? { ...one, id: "boss_7" } : one)),
	modes: SEASON.modes.map((one) => (one.id === "mode_hard" ? { ...one, id: "mode_multi_hard" } : one)),
};

it("shows what the board does to the leader", { skip: BROWSER_SKIP }, async () => {
	const files = await mkdtemp(join(tmpdir(), "stronghold-e2e-"));
	const key = keyOf(SEASON.version);
	await mkdir(join(files, key));
	await writeFile(join(files, key, "season.json"), JSON.stringify(KNOWN));
	const portraits = OPERATORS.map((one) => ({ operator: one.id, picture: `${one.id}_1` }));
	await writeFile(join(files, key, "portraits.json"), JSON.stringify(portraits));
	const options = process.env.NODE_OPTIONS;
	Object.assign(process.env, {
		STRONGHOLD_FILES: files,
		STRONGHOLD_READ_PORT: String(await freePort()),
		NODE_OPTIONS: `--import=${new URL("./fake-net.ts", import.meta.url)}`,
	});
	const copy = await pluginCopy();
	const p = await openPage(
		{ plugins: [copy.root], as: owner, viewport: DESKTOP, allowWarnings: "built-in pages" },
		context,
	);
	try {
		const b = p.browser;
		await b.call("Page.addScriptToEvaluateOnNewDocument", { source: PAGE });
		const ann = hands(b);
		await p.open(`/?app=${StrongholdApp}`);
		await ann.press("共享游戏窗口");
		await ann.shows("正在看游戏画面，等简报或商店出现");
		await ann.game(briefingPage({ off: OFF, leader: "enemy_1", foes: ["FOE1"] }));
		await ann.shows("石像");

		const shelf = [card("甲6", 3), card("乙1", 2), card("甲1", 2), { price: 1 }];
		const shop = { level: 2, upgrade: 6, round: 5, strip: [{ bond: "core0", active: true, layers: 48 }] };
		await ann.game(shopPage({ ...shop, cards: shelf, funds: 8 }));
		await ann.shows("第 5 回合");
		await new Promise((resolve) => setTimeout(resolve, 1_000));
		const own = { operator: id("甲6"), tier: 6 };
		const sold = () => shopPage({ ...shop, cards: [{}, ...shelf.slice(1)], funds: 5 });
		await ann.game(withPeople(sold(), [{ ...own, col: 3, row: -2 }]));
		await b.wait(`document.querySelector('[data-stands] [data-operator="${own.operator}"]') !== null`);
		// Beside the board she does nothing; on it her damage is told, by the skill she has at first.
		await ann.lacks("场上伤害");
		const placed = [
			{ ...own, col: 0, row: 0, faces: "right" as const },
			{ tier: 3, col: 2, row: 0 },
		];
		await ann.game(withPeople(sold(), placed));
		await ann.shows("打“萨米的意志”（防御 500，法抗 35）");
		const row = `[data-hitter="${own.operator}"]`;
		const first = await ann.text(row);
		assert.match(first, /^维什戴尔 \S+ (≈ )?平均 \d+ · 技能期 \d+$/);
		await ann.shows("没算进去：1 个没认出来");

		// Another skill, and less raised: other numbers, and both are remembered.
		const skills = `document.querySelectorAll('${row} button')`;
		await b.evaluate(`[...${skills}].find((one) => one.ariaPressed === "false").click()`);
		const second = await ann.text(row);
		assert.notEqual(second, first);
		await b.evaluate(`{
			const select = document.querySelector("[data-damage] select");
			select.value = "none";
			select.dispatchEvent(new Event("change", { bubbles: true }));
		}`);
		await b.wait(`document.querySelector('${row}').innerText.replace(/\\s+/g, " ") !== ${JSON.stringify(second)}`);
		await b.evaluate(`document.querySelector('${row} summary').click()`);
		await ann.shows("攻击力");
		assert.deepEqual(await b.evaluate(`Object.keys(JSON.parse(localStorage["local.stronghold.damage"]).skills)`), [
			own.operator,
		]);
		await b.evaluate(`document.querySelector("[data-damage]").scrollIntoView()`);
		await b.screenshot(`${SHOTS}/stronghold-damage.png`);
		assert.deepEqual(p.server.errors, []);
	} finally {
		await p.close(context);
		await copy.remove();
		await rm(files, { recursive: true, force: true });
		for (const name of ["FILES", "READ_PORT"]) delete process.env[`STRONGHOLD_${name}`];
		if (options === undefined) delete process.env.NODE_OPTIONS;
		else process.env.NODE_OPTIONS = options;
	}
});

// Where the squad's page may not share a window (Radius's frame): the reading page opens in a tab of its own, reads
// there, and the squad's page follows. In real browsers, on a real server, with a game the test draws. Runs with
// PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, Browser, DESKTOP, openPage, owner, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { StrongholdApp } from "../contract.ts";
import { keyOf } from "../keeper.ts";
import "./fake-net.ts";
import { freePort } from "./free-port.ts";
import { card, hands, IN_SMALL, id, OFF, PAGE, SMALL } from "./hands.ts";
import { pluginCopy, updated } from "./plugin-copy.ts";
import { battlePage, briefingPage, shopPage, withPeople } from "./screens.ts";
import { OPERATORS, SEASON } from "./world.ts";

/** As in Radius: the page around this one lets it share no window. */
const FRAMED = `Object.defineProperty(document, "featurePolicy", {
	value: { allowsFeature: (name) => name !== "display-capture" },
});`;

it("reads in a tab of its own where the page may share no window", { skip: BROWSER_SKIP }, async () => {
	const files = await mkdtemp(join(tmpdir(), "stronghold-e2e-"));
	const key = keyOf(SEASON.version);
	await mkdir(join(files, key));
	await writeFile(join(files, key, "season.json"), JSON.stringify(SEASON));
	const portraits = OPERATORS.map((one) => ({ operator: one.id, picture: `${one.id}_1` }));
	await writeFile(join(files, key, "portraits.json"), JSON.stringify(portraits));
	const port = await freePort();
	const options = process.env.NODE_OPTIONS;
	Object.assign(process.env, {
		STRONGHOLD_FILES: files,
		STRONGHOLD_READ_PORT: String(port),
		STRONGHOLD_READ_ADDRESS: `http://127.0.0.1:${port}/`,
		NODE_OPTIONS: `--import=${new URL("./fake-net.ts", import.meta.url)}`,
	});
	const copy = await pluginCopy();
	const p = await openPage(
		{ plugins: [copy.root], as: owner, viewport: DESKTOP, allowWarnings: "built-in pages" },
		context,
	);
	const tab = await Browser.start();
	try {
		const b = p.browser;
		await b.call("Page.addScriptToEvaluateOnNewDocument", { source: `${PAGE};${FRAMED}` });
		const squad = hands(b);
		await p.open(`/?app=${StrongholdApp}`);
		await squad.shows("会另开一个标签页");
		await b.wait(`document.querySelector("a[data-reader]") !== null`);
		const link = `document.querySelector("a[data-reader]")`;
		assert.equal(await b.evaluate(`${link}.innerText.trim() + ${link}.target`), "共享游戏窗口_blank");
		const address = String(await b.evaluate(`${link}.href`));
		assert.match(address, new RegExp(`^http://127\\.0\\.0\\.1:${port}/#[\\w-]{32}$`));

		// The tab it opens: one press there, and the key is out of its address.
		await tab.size(DESKTOP);
		await tab.call("Page.addScriptToEvaluateOnNewDocument", { source: `${PAGE};${SMALL}` });
		await tab.open(address);
		const reader = hands(tab);
		await reader.press("共享游戏窗口");
		await reader.shows("正在看游戏画面，等简报或商店出现");
		assert.equal(await tab.evaluate("location.href"), `http://127.0.0.1:${port}/`);
		await squad.shows("读屏页正在看游戏画面");
		await reader.game(briefingPage({ off: OFF, leader: "enemy_1", foes: ["FOE1", "FOE0"] }));
		await reader.shows("简报读到了");
		await squad.shows("石像");
		assert.deepEqual(
			await b.evaluate(`[...document.querySelectorAll("[data-off=true]")].map((one) => one.dataset.bond)`),
			OFF,
		);

		const strip = [{ bond: "core0", active: true, layers: 48 }];
		const shelf = [card("甲2", 3), card("乙1", 2), card("甲1", 2), card("甲1", 2), { price: 1 }];
		const shop = { level: 2, upgrade: 6, round: 5, strip };
		await reader.game(shopPage({ ...shop, cards: shelf, funds: 8 }));
		await squad.shows("第 5 回合");
		await reader.shows("全队激活层数 48 / 1200");
		assert.match(await reader.text(`[data-card="${id("甲1")}"]`), /甲1 Ⅰ 赤 风 你 0 队友 0 剩 24\/24/);
		const sold = () => shopPage({ ...shop, cards: [shelf[0]!, shelf[1]!, {}, {}, { price: 1 }], funds: 4 });
		const own = id("甲1");
		const beside = (col: number) => ({ operator: own, col, row: -2 });
		// It has seen the board for a moment before she buys.
		await new Promise((resolve) => setTimeout(resolve, 1_000));
		await reader.game(withPeople(sold(), [beside(3), beside(2)]));
		await b.wait(`document.querySelector('[data-pool="${id("甲1")}"]')?.innerText.includes("剩 22/24")`);

		// What her two may still add to the bond that is active: one for certain, both at most.
		await squad.shows("预计本回合 +3～14");
		await reader.shows("预计本回合 +3～14");
		assert.match(await squad.text("[data-seat]"), /赤 48 \+3～14/);
		await b.evaluate(`document.querySelector("[data-bond=core0]").click()`);
		await b.wait(`document.querySelector("[data-gain=bond]") !== null`);
		assert.equal(await squad.text("[data-gain=bond]"), "预计本回合 +3～14 甲1 +3～14");
		await b.evaluate(`document.querySelector("[data-bond=core0]").click()`);

		// They were learned as they came: put on the board, one is known there, and only that one counts.
		await b.wait(`document.querySelectorAll('[data-stands] [data-operator="${own}"]').length === 2`);
		await reader.game(withPeople(sold(), [{ operator: own, col: 0, row: 0, faces: "left" }, beside(2)]));
		await squad.shows("预计本回合 +3～7");
		await reader.shows("预计本回合 +3～7");
		await reader.shows("甲1← · 整备区 甲1");
		await b.wait(`document.querySelector('[data-stands] [data-faces="left"]') !== null`);
		await b.evaluate(`document.querySelector("[data-part=team] > details > summary").click()`);
		await squad.shows("按你场上的实际站位计算");
		await b.screenshot(`${SHOTS}/stronghold-stands.png`);

		// Over the game: the shop, her layers and the squad's sum, all of it in sight.
		await reader.press("小窗");
		const small = async (code: string) => String(await tab.evaluate(`${IN_SMALL}.${code}`));
		await tab.wait(`${IN_SMALL}.querySelectorAll("[data-card]").length === 2`);
		assert.match(await small("body.innerText"), /第 5 回合[\s\S]*赤 48[\s\S]*全队激活层数 48 \/ 1200/);
		assert.equal(await small("documentElement.scrollHeight <= 460"), "true");
		await tab.screenshot(`${SHOTS}/stronghold-small.png`);
		await tab.evaluate(`document.getElementById("small").remove()`);
		await reader.shows("全队激活层数 48 / 1200");

		// The plugin is updated in the middle of it: the tab goes on reading, and what it had told is there again.
		await updated(copy.root);
		await p.server.apply(context);
		await reader.shows("插件更新了，不影响这一局");
		await b.wait(`document.querySelector('[data-stands] [data-faces="left"]') !== null`);
		await squad.shows("预计本回合 +3～7");
		await reader.game(shopPage({ ...shop, round: 6, cards: [shelf[0]!, shelf[1]!, {}, {}, { price: 1 }], funds: 9 }));
		await squad.shows("第 6 回合");
		await reader.shows("停止读屏");
		await reader.lacks("这个页面已经失效");
		await tab.screenshot(`${SHOTS}/stronghold-updated.png`);
		await reader.game(shopPage({ ...shop, cards: [shelf[0]!, shelf[1]!, {}, {}, { price: 1 }], funds: 4 }));
		await squad.shows("第 5 回合");

		// Which of three she took is asked in both; the answer on one ends it on the other.
		const gift = shopPage({ ...shop, cards: [card("甲3", 0), card("乙3", 0), card("丙3", 0), {}, {}], funds: 1 });
		await reader.game(gift);
		await reader.shows("三选一拿了谁？");
		await squad.shows("三选一拿了谁？");
		await tab.screenshot(`${SHOTS}/stronghold-reader.png`);
		await reader.press("乙3");
		await squad.lacks("三选一拿了谁？");
		await b.wait(`document.querySelector('[data-seat] [aria-label="乙3，1 张"]') !== null`);
		await new Promise((resolve) => setTimeout(resolve, 700));
		await reader.lacks("三选一拿了谁？");
		await b.screenshot(`${SHOTS}/stronghold-apart.png`);

		// She sold it since: it stands nowhere, and one press takes it off.
		await reader.game(withPeople(sold(), [{ operator: own, col: 0, row: 0, faces: "left" }, beside(2)]));
		await b.wait(`document.querySelector("[data-unseen] button")?.innerText === "乙3 −1"`);
		await b.screenshot(`${SHOTS}/stronghold-unseen.png`);
		await b.evaluate(`document.querySelector("[data-unseen] button").click()`);
		await b.wait(`document.querySelector("[data-unseen]") === null`);
		await b.wait(`document.querySelector('[data-seat] [aria-label="乙3，1 张"]') === null`);

		// A battle: what comes of it is on record on the squad's page, with what she bought before it.
		const fight = { round: 6, life: 25, of: 34, strip };
		await reader.game(battlePage({ ...fight, down: 0 }));
		await reader.shows("正在看战斗");
		await b.wait(`document.querySelector('[data-record] [data-when="battle"], [data-round="6"]') !== null`);
		await new Promise((resolve) => setTimeout(resolve, 1_500));
		await reader.game(
			battlePage({ ...fight, life: 23, down: 12, strip: [{ bond: "core0", active: true, layers: 53 }] }),
		);
		await b.wait(`document.querySelector('[data-round="6"] [data-when="battle"] [data-step="layers"]') !== null`);
		const round = await squad.text('[data-round="6"]');
		assert.match(round, /敌人 (0|12)\/34/);
		assert.match(round, /生命 25 → 23（−2）/);
		assert.match(round, /赤 \+5 层（48 → 53）/);
		await b.evaluate(`document.querySelector('[data-round="5"] summary').click()`);
		assert.match(await squad.text('[data-round="5"]'), /买入 甲1 ×2/);
		await b.evaluate(`document.querySelector("[data-record]").scrollIntoView()`);
		await b.screenshot(`${SHOTS}/stronghold-record.png`);

		// Gone through again, as after the match: its rounds side by side, and each one's steps.
		await squad.press("以前的对局");
		await b.wait(`document.querySelectorAll("[data-review=list] li button").length === 1`);
		await b.evaluate(`document.querySelector("[data-review=list] li button").click()`);
		await b.wait(`document.querySelectorAll("[data-review] tbody tr").length === 2`);
		assert.match(await squad.text("[data-review] tbody"), /5 25 .*6 25 → 23 .*\/34 \+5/);
		assert.match(await squad.text("[data-end]"), /赤 53.*手上的牌：.*甲1 ×2.*场上（第 [56] 回合）：甲1/);
		await squad.press("全部展开");
		await squad.shows("赤 +5 层（48 → 53）");
		await b.screenshot(`${SHOTS}/stronghold-rounds.png`);
		await squad.press("回到当前对局");

		// Stopped there, the squad's page offers it again, and the match stays.
		await reader.press("停止读屏");
		await squad.lacks("读屏页正在看游戏画面");
		await reader.shows("读屏已经停了");
		await squad.shows("读屏已经停了");
		assert.match(await squad.text("[data-part=shop]"), /读屏已停 · 刚刚更新/);
		await b.evaluate("scrollTo(0, 0)");
		await b.screenshot(`${SHOTS}/stronghold-stopped.png`);
		await tab.screenshot(`${SHOTS}/stronghold-reader-stopped.png`);
		// Its address is given here, not by a port forward: there is nothing to set up.
		await squad.lacks("现在开不了读屏页");
		await b.wait(`${link} !== null`);
		await squad.shows("第 5 回合");
		await tab.open("about:blank");
		await tab.open(`http://127.0.0.1:${port}/#${"x".repeat(32)}`);
		await reader.shows("这个页面已经失效");
		assert.deepEqual(p.server.errors, []);
	} finally {
		await tab.close();
		await p.close(context);
		if (options === undefined) delete process.env.NODE_OPTIONS;
		else process.env.NODE_OPTIONS = options;
		for (const name of ["FILES", "READ_PORT", "READ_ADDRESS"]) delete process.env[`STRONGHOLD_${name}`];
		await copy.remove();
		await rm(files, { recursive: true, force: true });
	}
});

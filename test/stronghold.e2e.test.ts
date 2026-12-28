// A match of two friends in real browsers, on a real server: Ann shares her game's window once and touches nothing more,
// Bo has a phone. The game is drawn by the test. Runs with PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	PI_WORKSPACE,
	SIGN_IN_STORAGE,
	ThingsList,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import {
	BROWSER_SKIP,
	Browser,
	DESKTOP,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	person,
	SHOTS,
	targetPath,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { SquadKind, StrongholdApp } from "../contract.ts";
import { writePng } from "../core/png.ts";
import { keyOf } from "../keeper.ts";
import "./fake-net.ts";
import { freePort } from "./free-port.ts";
import { card, hands, IN_SMALL, id, OFF, PAGE, SMALL } from "./hands.ts";
import { pluginCopy, updated } from "./plugin-copy.ts";
import { battlePage, briefingPage, shopPage } from "./screens.ts";
import { OPERATORS, SEASON } from "./world.ts";

/** Bo, let in to the squad alone, on a phone of his own. */
async function friend(p: OpenedPage): Promise<{ readonly browser: Browser; readonly address: string }> {
	const bo = await person(p.server, { name: "Bo" }, context);
	const mine = await p.server.client(p.as, context);
	const thing = await mine.root(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: PI_WORKSPACE, kind: SquadKind.name, from: "" });
		const { rows } = await until(list.list, (now) => now.rows.length === 1, within("the squad", ctx));
		const squad = idOf(SquadKind, rows[0]!)!;
		const share = withTicks(await ctx.get(Workspace, { workspace: PI_WORKSPACE }), "share")!;
		await share.setRole({ party: { kind: "person", person: bo.person }, role: "participant", thing: squad }, ctx);
		return squad;
	}, context);
	const issued = await p.server.host.root(
		async (ctx) =>
			(await ctx.get(SignIns, {})).issue(
				{ ...bo, provider: "test", subject: bo.person, label: "browser test", kind: "browser" },
				ctx,
			),
		context,
	);
	const browser = await Browser.start();
	await browser.size(PHONE);
	browser.allowWarnings("built-in pages");
	await browser.open(`${p.origin}/_pi-roam/signed-in`);
	await browser.evaluate(`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(issued.token)})`);
	// A phone's browser has no window to share.
	await browser.call("Page.addScriptToEvaluateOnNewDocument", {
		source: `${PAGE}; if (navigator.mediaDevices) navigator.mediaDevices.getDisplayMedia = undefined;`,
	});
	const pi = await p.server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	return { browser, address: `${p.origin}${targetPath([pi], { kind: "thing", workspace: pi, thing })}` };
}

it("follows a match by itself, and shares it with a friend", { skip: BROWSER_SKIP }, async () => {
	const files = await mkdtemp(join(tmpdir(), "stronghold-e2e-"));
	const key = keyOf(SEASON.version);
	await mkdir(join(files, key));
	await writeFile(join(files, key, "season.json"), JSON.stringify(SEASON));
	const portraits = OPERATORS.map((one) => ({ operator: one.id, picture: `${one.id}_1` }));
	await writeFile(join(files, key, "portraits.json"), JSON.stringify(portraits));
	process.env.STRONGHOLD_FILES = files;
	process.env.STRONGHOLD_READ_PORT = String(await freePort());
	const options = process.env.NODE_OPTIONS;
	process.env.NODE_OPTIONS = `--import=${new URL("./fake-net.ts", import.meta.url)}`;
	const copy = await pluginCopy();
	const p = await openPage(
		{ plugins: [copy.root], as: owner, viewport: DESKTOP, allowWarnings: "built-in pages" },
		context,
	);
	let bo: Browser | undefined;
	try {
		const b = p.browser;
		await b.call("Page.addScriptToEvaluateOnNewDocument", { source: `${PAGE};${SMALL}` });
		const ann = hands(b);

		// One press: from then on the page follows the screen.
		await p.open(`/?app=${StrongholdApp}`);
		await ann.press("共享游戏窗口");
		await ann.shows("正在看游戏画面，等简报或商店出现");
		await ann.game(briefingPage({ off: OFF, leader: "enemy_1", foes: ["FOE1", "FOE0"] }));
		await ann.shows("绝境模拟");
		await ann.shows("石像");
		assert.deepEqual(
			await b.evaluate(`[...document.querySelectorAll("[data-off=true]")].map((one) => one.dataset.bond)`),
			OFF,
		);
		assert.deepEqual(await b.evaluate(`[...document.querySelectorAll("[data-foe]")].map((one) => one.dataset.foe)`), [
			"FOE0",
			"FOE1",
		]);

		const strip = [
			{ bond: "core0", active: true, layers: 48 },
			{ bond: "other1", active: true, layers: 105 },
			{ bond: "core2", active: false, layers: 7 },
		];
		const shelf = [card("甲2", 3), card("乙1", 2), card("甲1", 2), card("甲1", 2), { price: 1 }];
		const shop = { level: 2, upgrade: 6, round: 5, strip };
		await ann.game(shopPage({ ...shop, cards: shelf, funds: 8 }));
		await ann.shows("第 5 回合");
		assert.equal(await ann.text("[data-layers]"), "全队激活层数 153 / 1200 （4 人里读到了 1 人）");
		assert.match(await ann.text(`[data-card="${id("甲1")}"]`), /甲1 Ⅰ 赤 风 你 0 队友 0 剩 24\/24/);

		// She buys two of a kind, then the third: a gift, of which only she knows what she took.
		await ann.game(shopPage({ ...shop, cards: [shelf[0]!, shelf[1]!, {}, {}, { price: 1 }], funds: 4 }));
		await b.wait(`document.querySelector('[data-pool="${id("甲1")}"]') !== null`);
		assert.match(await ann.text(`[data-pool="${id("甲1")}"]`), /甲1 Ⅰ .* 2 剩 22\/24/);
		const next = [card("甲1", 2), card("丙2", 3), card("乙2", 3), card("丙1", 2), {}];
		await ann.game(shopPage({ ...shop, cards: next, funds: 3 }));
		await b.wait(`document.querySelector('[data-card="${id("丙2")}"]') !== null`);
		await ann.game(shopPage({ ...shop, cards: [card("甲3", 0), card("乙3", 0), card("丙3", 0), {}, {}], funds: 1 }));
		await ann.shows("三选一拿了谁？");
		await ann.press("乙3");
		// The gift is still on her screen, and isn't asked about again.
		await new Promise((resolve) => setTimeout(resolve, 700));
		await ann.lacks("三选一拿了谁？");
		await ann.game(shopPage({ ...shop, cards: [{}, ...next.slice(1)], funds: 1 }));
		await b.wait(`document.querySelector('[data-pool="${id("甲1")}"]').innerText.includes("剩 21/24")`);
		assert.equal(await b.evaluate(`document.querySelectorAll('[data-seat] li [aria-label$="张"]').length`), 2);
		await b.screenshot(`${SHOTS}/stronghold-desktop.png`);

		// Over the game she sees the whole shop and her layers at once, and is asked there which of three she took.
		await ann.press("小窗");
		await b.wait(`${IN_SMALL}.querySelectorAll("[data-card]").length === 3`);
		assert.match(String(await b.evaluate(`${IN_SMALL}.body.innerText`)), /第 5 回合[\s\S]*全队激活层数 153 \/ 1200/);
		assert.equal(await b.evaluate(`${IN_SMALL}.documentElement.scrollHeight <= 460`), true);
		await b.evaluate(`document.getElementById("small").remove()`);

		// She opens a room in the middle of it: her match goes on there.
		await ann.shows("你还没进房间");
		await ann.press("建房间");
		await ann.shows(
			"Ann · 1/4".replace("Ann", String(await b.evaluate(`document.querySelector("[data-seat]").dataset.seat`))),
		);
		await ann.shows("第 5 回合");

		// Bo opens the squad on his phone: he may look on at her room, and one press puts him in it.
		const phone = await friend(p);
		bo = phone.browser;
		const his = hands(bo);
		await bo.open(phone.address);
		await his.shows("你还没进房间");
		await his.press("围观");
		await his.shows("正在围观房间");
		await his.shows("全队激活层数 153 / 1200");
		await bo.screenshot(`${SHOTS}/stronghold-phone.png`);
		await bo.evaluate(`document.querySelector("[data-bond=core9]").click()`);
		await his.lacks("读错了");
		await his.press("加入");
		await his.shows("Bo · 2/4");
		await ann.shows("Bo · 2/4");
		await his.lacks("正在围观房间");
		await his.shows("全队激活层数 153 / 1200");
		// He hands over a screenshot of his shop, and puts two cards in his hand.
		const own = shopPage({
			cards: [card("甲1", 2), card("乙3", 3), card("乙1", 2), {}],
			round: 6,
			strip: [{ bond: "core4", active: true, layers: 1100 }],
		});
		await bo.evaluate(`{
			const bytes = Uint8Array.from(atob(${JSON.stringify(writePng(own).toString("base64"))}), (one) => one.charCodeAt(0));
			const data = new DataTransfer();
			data.items.add(new File([bytes], "shop.png", { type: "image/png" }));
			document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data }));
		}`);
		await his.shows("全队激活层数 1253 / 1200");
		await ann.shows("全队激活层数 1253 / 1200");
		await ann.shows("第 6 回合");
		assert.match(await his.text(`[data-card="${id("甲1")}"]`), /你 0 队友 3 剩 21\/24/);
		await bo.evaluate(`document.querySelector('[data-card="${id("甲1")}"]').click()`);
		await his.shows("甲1的特质");
		await his.shows("级店每次刷新出现的概率");
		for (const count of [1, 2]) {
			await bo.evaluate(`document.querySelector("[data-operator] [aria-label=加一张]").click()`);
			await his.shows(`你有 ${count} 张`);
		}
		await b.wait(`document.querySelector('[data-pool="${id("甲1")}"]').innerText.includes("剩 19/24")`);
		assert.match(await ann.text(`[data-pool="${id("甲1")}"]`), /Bo 2/);

		// A bond read wrongly is put right for both.
		await b.evaluate(`document.querySelector("[data-bond=core9]").click()`);
		await ann.press("读错了，它没被禁");
		await bo.evaluate("history.back()");
		await bo.wait(`document.querySelector("[data-bond=core9]").dataset.off === "false"`);

		// Her battle goes on record by itself, and he may read it.
		await ann.game(battlePage({ round: 5, life: 25, down: 0, of: 20, strip }));
		await ann.shows("正在看战斗");
		await new Promise((resolve) => setTimeout(resolve, 1_500));
		await ann.game(battlePage({ round: 5, life: 21, down: 9, of: 20, strip }));
		await b.wait(`document.querySelector('[data-round="5"] [data-when="battle"] [data-step="life"]') !== null`);
		assert.match(await ann.text('[data-round="5"]'), /买入 甲1 ×2.*刷新商店.*拿到 乙3.*生命 25 → 21（−4）/);
		await bo.wait(`document.querySelectorAll("[aria-label=对局记录] fieldset button").length === 2`);
		await bo.evaluate(
			`[...document.querySelectorAll("[aria-label=对局记录] fieldset button")].find((one) => one.innerText !== "Bo").click()`,
		);
		await his.shows("生命 25 → 21（−4）");
		await bo.evaluate(`document.querySelector("[data-record]").scrollIntoView()`);
		await bo.screenshot(`${SHOTS}/stronghold-record-phone.png`);

		// The next match, on her screen, is one of its own: he stays where he is.
		await ann.game(briefingPage({ off: OFF.toReversed().slice(1), leader: "enemy_0" }));
		await ann.shows("雪怪");
		await b.wait(`document.querySelector('[data-seat="Bo"]') === null`);
		assert.match(await his.text("[data-layers]"), /1253/);

		// The match after that begins unseen: its shop is followed all the same, and its briefing told later completes it.
		await new Promise((resolve) => setTimeout(resolve, 1_600));
		await ann.game(shopPage({ ...shop, cards: shelf, round: 14, funds: 8 }));
		// In the title: the leader's round is the fourteenth too.
		await b.wait(`document.querySelector("h1").innerText.includes("第 14 回合")`);
		await ann.game(shopPage({ cards: [card("丙1", 2), card("乙1", 2), card("甲1", 2), {}], round: 1 }));
		await ann.shows("还不知道本局禁了什么");
		await ann.shows("第 1 回合");
		assert.equal(await b.evaluate(`document.querySelectorAll("[data-off=true]").length`), 0);
		await ann.game(briefingPage({ off: OFF.slice(1), leader: "enemy_1" }));
		await ann.shows("石像");
		await ann.lacks("还不知道本局禁了什么");
		assert.match(await ann.text("h1"), /绝境模拟 · 第 1 回合/);

		// She looks through the match before those: it is all there, though none of it is on the page any more.
		await ann.press("以前的对局");
		await b.wait(`document.querySelectorAll("[data-review=list] li").length >= 3`);
		await b.screenshot(`${SHOTS}/stronghold-review-list.png`);
		await b.evaluate(
			`[...document.querySelectorAll("[data-review=list] button")].find((one) => /石像.*打到第 (5|6) 回合.*最后生命 21/s.test(one.innerText)).click()`,
		);
		await ann.shows("最后读到的样子");
		const played = await ann.text("[data-review]");
		assert.match(played, /禁用：/);
		assert.match(played, /25 → 21/);
		assert.match(played, /9\/20/);
		assert.match(played, /手上的牌：.*甲1 ×3/);
		await ann.press("全部展开");
		assert.match(await ann.text("[data-review]"), /生命 25 → 21（−4）/);
		await b.screenshot(`${SHOTS}/stronghold-review.png`);
		// Back leads through the list to the match, and never out of the squad's page.
		await b.evaluate("history.back()");
		await b.wait(`document.querySelector("[data-review=list]") !== null`);
		await b.evaluate("history.back()");
		await ann.shows("共享牌池");

		// An update of the plugin in the middle of a match: her window stays shared, and the page reads on.
		await updated(copy.root);
		await p.server.apply(context);
		await new Promise((resolve) => setTimeout(resolve, 1_500));
		await ann.shows("停止读屏");
		await ann.game(shopPage({ cards: [card("丙1", 2), card("乙1", 2), card("甲1", 2), {}], round: 2, funds: 7 }));
		await ann.shows("第 2 回合");
		await ann.game(shopPage({ cards: [card("丙1", 2), card("乙1", 2), {}, {}], round: 2, funds: 5 }));
		await b.wait(`document.querySelector('[data-pool="${id("甲1")}"]')?.innerText.includes("剩 23/24")`);
		await ann.shows("2/4");
		assert.deepEqual(p.server.errors, []);
	} finally {
		await bo?.close();
		await p.close(context);
		if (options === undefined) delete process.env.NODE_OPTIONS;
		else process.env.NODE_OPTIONS = options;
		delete process.env.STRONGHOLD_FILES;
		delete process.env.STRONGHOLD_READ_PORT;
		await copy.remove();
		await rm(files, { recursive: true, force: true });
	}
});

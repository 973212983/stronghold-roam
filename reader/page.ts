// The reading page: a tab of its own, outside Pi, that shares the game's window and tells the server what it read
// (`../reader-server.ts`). It runs as it is written, its types taken out: plain elements, and of the plugin only code that
// knows nothing of Pi. Whose screen it tells of, its key says, which the squad's page put behind the address's `#`.
import type { Now, Placed } from "../contract.ts";
import { looksOf, type SentLooks } from "../read/looks.ts";
import type { Seen } from "../read/reader.ts";
import { canShare, Screen } from "../read/watching.ts";
import { type Fight, fought, leftOf } from "../rules/battle.ts";
import { briefOf } from "../rules/brief.ts";
import { filledIn, lineOf, nowOf, sameNow } from "../rules/now.ts";
import type { Season } from "../season.ts";
import type { Answer, Told } from "../told.ts";
import { boardParts, giftParts, smallParts } from "./board.ts";
import { button, element, language, say } from "./parts.ts";

/** Between two words when nothing changes: the others' cards show here too. */
const PACE_MS = 4_000;
const RETRY_MS = 2_000;
/** So long without a page of the game's, no match is being played. */
const IDLE_MS = 600_000;
/** What waits while the server can't be reached. */
const WAITING = 200;

const KEY = "local.stronghold.key";
/** The key comes with the address once, and is taken out of it: the address may be seen on a shared screen. */
function keyOf(): string | null {
	const given = location.hash.slice(1);
	if (given !== "") {
		sessionStorage.setItem(KEY, given);
		history.replaceState(null, "", location.pathname);
	}
	return sessionStorage.getItem(KEY);
}

type Word = NonNullable<Told["word"]>;
type Phase = Told["phase"];

const page = crypto.randomUUID();
let key = keyOf();
const screen = new Screen();
let season: Season | undefined;
let answer: Answer | undefined;
let phase: Phase = null;
let begins = false;
let isExpired = key === null;
let isTaken = false;
let isAway = false;
let isAsked = false;
/** A window was shared since this tab began, or since the person last ended it by asking anew. */
let wasOn = false;
/** The page's code as it was served to this tab. */
let build: string | undefined;
/** When the game last showed something of a match. */
let playedAt = 0;

// ---- What is told, in order: one word at a time, again until it is heard.

const words: Word[] = [];
let seq = 0;
let sentAt = 0;
let isSending = false;

function tell(word: Word): void {
	const last = words.at(-1);
	// Of a shop that only stands there, the last look is enough; what was bought isn't. The first may be on its way.
	if (words.length > 1 && last?.kind === "shop" && last.bought.length === 0 && word.kind === "shop") words.pop();
	words.push(word);
	// What went on in a battle is given up before what was bought.
	if (words.length > WAITING)
		words.splice(
			Math.max(
				1,
				words.findIndex(({ kind }, i) => i > 0 && kind === "battle"),
			),
			1,
		);
	void send();
}

async function send(): Promise<void> {
	if (isSending || isExpired) return;
	isSending = true;
	try {
		do {
			const word = words[0] ?? null;
			// It claims the reading only once there is a window: who closes the dialog leaves another tab at it.
			const told: Told = { page, seq, phase, begins: begins && phase !== null, word };
			sentAt = performance.now();
			const response = await fetch("/told", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ key, told }),
				signal: AbortSignal.timeout(15_000),
			});
			// Only the page's own server knows the keys: another 401 comes from something on the way there.
			if (response.status === 401 && response.headers.has("X-Stronghold-Expired")) {
				isExpired = true;
				screen.stop();
				return;
			}
			// A word the server can't take is dropped: it would stand in the way of all that follow.
			if (!response.ok && response.status !== 400) throw new Error(String(response.status));
			seq++;
			if (word !== null) words.shift();
			if (response.ok) {
				if (told.begins) begins = false;
				const before = answer;
				answer = (await response.json()) as Answer;
				build ??= answer.build;
				// The server's side began anew (an update, or Pi itself) and forgot what isn't stored: it is told again.
				if (before !== undefined && before.start !== answer.start) tellAgain(before);
				if (answer.isTaken && phase !== null) {
					isTaken = true;
					words.length = 0;
					screen.stop();
				}
			}
			isAway = false;
		} while (words.length > 0);
	} catch {
		isAway = true;
		setTimeout(() => void send(), RETRY_MS);
	} finally {
		isSending = false;
		void load();
		draw();
	}
}

/** Also called with the game's own pictures: the browser slows the clock of a tab that is covered, but not those. */
function pace(): void {
	if (performance.now() - sentAt >= PACE_MS) void send();
}
setInterval(pace, PACE_MS);

// ---- What is read.

let briefing = "";
let gift = "";
let shown: Now | null = null;
let stood = "";
let standing: Placed | undefined;
let fight: Fight | undefined;

function setPhase(next: Phase): void {
	if (phase === next) return;
	phase = next;
	void send();
	draw();
}

function tellPlaced(placed: Placed | undefined): void {
	if (placed === undefined) return;
	const now = JSON.stringify(placed);
	if (now === stood) return;
	stood = now;
	standing = placed;
	tell({ kind: "placed", placed });
}

/** A battle is over: what of it wasn't told yet. */
function endFight(): void {
	const battle = leftOf(fight);
	fight = undefined;
	if (battle !== undefined) tell({ kind: "battle", battle });
}

/** What the server's side only keeps in mind: it asked `before` which of three was taken, and knew the board. */
function tellAgain(before: Answer): void {
	if (phase === null) return;
	if (standing !== undefined) words.push({ kind: "placed", placed: standing });
	if (before.gift !== null) words.push({ kind: "gift", offered: [...before.gift] });
}

screen.hear((seen: Seen) => {
	if (season === undefined) return;
	if (seen.kind !== "nothing") playedAt = performance.now();
	if (seen.kind === "briefing" || seen.kind === "shop" || seen.kind === "choosing") endFight();
	switch (seen.kind) {
		case "briefing": {
			const brief = briefOf(season, seen.briefing);
			setPhase(brief === undefined ? "part" : "watching");
			if (brief === undefined) return;
			const now = JSON.stringify(brief);
			if (now === briefing) return;
			briefing = now;
			[stood, standing] = ["", undefined];
			shown = null;
			return tell({ kind: "briefing", brief });
		}
		case "gift": {
			setPhase("watching");
			if (seen.offered.join() === gift) return;
			gift = seen.offered.join();
			return tell({ kind: "gift", offered: [...seen.offered] });
		}
		case "shop": {
			setPhase("watching");
			gift = "";
			const now = nowOf(seen.shop, seen.strip);
			const whole = filledIn(now, shown);
			if (seen.bought.length > 0 || !sameNow(whole, shown)) {
				// A new match's numbers are its own; the server fills in what this look missed.
				shown = whole;
				briefing = "";
				tell({ kind: "shop", now, bought: [...seen.bought] });
			}
			return tellPlaced(seen.placed);
		}
		case "choosing": {
			setPhase("watching");
			const now = filledIn(lineOf(seen.line, shown), shown);
			if (!sameNow(now, shown)) {
				shown = now;
				briefing = "";
				tell({ kind: "shop", now, bought: [] });
			}
			return tellPlaced(seen.placed);
		}
		case "board": {
			setPhase("watching");
			return tellPlaced(seen.placed);
		}
		case "battle": {
			setPhase("watching");
			const next = fought(fight, seen.battle, performance.now());
			fight = next.fight;
			if (next.tell !== undefined) tell({ kind: "battle", battle: next.tell });
		}
	}
});
screen.watch(() => {
	const state = screen.state();
	if (state.kind === "on") {
		if (state.seen === "nothing") setPhase(state.isLost ? "lost" : phase === "part" ? "part" : "watching");
		pace();
	} else setPhase(null);
	draw();
});

let loaded = "";
/** The season's files, as soon as there are any to read with. */
async function load(): Promise<void> {
	const files = answer?.files ?? null;
	if (files === null || !answer!.hasLooks || files === loaded) return;
	// Newer files wait until the match is over, and those made for newer code until this tab has it.
	const isPlaying = screen.state().kind === "on" && performance.now() - playedAt < IDLE_MS;
	if (season !== undefined && (isPlaying || answer!.build !== build)) return;
	const before = loaded;
	loaded = files;
	try {
		const get = async (name: string) => {
			const response = await fetch(`/season/${files}/${name}.json`);
			if (!response.ok) throw new Error(`${name}: ${response.status}`);
			return response.json() as Promise<unknown>;
		};
		const [made, sent] = await Promise.all([get("season"), get("looks")]);
		season = made as Season;
		screen.know(looksOf(sent as SentLooks, season));
		draw();
	} catch {
		loaded = before;
	}
}

// ---- What is shown.

const line = element("p", { role: "status" });
const note = element("p", { className: "muted" });
const where = element("p", { className: "muted" });
const actions = element("div", { className: "actions" });
/** The board: on the page, or in the small window above the game. */
const board = element("main", {});
document.documentElement.lang = language;
document.title = say.readerTitle;
document.body.append(element("header", {}, element("h1", {}, say.app), line, note, where, actions), board);

async function share(): Promise<void> {
	isAsked = true;
	isTaken = false;
	begins = true;
	[briefing, gift, shown, stood, standing, fight] = ["", "", null, "", undefined, undefined];
	await screen.start();
}

let floating: Window | null = null;
async function float(): Promise<void> {
	if (floating !== null) return floating.close();
	const made = await documentPictureInPicture.requestWindow({ width: 380, height: 460 });
	const sheet = new (made as Window & typeof globalThis).CSSStyleSheet();
	sheet.replaceSync(
		[...document.styleSheets].flatMap(({ cssRules }) => [...cssRules].map((rule) => rule.cssText)).join("\n"),
	);
	made.document.adoptedStyleSheets = [sheet];
	made.document.documentElement.lang = language;
	made.document.body.append(board);
	made.addEventListener("pagehide", () => {
		floating = null;
		document.body.append(board);
		draw();
	});
	floating = made;
	draw();
}

/** What is to be said, and whether the player has to do something about it: then it stands out, also over the game. */
function lineNow(): { readonly text: string; readonly isCall: boolean } {
	const call = (text: string) => ({ text, isCall: true });
	const quiet = (text: string) => ({ text, isCall: false });
	if (isExpired) return call(say.readerExpired);
	if (isTaken) return call(say.readerTaken);
	if (isAway) return call(say.readerRetries);
	const state = screen.state();
	if (state.kind === "failed") return call(state.why === "refused" ? say.refused : say.cannotShare);
	if (!canShare()) return call(say.cannotShare);
	if (answer === undefined) return quiet(say.loading);
	if (season === undefined) return quiet(say.preparing(Math.round((answer.progress ?? 0) * 100)));
	const { match } = answer;
	if (state.kind !== "on") return wasOn && match !== null ? call(say.readsNoMore) : quiet(say.startShare);
	if (phase === "part") return call(say.part);
	if (phase === "lost") return call(say.lost);
	if (match !== null && match.brief.off.length === 0 && match.brief.mode === null && match.brief.leader === null)
		return call(say.noBriefing);
	if (answer.gift !== null) return quiet(say.readsGift);
	if (state.seen === "shop" || state.seen === "gift") return quiet(say.readsShop);
	if (state.seen === "battle") return quiet(say.readsBattle);
	if (state.seen === "board" || state.seen === "choosing") return quiet(say.readsBoard);
	return quiet(state.seen === "briefing" ? say.readsBriefing : say.readsNothing);
}

/** What was drawn last: a press must not lose its button to a look that changed nothing. */
let drawn = "";
function draw(): void {
	const state = screen.state();
	const isOn = state.kind === "on";
	wasOn ||= isOn;
	const said = lineNow();
	const isReady = !isExpired && season !== undefined && canShare();
	const { match: heard, gift: asked, standings } = answer ?? {};
	const now = JSON.stringify([
		said,
		isOn,
		isReady,
		isAsked,
		floating !== null,
		heard,
		asked,
		standings,
		answer?.room,
		answer?.build,
	]);
	if (now === drawn) return;
	drawn = now;
	line.textContent = said.text;
	line.className = said.isCall ? "call" : "";
	const isOld = answer !== undefined && build !== undefined && answer.build !== build;
	note.textContent = isOld ? say.readerNewer : isOn ? say.readerKeep : say.private;
	const room = answer?.room ?? null;
	where.textContent =
		answer === undefined || isExpired
			? ""
			: room === null
				? say.noRoomYet
				: `${say.room(room.number)} · ${say.people(room.people)}`;
	actions.replaceChildren(
		...(!isReady
			? []
			: [isOn ? button(say.stop, () => screen.stop()) : button(say.share, () => void share(), "main")]),
		...("documentPictureInPicture" in globalThis && isAsked && !isExpired
			? [button(say.float, () => void float().catch(() => undefined))]
			: []),
	);
	const { match = null, gift: offered = null, person } = answer ?? {};
	const isSmall = floating !== null;
	board.className = isSmall ? "small" : isOn ? "" : "old";
	board.replaceChildren(
		// The line itself stays on the page: over the game only what needs the player is said.
		...(isSmall && said.isCall ? [element("p", { className: "call", role: "status" }, said.text)] : []),
		...(season === undefined || offered === null
			? []
			: giftParts(season, offered, (operator) => {
					answer = { ...answer!, gift: null };
					tell({ kind: "took", operator });
					draw();
				})),
		...(season === undefined || match === null || person === undefined
			? []
			: (isSmall ? smallParts : boardParts)(season, match, person, answer?.standings ?? [])),
	);
}

addEventListener("pagehide", () => {
	if (phase === null || key === null) return;
	const told: Told = { page, seq, phase: null, begins: false, word: null };
	void fetch("/told", {
		method: "POST",
		keepalive: true,
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ key, told }),
	}).catch(() => undefined);
});
// The same tab opened anew from the squad's page, with a new key.
addEventListener("hashchange", () => {
	key = keyOf();
	isExpired = key === null;
	void send();
});

draw();
void send();

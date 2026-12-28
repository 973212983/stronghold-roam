// A shared window as a page watches it: the person picks it once, in the browser's own dialog, and from then on its
// pictures are read here, in the page. No picture leaves it; what is told on is what was read. It knows nothing of Pi:
// the squad's page (`../page/screen.ts`) and the reading page (`../reader/page.ts`) both watch with it.
import type { Frame } from "./frame.ts";
import type { Looks } from "./looks.ts";
import type { KeptFaces } from "./people.ts";
import type { Pixels } from "./pixels.ts";
import { Reader, type Seen } from "./reader.ts";

export type ScreenState =
	| { readonly kind: "off" }
	/** The browser's dialog is open. */
	| { readonly kind: "asking" }
	/** What the last look showed; `isLost`: nothing at all since the window was shared, and that is a while ago. */
	| { readonly kind: "on"; readonly seen: Seen["kind"]; readonly isLost: boolean }
	| { readonly kind: "failed"; readonly why: "refused" | "other" };

/** Between two looks at a page that changes, and at any other. */
const PACE_MS = 250;
const IDLE_MS = 600;
/** How often a picture that stays is read again: once to be sure of a purchase, and of who came by it. */
const AGAIN = 3;
/** Wider pictures are made smaller first: nothing is lost, and reading stays quick. */
const WIDEST = 1920;
const FRAMES = "local.stronghold.frames";
const FACES = "local.stronghold.faces";
/** What is kept for a listener who isn't there. */
const WAITING = 200;
/** After so long without a page it knows, it is likely the wrong window. */
const LOST_MS = 90_000;

const OFF: ScreenState = { kind: "off" };

/**
 * The window that is shared, where the page's next code finds it: an update of the plugin puts new code into an open
 * page, and must not end what the person shares. `let go` stops the old code's reading and leaves the window shared.
 */
const SHARED = Symbol.for("local.stronghold.shared");
interface Shared {
	readonly stream: MediaStream;
	letGo(): void;
}
const place = globalThis as { [SHARED]?: Shared | undefined };

/** Not in TypeScript's own types yet. */
interface TrackProcessor {
	readonly readable: ReadableStream<VideoFrame>;
}
declare const MediaStreamTrackProcessor:
	| (new (init: {
			readonly track: MediaStreamTrack;
			readonly maxBufferSize?: number;
	  }) => TrackProcessor)
	| undefined;

export const canShare = () => typeof navigator.mediaDevices?.getDisplayMedia === "function";

function rememberedFrames(): Map<string, Frame> {
	try {
		return new Map(JSON.parse(localStorage.getItem(FRAMES) ?? "[]") as [string, Frame][]);
	} catch {
		return new Map();
	}
}
function rememberFrames(frames: ReadonlyMap<string, Frame>): void {
	try {
		localStorage.setItem(FRAMES, JSON.stringify([...frames].slice(-12)));
	} catch {
		// A browser that keeps nothing finds the game anew each time.
	}
}

/** How the player's operators look, learned as they bought them. */
function rememberedFaces(): KeptFaces {
	try {
		return JSON.parse(localStorage.getItem(FACES) ?? "{}") as KeptFaces;
	} catch {
		return {};
	}
}
function rememberFaces(faces: KeptFaces): void {
	try {
		localStorage.setItem(FACES, JSON.stringify(faces));
	} catch {
		// They are learned again in the next match.
	}
}

/** A picture's pixels, made smaller where it is wider than needed. */
class Canvas {
	#canvas = new OffscreenCanvas(1, 1);
	pixels(source: CanvasImageSource, width: number, height: number): Pixels {
		const scale = Math.min(1, WIDEST / width);
		const [across, down] = [Math.round(width * scale), Math.round(height * scale)];
		if (this.#canvas.width !== across || this.#canvas.height !== down)
			this.#canvas = new OffscreenCanvas(across, down);
		const context = this.#canvas.getContext("2d", { willReadFrequently: true })!;
		context.drawImage(source, 0, 0, across, down);
		return context.getImageData(0, 0, across, down);
	}
}

/** Gives the newest picture of a shared window, once each. */
interface Source {
	take(canvas: Canvas): Pixels | undefined;
	close(): void;
}

/** From the stream's own frames: they come also while another window covers the page. */
function frameSource(track: MediaStreamTrack, arrived: () => void): Source {
	const reader = new MediaStreamTrackProcessor!({ track, maxBufferSize: 1 }).readable.getReader();
	let newest: VideoFrame | undefined;
	void (async () => {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) return;
			newest?.close();
			newest = value;
			arrived();
		}
	})().catch(() => undefined);
	return {
		take(canvas) {
			if (newest === undefined) return undefined;
			const pixels = canvas.pixels(newest, newest.displayWidth, newest.displayHeight);
			newest.close();
			newest = undefined;
			return pixels;
		},
		close() {
			newest?.close();
			newest = undefined;
			reader.cancel().catch(() => undefined);
		},
	};
}

function videoSource(stream: MediaStream): Source {
	const video = document.createElement("video");
	video.muted = true;
	video.srcObject = stream;
	video.play().catch(() => undefined);
	return {
		take: (canvas) =>
			video.videoWidth === 0 ? undefined : canvas.pixels(video, video.videoWidth, video.videoHeight),
		close() {
			video.srcObject = null;
		},
	};
}

export class Screen {
	#state: ScreenState = OFF;
	readonly #watchers = new Set<() => void>();
	#listener: ((seen: Seen) => void) | undefined;
	#waiting: Seen[] = [];
	#looks: Looks | undefined;
	#reader: Reader | undefined;
	readonly #canvas = new Canvas();
	#stop: (() => void) | undefined;

	readonly state = () => this.#state;
	readonly watch = (watcher: () => void) => {
		this.#watchers.add(watcher);
		return () => this.#watchers.delete(watcher);
	};
	#set(state: ScreenState) {
		this.#state = state;
		for (const watcher of this.#watchers) watcher();
	}

	/** What to read with, as soon as it is there. */
	know(looks: Looks): void {
		if (this.#looks === looks) return;
		this.#looks = looks;
		this.#reader = new Reader(looks, rememberedFrames(), rememberedFaces());
	}

	/** `listener` gets everything seen, in order, with what was seen before it came. */
	hear(listener: (seen: Seen) => void): () => void {
		this.#listener = listener;
		for (const seen of this.#waiting.splice(0)) listener(seen);
		return () => {
			if (this.#listener === listener) this.#listener = undefined;
		};
	}
	#tell(seen: Seen) {
		if (this.#listener !== undefined) return this.#listener(seen);
		if (seen.kind === "nothing") return;
		// Of a shop that only stands there, the last look is enough; what was bought isn't.
		const last = this.#waiting.at(-1);
		const isPassing = last?.kind === "board" || last?.kind === "choosing" || last?.kind === "battle";
		if (isPassing || (last?.kind === "shop" && last.bought.length === 0)) this.#waiting.pop();
		this.#waiting = [...this.#waiting, seen].slice(-WAITING);
	}

	/** Asks for the window and reads it until the person stops sharing. */
	async start(): Promise<void> {
		this.stop();
		this.#set({ kind: "asking" });
		let stream: MediaStream;
		try {
			stream = await navigator.mediaDevices.getDisplayMedia({
				video: { displaySurface: "window", frameRate: { ideal: 8, max: 10 } },
				audio: false,
			});
		} catch (error) {
			this.#set({ kind: "failed", why: (error as Error).name === "NotAllowedError" ? "refused" : "other" });
			return;
		}
		this.#follow(stream);
	}

	/** Goes on with the window the page's code before this one had shared, if there is one. */
	resume(): void {
		const shared = place[SHARED];
		if (shared === undefined || this.#stop !== undefined) return;
		shared.letGo();
		if (shared.stream.getVideoTracks()[0]?.readyState === "live") this.#follow(shared.stream);
	}

	/** Reads the window until it is shared no more. */
	#follow(stream: MediaStream): void {
		const track = stream.getVideoTracks()[0]!;
		const source =
			typeof MediaStreamTrackProcessor === "function"
				? frameSource(track, () => this.#wake?.())
				: videoSource(stream);
		let timer: ReturnType<typeof setTimeout> | undefined;
		let isDone = false;
		const letGo = () => {
			isDone = true;
			clearTimeout(timer);
			this.#wake = undefined;
			source.close();
			track.removeEventListener("ended", ended);
			this.#stop = undefined;
			if (place[SHARED] === shared) place[SHARED] = undefined;
			this.#set(OFF);
		};
		const shared: Shared = { stream, letGo };
		place[SHARED] = shared;
		const ended = () => this.stop();
		this.#stop = () => {
			letGo();
			track.stop();
		};
		track.addEventListener("ended", ended);
		this.#set({ kind: "on", seen: "nothing", isLost: false });

		let last: Pixels | undefined;
		let again = AGAIN;
		let lookedAt = 0;
		let pace = IDLE_MS;
		const startedAt = performance.now();
		let sawAny = false;
		let reader = this.#reader;
		let learned = reader?.people.learned ?? 0;
		const show = ({ kind }: Seen) => {
			sawAny ||= kind !== "nothing";
			const isLost = !sawAny && performance.now() - startedAt > LOST_MS;
			const now = this.#state;
			if (now.kind !== "on" || now.seen !== kind || now.isLost !== isLost)
				this.#set({ kind: "on", seen: kind, isLost });
		};
		const look = () => {
			clearTimeout(timer);
			lookedAt = performance.now();
			// A page that stands still sends no more pictures: the last one is read again, which makes it certain.
			const next = source.take(this.#canvas);
			const pixels = next ?? (again < AGAIN ? last : undefined);
			again = next === undefined ? again + 1 : 0;
			if (next !== undefined) last = next;
			if (pixels !== undefined && this.#reader !== undefined) {
				const seen = this.#reader.read(pixels, lookedAt);
				if (seen.kind === "shop") rememberFrames(this.#reader.frames);
				const { people } = this.#reader;
				if (reader === this.#reader && people.learned !== learned) rememberFaces(people.kept());
				[reader, learned] = [this.#reader, people.learned];
				pace = seen.kind === "shop" || seen.kind === "gift" ? PACE_MS : IDLE_MS;
				show(seen);
				this.#tell(seen);
			}
			if (!isDone && track.readyState === "live") timer = setTimeout(look, pace);
		};
		// The browser slows the clock of a page that is covered, but not the frames.
		this.#wake = () => {
			if (performance.now() - lookedAt >= pace) look();
		};
		look();
	}
	#wake: (() => void) | undefined;

	stop(): void {
		this.#stop?.();
	}

	/** Reads one screenshot. */
	async read(picture: Blob): Promise<Seen> {
		if (this.#looks === undefined) return { kind: "nothing" };
		const bitmap = await createImageBitmap(picture);
		try {
			const pixels = new Canvas().pixels(bitmap, bitmap.width, bitmap.height);
			// Its own reader: a single picture has no before and after. Looked for among bars at once, not some time later.
			const reader = new Reader(this.#looks, new Map(), rememberedFaces());
			const first = reader.read(pixels, 0);
			// Who stands where counts once seen twice.
			return first.kind !== "briefing" && first.kind !== "gift" ? reader.read(pixels, 60_000) : first;
		} finally {
			bitmap.close();
		}
	}
}

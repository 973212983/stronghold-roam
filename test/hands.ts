// What the browser tests share: the game's cards, a page with a window to share that shows what the test draws, and
// hands that press what a person would.
import type { Browser } from "@earendil-works/pi-roam/v1/testing";
import { writePng } from "../core/png.ts";
import type { Pixels } from "../read/pixels.ts";
import { OPERATORS } from "./world.ts";

export const id = (name: string) => OPERATORS.find((one) => one.name === name)!.id;
export const card = (name: string, price: number) => ({ operator: id(name), price });
export const OFF = ["core1", "core3", "core5", "core7", "core9", "other0", "other3"];
export const urlOf = (picture: Pixels) => `data:image/png;base64,${writePng(picture).toString("base64")}`;

/** The page's own language, and a window to share that shows what the test draws. */
export const PAGE = `
	Object.defineProperty(navigator, "languages", { get: () => ["zh-CN"] });
	Object.defineProperty(navigator, "language", { get: () => "zh-CN" });
	{
		const canvas = document.createElement("canvas");
		[canvas.width, canvas.height] = [1920, 1080];
		const paint = canvas.getContext("2d");
		paint.fillRect(0, 0, 1920, 1080);
		window.showGame = async (url) => {
			const bytes = Uint8Array.from(atob(url.split(",")[1]), (one) => one.charCodeAt(0));
			const picture = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
			paint.drawImage(picture, 0, 0);
		};
		if (navigator.mediaDevices) navigator.mediaDevices.getDisplayMedia = async () => canvas.captureStream(10);
	}`;

/** A small window above the others, where a test's browser opens none: a frame of its size in the page. */
export const SMALL = `
	Object.defineProperty(globalThis, "documentPictureInPicture", { configurable: true, value: {
		requestWindow: async ({ width, height }) => {
			const frame = document.createElement("iframe");
			frame.id = "small";
			frame.style = "position:fixed;inset:0 0 auto auto;z-index:9999;border:0;background:Canvas;width:" + width + "px;height:" + height + "px";
			document.body.append(frame);
			return frame.contentWindow;
		},
	} });`;
/** In the page: the small window's document. */
export const IN_SMALL = `document.getElementById("small").contentDocument`;

export function hands(b: Browser) {
	const find = (text: string) =>
		`[...document.querySelectorAll("button")].find((one) => one.innerText.trim() === ${JSON.stringify(text)})`;
	return {
		press: async (text: string) => {
			await b.wait(`${find(text)} !== undefined && !${find(text)}.disabled && ${find(text)}.ariaBusy !== "true"`);
			await b.evaluate(`${find(text)}.click()`);
		},
		shows: (text: string) => b.wait(`document.body.innerText.includes(${JSON.stringify(text)})`),
		lacks: (text: string) => b.wait(`!document.body.innerText.includes(${JSON.stringify(text)})`),
		text: async (selector: string) =>
			String(await b.evaluate(`document.querySelector(${JSON.stringify(selector)})?.innerText`)).replace(
				/\s+/g,
				" ",
			),
		game: (page: Pixels) => b.evaluate(`window.showGame(${JSON.stringify(urlOf(page))})`),
	};
}

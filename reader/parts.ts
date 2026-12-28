// Elements and words for the reading page. Texts only ever go in as text.
import { en, zh } from "../words.ts";

const isChinese = navigator.languages.find((one) => /^(?:zh|en)\b/.test(one))?.startsWith("zh") ?? true;
export const language = isChinese ? "zh-Hans" : "en";
export const say = isChinese ? zh : en;

type Part = Node | string | null;

export function element<Name extends keyof HTMLElementTagNameMap>(
	name: Name,
	props: Partial<HTMLElementTagNameMap[Name]>,
	...parts: readonly Part[]
): HTMLElementTagNameMap[Name] {
	const made = document.createElement(name);
	Object.assign(made, props);
	made.append(...parts.filter((part) => part !== null));
	return made;
}

export const button = (text: string, press: () => void, className = "") =>
	element("button", { type: "button", className, onclick: press }, text);

export const joined = (parts: readonly string[], by = " · ") => parts.filter((part) => part !== "").join(by);

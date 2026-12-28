// A small window that stays above the game: the shop's facts and the squad's layers, for a player with one screen. The
// browser's picture-in-picture of a page; where there is none, nothing is offered.
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./squad.module.css";

/** Not in every browser. */
export const canFloat = () => "documentPictureInPicture" in globalThis;

/** The page's look in the other window: its rules copied, and what they hang on. */
function dress(to: Window & typeof globalThis): void {
	const sheets = [...document.styleSheets, ...document.adoptedStyleSheets];
	to.document.adoptedStyleSheets = sheets.flatMap((sheet) => {
		try {
			const copy = new to.CSSStyleSheet();
			copy.replaceSync([...sheet.cssRules].map((rule) => rule.cssText).join("\n"));
			return [copy];
		} catch {
			// A sheet of another site shows its rules to nobody.
			return [];
		}
	});
	for (const element of ["documentElement", "body"] as const)
		for (const { name, value } of document[element].attributes) to.document[element].setAttribute(name, value);
	to.document.body.classList.add(styles.floating!);
}

/**
 * The small window while no page has it: an update of the plugin mounts the page anew, and the new one takes it over. If
 * none does, the person went somewhere else, and it closes.
 */
const LEFT = Symbol.for("local.stronghold.floating");
const LEFT_FOR = 5_000;
interface Left {
	readonly window: Window & typeof globalThis;
	readonly closes: ReturnType<typeof setTimeout>;
}
const place = globalThis as { [LEFT]?: Left | undefined };

export function useFloating(content: ReactNode) {
	const [open, setOpen] = useState<(Window & typeof globalThis) | null>(null);
	useEffect(() => {
		const left = place[LEFT];
		place[LEFT] = undefined;
		if (left === undefined || left.window.closed) return;
		clearTimeout(left.closes);
		dress(left.window);
		left.window.addEventListener("pagehide", () => setOpen(null));
		setOpen(left.window);
	}, []);
	const show = useCallback(async () => {
		if (!canFloat()) return;
		const made = (await documentPictureInPicture.requestWindow({ width: 380, height: 460 })) as Window &
			typeof globalThis;
		dress(made);
		made.addEventListener("pagehide", () => setOpen(null));
		setOpen(made);
	}, []);
	useEffect(
		() => () => {
			if (open === null || open.closed) return;
			const closes = setTimeout(() => {
				place[LEFT] = undefined;
				open.close();
			}, LEFT_FOR);
			place[LEFT] = { window: open, closes };
		},
		[open],
	);
	return {
		isOpen: open !== null,
		toggle: () => {
			if (open === null) void show().catch(() => undefined);
			else open.close();
		},
		portal: open === null ? null : createPortal(content, open.document.body),
	};
}

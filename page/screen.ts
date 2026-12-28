// The game's window as the squad's page sees it. One for the page, so it goes on while the person looks at something else
// in Pi.
import { useSyncExternalStore } from "react";
import { canShare, Screen } from "../read/watching.ts";

export const screen = new Screen();
// An update of the plugin brings new code into the open page: the window stays shared, and this goes on reading it.
screen.resume();
export const useScreen = () => useSyncExternalStore(screen.watch, screen.state);

/** Chromium's; not in TypeScript's own types. */
interface Policy {
	allowsFeature(name: string): boolean;
}
/** Whether the page around this one lets it share a window: Radius shows Pi in a frame that may not. */
function mayShare(): boolean {
	const { featurePolicy } = document as { readonly featurePolicy?: Policy };
	return featurePolicy?.allowsFeature("display-capture") ?? window.top === window;
}

/**
 * How this browser shares a window: in this page (`here`), only in a page of its own (`apart`), or not at all, as a
 * phone's (`none`).
 */
export type Way = "here" | "apart" | "none";
export const shareWay = (): Way => (canShare() ? (mayShare() ? "here" : "apart") : "none");

/** A computer that could share a window but for the page's address: browsers allow it on https and localhost alone. */
export const needsHttps = () => !isSecureContext && matchMedia("(pointer: fine)").matches;

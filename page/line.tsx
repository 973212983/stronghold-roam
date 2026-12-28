// One line on what is being read. What asks the player to do something stands out, on the page and in the small window;
// what only says that all is well stays quiet.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import type { DataStatus, Match, Seat } from "../contract.ts";
import { messages } from "../messages.ts";
import { minutesSince } from "../rules/held.ts";
import { isUnknown } from "../rules/match.ts";
import type { Desk } from "./apart.tsx";
import type { Reading } from "./reading.ts";
import { useScreen } from "./screen.ts";
import styles from "./squad.module.css";

/** Whether the person's screen is read just now, here or on the reading page; and whether it was, and stopped. */
export function useIsRead(desk: Desk | undefined): { readonly isRead: boolean; readonly hasStopped: boolean } {
	const state = useScreen();
	const isOn = state.kind === "on" || (desk?.data.phase ?? null) !== null;
	const isLost = state.kind === "on" ? state.isLost : desk?.data.phase === "lost";
	const [was, setWas] = useState(false);
	useEffect(() => {
		if (isOn) setWas(true);
	}, [isOn]);
	return { isRead: isOn && !isLost, hasStopped: was && !isOn };
}

export interface Said {
	readonly text: string;
	/** The player has to do something about it. */
	readonly isCall: boolean;
}
interface Asked {
	readonly desk: Desk | undefined;
	readonly reading: Reading;
	readonly match: Match | undefined;
	readonly seat: Seat | undefined;
	readonly status: DataStatus | undefined;
	readonly hasLooks: boolean;
	/** What became of a screenshot. */
	readonly picture: string | undefined;
	readonly hasStopped: boolean;
	readonly now: number;
}
/** After so long the match is likely over, and nobody misses the reading. */
const MISSED_MINUTES = 15;

export function useLine(asked: Asked): Said | undefined {
	const { desk, reading, match, seat, status, hasLooks, picture, hasStopped, now } = asked;
	const { t } = useMessages(messages);
	const state = useScreen();
	const call = (text: string): Said => ({ text, isCall: true });
	const quiet = (text: string): Said => ({ text, isCall: false });
	if (picture !== undefined) return quiet(picture);
	if (state.kind === "failed") return call(state.why === "refused" ? t("refused") : t("cannotShare"));
	const phase = desk?.data.phase ?? null;
	if (hasStopped && seat !== undefined && minutesSince(seat.at, now) < MISSED_MINUTES) return call(t("readsNoMore"));
	if (match !== undefined && seat !== undefined && isUnknown(match.brief)) return call(t("noBriefing"));
	if (state.kind !== "on") {
		if (phase === null) return undefined;
		return phase === "watching" ? quiet(t("readsApart")) : call(t(phase));
	}
	if (!hasLooks) return quiet(t("preparing", Math.round((status?.progress ?? 0) * 100)));
	if (reading.isPart) return call(t("part"));
	if (state.isLost) return call(t("lost"));
	if (state.seen === "shop") return quiet(t("readsShop"));
	if (state.seen === "battle") return quiet(t("readsBattle"));
	if (state.seen === "board" || state.seen === "choosing") return quiet(t("readsBoard"));
	if (state.seen === "briefing") return quiet(t("readsBriefing"));
	return quiet(state.seen === "gift" ? t("readsGift") : t("readsNothing"));
}

export function Line({ said }: { readonly said: Said | undefined }) {
	return said === undefined ? null : (
		<output className={said.isCall ? styles.call : styles.line} data-call={said.isCall}>
			{said.text}
		</output>
	);
}

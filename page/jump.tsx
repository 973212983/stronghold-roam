// The parts of a long page, one press away from each other on a narrow screen: a row that stays at its top.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useRef } from "react";
import { messages } from "../messages.ts";
import styles from "./squad.module.css";

const PARTS = ["shop", "team", "damage", "bonds", "pool", "enemy", "record"] as const;
export type Part = (typeof PARTS)[number];

export function Jump({ parts }: { readonly parts: ReadonlySet<Part> }) {
	const { t } = useMessages(messages);
	const row = useRef<HTMLElement>(null);
	const go = (part: Part) =>
		row.current?.closest("[data-stronghold]")?.querySelector(`[data-part="${part}"]`)?.scrollIntoView();
	return (
		<nav aria-label={t("sections")} className={styles.jump} ref={row}>
			{PARTS.filter((part) => parts.has(part)).map((part) => (
				<button className={styles.chip} key={part} onClick={() => go(part)} type="button">
					{t("partName", part)}
				</button>
			))}
		</nav>
	);
}

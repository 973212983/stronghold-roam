// What the numbers of a part mean: there for who wants to know, and out of the way in a match.
import { Text } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "../messages.ts";
import styles from "./squad.module.css";

export function Notes({ lines }: { readonly lines: readonly string[] }) {
	const { t } = useMessages(messages);
	const said = lines.filter((line) => line !== "");
	return said.length === 0 ? null : (
		<details className={styles.notes}>
			<summary>{t("notes")}</summary>
			{said.map((line) => (
				<Text className={styles.muted} key={line}>
					{line}
				</Text>
			))}
		</details>
	);
}

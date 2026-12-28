// The small pictures: an operator, a bond's sign, an enemy. Each stands beside its name, so it says nothing by itself.
import { useState } from "react";
import type { Operator } from "../season.ts";
import { pictureOf } from "./data.ts";
import styles from "./squad.module.css";

export function Face({ operator, size = 44 }: { readonly operator: Operator; readonly size?: number }) {
	const [isGone, setGone] = useState(false);
	return (
		<span aria-hidden className={styles.face} data-tier={operator.tier} style={{ inlineSize: size, blockSize: size }}>
			{isGone ? (
				operator.name.slice(0, 1)
			) : (
				<img
					alt=""
					height={size}
					loading="lazy"
					onError={() => setGone(true)}
					src={pictureOf("operator", operator.id)}
					width={size}
				/>
			)}
		</span>
	);
}

/** A bond's sign, or a kind of foe's, in the colour of the text around it. */
export function Sign({ kind = "bond", id }: { readonly kind?: "bond" | "foe"; readonly id: string }) {
	return (
		<span
			aria-hidden
			className={styles.sign}
			data-kind={kind}
			style={{ maskImage: `url("${pictureOf(kind, id)}")` }}
		/>
	);
}

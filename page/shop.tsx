// The shop as the person's screen shows it, with what the screen doesn't say: how many copies of each operator they and
// the others hold, and how many the shared pool has left.
import { Button, Heading, Text } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { Now } from "../contract.ts";
import { messages } from "../messages.ts";
import { type Board, NUMERALS } from "../rules/board.ts";
import { isNearElite } from "../rules/held.ts";
import { copiesOf, leftOf } from "../rules/pool.ts";
import type { Operator } from "../season.ts";
import { Face } from "./face.tsx";
import styles from "./squad.module.css";

/** The shop, and how old what is shown of it is. */
export interface Shown {
	readonly now: Now;
	/** Minutes since it was told; `undefined` while the screen is read: then it is the shop of just now. */
	readonly minutes: number | undefined;
	/** It isn't what the game shows any more, as far as can be told. */
	readonly isOld: boolean;
	/** This page saw the reading stop. */
	readonly hasStopped: boolean;
}
const useTexts = () => useMessages(messages);
type Texts = ReturnType<typeof useTexts>["t"];
export const ageOf = ({ minutes, hasStopped }: Shown, t: Texts): string =>
	minutes === undefined ? "" : [hasStopped ? t("stopped") : "", t("updated", minutes)].filter(Boolean).join(" · ");

/** The operators in it from the left, as on the screen: the reader counts from the right. */
export const cardsOf = (board: Board, now: Now) =>
	now.cards.toReversed().flatMap((id, place) => {
		const operator = id === null ? undefined : board.operators.get(id);
		return operator === undefined ? [] : [{ operator, place }];
	});

interface Props {
	readonly board: Board;
	readonly shown: Shown;
	onOpen(operator: string): void;
}
export function Shop({ board, shown, onOpen }: Props) {
	const { t } = useMessages(messages);
	const { now } = shown;
	const cards = cardsOf(board, now);
	return (
		<section aria-label={t("shop")} className={styles.part} data-old={shown.isOld} data-part="shop">
			<div className={styles.head}>
				<Heading level={2} size={4}>
					{t("shop")}
				</Heading>
				<Text className={styles.muted}>
					{[
						now.level === null ? "" : t("level", now.level),
						now.upgrade === null ? "" : t("upgrade", now.upgrade),
						now.funds === null ? "" : t("funds", now.funds),
						ageOf(shown, t),
					]
						.filter((part) => part !== "")
						.join(" · ")}
				</Text>
			</div>
			{cards.length === 0 ? (
				<Text className={styles.muted}>{t("noCards")}</Text>
			) : (
				<ul className={styles.cards}>
					{cards.map(({ operator, place }) => (
						<li key={place}>
							<button
								className={styles.card}
								data-card={operator.id}
								onClick={() => onOpen(operator.id)}
								type="button"
							>
								<Face operator={operator} />
								<span className={styles.name}>
									{operator.name} <small>{NUMERALS[operator.tier]}</small>
								</span>
								<small>{operator.bonds.map((id) => board.bonds.get(id)?.name ?? "").join(" ")}</small>
								<CardFacts board={board} operator={operator} />
							</button>
						</li>
					))}
				</ul>
			)}
		</section>
	);
}

export function CardFacts({ board, operator }: { readonly board: Board; readonly operator: Operator }) {
	const { t } = useMessages(messages);
	const { mine, hands, pool } = board;
	const own = mine === undefined ? 0 : (hands.get(mine.person)?.get(operator.id) ?? 0);
	const others = (pool.held.get(operator.id) ?? 0) - own;
	return (
		<span className={styles.facts}>
			<span data-some={own > 0}>{t("you", own)}</span>
			{pool.together ? <span data-some={others > 0}>{t("mates", others)}</span> : null}
			{operator.own ? (
				<span>{t("isOwn")}</span>
			) : (
				<span data-few={leftOf(pool, operator) <= 3}>
					{t("left", leftOf(pool, operator), copiesOf(operator.tier, pool.together))}
				</span>
			)}
			{isNearElite(own) ? <span data-near="">{t("nearElite")}</span> : null}
		</span>
	);
}

/** The screen offered three operators for three of a kind; which one was taken, only the person knows. */
export function Gift({
	board,
	offered,
	onTook,
}: {
	readonly board: Board;
	readonly offered: readonly string[];
	onTook(operator: string | null): void;
}) {
	const { t } = useMessages(messages);
	return (
		<section aria-label={t("gift")} className={styles.gift} data-gift="">
			<Text>{t("gift")}</Text>
			<div className={styles.actions}>
				{offered.map((id) => {
					const operator = board.operators.get(id);
					return operator === undefined ? null : (
						<Button key={id} hierarchy="secondary" onClick={() => onTook(operator.id)}>
							{operator.name}
						</Button>
					);
				})}
				<Button hierarchy="tertiary" onClick={() => onTook(null)}>
					{t("skip")}
				</Button>
			</div>
		</section>
	);
}

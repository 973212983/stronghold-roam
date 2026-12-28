// What the match has against the squad: its leader, the hidden one after it, the kinds of foes it has more of, and the
// rounds that differ from the others.
import { Heading, Text } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "../messages.ts";
import type { Board } from "../rules/board.ts";
import { roundOf, specialRounds } from "../rules/now.ts";
import type { Leader } from "../season.ts";
import { pictureOf } from "./data.ts";
import { Sign } from "./face.tsx";
import styles from "./squad.module.css";

export function Enemy({ board }: { readonly board: Board }) {
	const { t } = useMessages(messages);
	const { season, match, mode } = board;
	const leader = season.leaders.find(({ id }) => id === match.brief.leader);
	// The hidden core is the same leader, stronger.
	const hidden = leader && season.leaders.find((one) => one.hidden && one.name === leader.name);
	const foes = season.foes.filter(({ id }) => match.brief.foes.includes(id));
	return (
		<section aria-label={t("enemy")} className={styles.part} data-part="enemy">
			<Heading level={2} size={4}>
				{t("enemy")}
			</Heading>
			<Rounds board={board} />
			{leader === undefined ? (
				<Text className={styles.muted}>{t("noLeader")}</Text>
			) : (
				<LeaderPart leader={leader} mode={mode.id} title={leader.name} />
			)}
			{hidden === undefined || specialRounds(mode).hidden === undefined ? null : (
				<LeaderPart leader={hidden} mode={mode.id} title={t("hiddenCore", hidden.name)} />
			)}
			{foes.map((foe) => (
				<details className={styles.enemy} data-foe={foe.id} key={foe.id}>
					<summary>
						<Sign id={foe.id} kind="foe" />
						<strong>{foe.name}</strong> {foe.text}
					</summary>
					<ul>
						{foe.enemies.map((enemy) => (
							<li key={enemy.id}>
								<strong>{enemy.name}</strong> <small>{t("armour", enemy.def, enemy.res)}</small>
								{enemy.notes.map((note) => (
									<Text className={styles.lines} key={note}>
										{note}
									</Text>
								))}
							</li>
						))}
					</ul>
				</details>
			))}
		</section>
	);
}

function LeaderPart({
	leader,
	mode,
	title,
}: {
	readonly leader: Leader;
	readonly mode: string;
	readonly title: string;
}) {
	const { t, locale } = useMessages(messages);
	const life = leader.life[mode];
	const armour = leader.armour?.[mode];
	return (
		<details className={styles.enemy} data-leader={leader.id}>
			<summary>
				<img alt="" height={40} src={pictureOf("leader", leader.enemy)} width={40} />
				<strong>{title}</strong>
				<small>
					{life === undefined ? "" : `${t("leaderLife", new Intl.NumberFormat(locale).format(life))} · `}
					{armour === undefined ? t("armourListed", leader.def, leader.res) : t("armour", armour.def, armour.res)}
				</small>
			</summary>
			<ul>
				{leader.notes.map((note) => (
					<li key={note}>{note}</li>
				))}
			</ul>
		</details>
	);
}

function Rounds({ board: { mode, match } }: { readonly board: Board }) {
	const { t } = useMessages(messages);
	const now = roundOf(match) ?? 0;
	const { cards, leader, hidden } = specialRounds(mode);
	const next = cards.find((round) => round > now);
	return (
		<Text>
			{[
				cards.length === 0 ? "" : t("cardRounds", cards.join("、")),
				leader === undefined ? "" : t("leaderRound", leader),
				hidden === undefined ? "" : t("hiddenRound", hidden),
			]
				.filter((part) => part !== "")
				.join(" · ")}
			{now > 0 && next !== undefined ? <strong> {t("nextCards", next - now)}</strong> : null}
		</Text>
	);
}

// The matches played before, to go through them again: a list of them, and each one round by round. It takes the place
// of the match on the page, and needs none.
import { Button, Heading, Text } from "@earendil-works/elanor-react";
import type { PersonId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { Fragment, useMemo, useState } from "react";
import type { Game, Round } from "../contract.ts";
import { messages } from "../messages.ts";
import type { Season } from "../season.ts";
import type { PlaceRoute } from "./place.ts";
import {
	layersGained,
	type NameOf,
	namesOf,
	Players,
	type Records,
	RoundSteps,
	twoDigits,
	usePlayer,
	useRounds,
} from "./record.tsx";
import styles from "./squad.module.css";

function dateOf(at: number): string {
	const date = new Date(at);
	const year = date.getFullYear() === new Date().getFullYear() ? "" : `${date.getFullYear()}/`;
	return `${year}${date.getMonth() + 1}/${date.getDate()} ${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
}

interface Props {
	readonly records: Records;
	readonly season: Season | undefined;
	/** The match being played, and who looks. */
	readonly current: string | undefined;
	readonly me: PersonId | undefined;
	readonly route: PlaceRoute;
}
export function Review({ records, season, current, me, route }: Props) {
	const { t } = useMessages(messages);
	const { games } = records.data;
	const { value: place, go } = route;
	const game = place.kind === "played" ? games.find(({ match }) => match === place.match) : undefined;
	const titleOf = ({ mode, leader, alone }: Game) =>
		[mode?.name ?? (alone ? t("alone") : t("app")), leader?.name ?? ""].filter((part) => part !== "").join(" · ");
	return (
		<section aria-label={t("review")} className={styles.part} data-review={game?.match ?? "list"}>
			<div className={styles.head}>
				<Heading level={2} size={3}>
					{game === undefined ? t("review") : titleOf(game)}
				</Heading>
				<div className={styles.actions}>
					{game === undefined ? null : (
						<Button hierarchy="secondary" onClick={() => go({ kind: "before" })}>
							{t("reviewList")}
						</Button>
					)}
					<Button hierarchy="tertiary" onClick={() => go({ kind: "match" })}>
						{t("reviewClose")}
					</Button>
				</div>
			</div>
			{game !== undefined ? (
				<Played game={game} key={game.match} me={me} records={records} season={season} />
			) : games.length === 0 ? (
				<Text>{t("recordNone")}</Text>
			) : (
				<ul className={styles.games}>
					{games.map((one) => {
						const own = one.people.find(({ person }) => person === me) ?? one.people[0];
						return (
							<li key={one.match}>
								<button
									className={styles.game}
									onClick={() => go({ kind: "played", match: one.match })}
									type="button"
								>
									<strong>{titleOf(one)}</strong>
									<span>
										{[
											one.match === current ? t("recordNow") : dateOf(one.at),
											t("cameTo", own?.round ?? one.rounds),
											own?.life == null ? "" : t("lifeAtLast", own.life),
											one.people.map(({ name }) => name).join("、"),
										]
											.filter((part) => part !== "")
											.join(" · ")}
									</span>
								</button>
							</li>
						);
					})}
				</ul>
			)}
		</section>
	);
}

/** One match: what it left out, its rounds side by side, how it ended, and each round's steps. */
function Played({ game, records, season, me }: Pick<Props, "records" | "season" | "me"> & { readonly game: Game }) {
	const { t } = useMessages(messages);
	const { kept, error } = useRounds(records, game);
	const { player, choose } = usePlayer(game, me);
	const nameOf = useMemo(() => namesOf(season, kept), [season, kept]);
	const rounds = kept?.players.find((one) => one.person === player?.person)?.rounds ?? [];
	const last = rounds.at(-1);
	// A match from before there were records.
	const isLastOnly = rounds.length === 1 && last!.round > 1 && last!.steps.length === 0 && last!.battle === null;
	const minutes = player === undefined ? 0 : Math.round((player.until - game.at) / 60_000);
	const named = (ids: readonly string[]) => ids.map(nameOf).join("、");
	return (
		<>
			<Text>
				{[
					dateOf(game.at),
					player === undefined ? "" : t("cameTo", player.round),
					player?.life == null ? "" : t("lifeAtLast", player.life),
					minutes > 0 ? t("tookMinutes", minutes) : "",
				]
					.filter((part) => part !== "")
					.join(" · ")}
			</Text>
			{game.off.length === 0 ? null : <Text className={styles.muted}>{t("leftOut", named(game.off))}</Text>}
			{game.foes.length === 0 ? null : <Text className={styles.muted}>{t("trainedFoes", named(game.foes))}</Text>}
			<Players game={game} onChoose={choose} player={player?.person} />
			<ErrorLine text={error} />
			{kept === undefined ? <Text role="status">{t("loading")}</Text> : null}
			{isLastOnly ? <Text>{t("lastOnly")}</Text> : null}
			{last === undefined ? null : <End last={last} nameOf={nameOf} rounds={rounds} />}
			{isLastOnly || rounds.length === 0 ? null : (
				<Rounds key={player?.person} match={game.match} nameOf={nameOf} rounds={rounds} />
			)}
			<Text className={styles.muted}>
				{t("recordGaps")}
				{game.alone ? "" : ` ${t("recordTeamLife")}`}
			</Text>
		</>
	);
}

const COLUMNS = ["colRound", "colLife", "colFunds", "colLevel", "colEnemies", "colLayers"] as const;
interface RoundsProps {
	readonly match: string;
	readonly rounds: readonly Round[];
	readonly nameOf: NameOf;
}
/** The rounds side by side; each opens to its steps. */
function Rounds({ match, rounds, nameOf }: RoundsProps) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
	const isAll = rounds.every(({ round }) => open.has(round));
	const press = (round: number) => {
		const next = new Set(open);
		if (!next.delete(round)) next.add(round);
		setOpen(next);
	};
	const lifeOf = ({ first, last }: Round) =>
		first.life === null
			? ""
			: last.life === null || last.life === first.life
				? first.life
				: `${first.life} → ${last.life}`;
	const layersOf = (round: Round) => {
		const sum = layersGained(round);
		return sum === 0 ? "" : `${sum > 0 ? "+" : "−"}${Math.abs(sum)}`;
	};
	const foesOf = ({ battle }: Round) =>
		[
			battle?.down == null || battle.of === null ? "" : `${battle.down}/${battle.of}`,
			battle?.leader == null ? "" : t("leaderLeft", battle.leader),
		]
			.filter((part) => part !== "")
			.join(" · ");
	return (
		<>
			<div className={styles.head}>
				<Heading level={3} size={4}>
					{t("byRound")}
				</Heading>
				<Button
					hierarchy="tertiary"
					onClick={() => setOpen(new Set(isAll ? [] : rounds.map(({ round }) => round)))}
				>
					{t(isAll ? "closeAll" : "openAll")}
				</Button>
			</div>
			<div className={styles.tableBox}>
				<table className={styles.table} data-record={match}>
					<thead>
						<tr>
							{COLUMNS.map((column) => (
								<th key={column} scope="col">
									{t(column)}
								</th>
							))}
						</tr>
					</thead>
					<tbody>
						{rounds.map((round) => {
							const isOpen = open.has(round.round);
							return (
								<Fragment key={round.round}>
									{/* The whole row can be pressed; for the keyboard it has its button. */}
									<tr data-open={isOpen} data-row={round.round} onClick={() => press(round.round)}>
										<th scope="row">
											<button aria-expanded={isOpen} type="button">
												{round.round}
											</button>
										</th>
										<td>{lifeOf(round)}</td>
										<td>{round.first.funds ?? ""}</td>
										<td>{round.last.level ?? ""}</td>
										<td>{foesOf(round)}</td>
										<td>{layersOf(round)}</td>
									</tr>
									{isOpen ? (
										<tr data-round={round.round}>
											<td colSpan={COLUMNS.length}>
												<RoundSteps nameOf={nameOf} round={round} />
											</td>
										</tr>
									) : null}
								</Fragment>
							);
						})}
					</tbody>
				</table>
			</div>
		</>
	);
}

/** What the player had when they were last seen. */
function End({
	last,
	rounds,
	nameOf,
}: {
	readonly last: Round;
	readonly rounds: readonly Round[];
	readonly nameOf: NameOf;
}) {
	const { t } = useMessages(messages);
	const bonds = last.last.bonds
		.filter(({ active, count }) => active || (count ?? 0) > 0)
		.toSorted((a, b) => Number(b.active) - Number(a.active) || (b.count ?? 0) - (a.count ?? 0))
		.map(
			({ bond, active, count }) =>
				`${nameOf(bond)}${count === null ? "" : ` ${count}`}${active ? "" : t("notActive")}`,
		);
	const hand = last.hand.map(({ operator, count }) => `${nameOf(operator)}${count > 1 ? ` ×${count}` : ""}`);
	const board = rounds.findLast((round) => round.board !== null && round.board.field.length > 0);
	const field =
		board?.board?.field.map(({ operator }) => (operator === null ? t("stranger") : nameOf(operator))) ?? [];
	return (
		<div data-end="">
			<Heading level={3} size={4}>
				{t("atLast")}
			</Heading>
			{bonds.length === 0 ? null : <Text>{t("lastBonds", bonds.join("、"))}</Text>}
			{hand.length === 0 ? null : <Text>{t("lastHand", hand.join("、"))}</Text>}
			{field.length === 0 ? null : <Text>{t("lastBoard", board!.round, field.join("、"))}</Text>}
		</div>
	);
}

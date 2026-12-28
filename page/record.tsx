// The record of a match, round by round: what the player bought, how their layers and their life changed, and how each
// battle went. Here of the match just played; of all those before in `review.tsx`.
import { Heading, Text } from "@earendil-works/elanor-react";
import type { PersonId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useRef, useState } from "react";
import { type Game, type Remembered, type Round, type SquadId, SquadRecords, type Step } from "../contract.ts";
import { messages } from "../messages.ts";
import type { Season } from "../season.ts";
import styles from "./squad.module.css";

const RECORDS_READ = ["games"] as const;
export function useRecords(workspace: WorkspaceId, squad: SquadId) {
	const found = useHeld(SquadRecords, { workspace, squad }, RECORDS_READ);
	return found.kind === "ready" ? found.held : undefined;
}
export type Records = NonNullable<ReturnType<typeof useRecords>>;

/** In a battle something is added every second or so: it is fetched this often. */
const AGAIN_MS = 1_500;

/** The rounds of a match, fetched anew as it grows. */
export function useRounds(records: Records, game: Game | undefined) {
	const { overlap, error } = useAction(records);
	const [found, setFound] = useState<{ readonly match: string; readonly kept: Remembered }>();
	const askedAt = useRef(0);
	const latest = useRef(overlap);
	useEffect(() => {
		latest.current = overlap;
	});
	const match = game?.match;
	const version = game?.version;
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new version is why it is fetched again.
	useEffect(() => {
		if (match === undefined) return;
		let isCurrent = true;
		const wait = Math.max(0, askedAt.current + AGAIN_MS - performance.now());
		const timer = setTimeout(() => {
			askedAt.current = performance.now();
			void latest.current(async (ctx) => {
				const kept = await records.plain.rounds({ match }, ctx);
				if (isCurrent) setFound({ match, kept });
			});
		}, wait);
		return () => {
			isCurrent = false;
			clearTimeout(timer);
		};
	}, [records, match, version]);
	return { kept: found?.match === match ? found?.kept : undefined, error };
}

export const twoDigits = (value: number) => String(value).padStart(2, "0");
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${twoDigits(Math.floor(seconds % 60))}`;

/** What the game calls something: as the season on the page has it, else as the match's own had it. */
export type NameOf = (id: string) => string;
export function namesOf(season: Season | undefined, kept: Remembered | undefined): NameOf {
	const names = new Map(kept?.names.map(({ id, name }) => [id, name]));
	for (const all of [season?.operators, season?.bonds, season?.leaders, season?.foes, season?.modes])
		for (const { id, name } of all ?? []) names.set(id, name);
	return (id) => names.get(id) ?? id;
}

/** Which of a match's players is read about: who was chosen, else who reads, else the first. */
export function usePlayer(game: Game | undefined, me: PersonId | undefined) {
	const [whose, setWhose] = useState<PersonId>();
	const people = game?.people ?? [];
	const player = [whose, me].map((id) => people.find(({ person }) => person === id)).find((one) => one !== undefined);
	return { player: player ?? people[0], choose: setWhose };
}
interface PlayersProps {
	readonly game: Game;
	readonly player: PersonId | undefined;
	onChoose(person: PersonId): void;
}
export function Players({ game: { people }, player, onChoose }: PlayersProps) {
	const { t } = useMessages(messages);
	return people.length < 2 ? null : (
		<fieldset className={styles.chips}>
			<legend className={styles.hidden}>{t("recordWhose")}</legend>
			{people.map(({ person, name }) => (
				<button
					aria-pressed={person === player}
					className={styles.chip}
					key={person}
					onClick={() => onChoose(person)}
					type="button"
				>
					{name}
				</button>
			))}
		</fieldset>
	);
}

interface Props {
	readonly records: Records;
	readonly season: Season;
	/** The match on the page, and who looks at it. */
	readonly current: string | undefined;
	readonly me: PersonId | undefined;
}
/** The match on the page, the newest round first. */
export function RecordPart({ records, season, current, me }: Props) {
	const { t } = useMessages(messages);
	const game = records.data.games.find(({ match }) => match === current);
	const { kept, error } = useRounds(records, game);
	const { player, choose } = usePlayer(game, me);
	const nameOf = useMemo(() => namesOf(season, kept), [season, kept]);
	const rounds = kept?.players.find((one) => one.person === player?.person)?.rounds ?? [];
	return (
		<section aria-label={t("record")} className={styles.part} data-part="record">
			<Heading level={2} size={4}>
				{t("record")}
			</Heading>
			{game === undefined ? (
				<Text className={styles.muted}>{t("recordNone")}</Text>
			) : (
				<>
					<Players game={game} onChoose={choose} player={player?.person} />
					<ErrorLine text={error} />
					<ol className={styles.rounds} data-record={game.match}>
						{rounds.toReversed().map((round, i) => (
							<RoundRow isOpen={i === 0} key={round.round} nameOf={nameOf} round={round} />
						))}
					</ol>
					<Text className={styles.muted}>
						{t("recordGaps")}
						{game.alone ? "" : ` ${t("recordTeamLife")}`}
					</Text>
				</>
			)}
		</section>
	);
}

export const layersGained = ({ steps }: Round): number =>
	steps.reduce((sum, step) => sum + (step.kind === "layers" ? step.to - step.from : 0), 0);

/** What a round came to, in a few words. */
function useRoundFacts(): (round: Round) => string {
	const { t } = useMessages(messages);
	return (round) => {
		const { first, last, battle } = round;
		const layers = layersGained(round);
		return [
			first.life === null
				? ""
				: last.life === null || last.life === first.life
					? t("life", first.life)
					: t("lifeStep", first.life, last.life),
			battle?.down == null || battle.of === null ? "" : t("enemiesOf", battle.down, battle.of),
			battle?.leader == null ? "" : t("leaderLeft", battle.leader),
			layers === 0 ? "" : t("layersSum", layers),
		]
			.filter((part) => part !== "")
			.join(" · ");
	};
}

interface RoundProps {
	readonly round: Round;
	readonly nameOf: NameOf;
}
function RoundRow({ round, nameOf, isOpen }: RoundProps & { readonly isOpen: boolean }) {
	const { t } = useMessages(messages);
	const factsOf = useRoundFacts();
	return (
		<li data-round={round.round}>
			<details open={isOpen}>
				<summary>
					<strong>{t("round", round.round)}</strong> <span className={styles.muted}>{factsOf(round)}</span>
				</summary>
				<RoundSteps nameOf={nameOf} round={round} />
			</details>
		</li>
	);
}

/** What happened in a round, one after another. */
export function RoundSteps({ round, nameOf }: RoundProps) {
	const { t } = useMessages(messages);
	const { steps, board, battle } = round;
	const textOf = (step: Step): string => {
		switch (step.kind) {
			case "got":
				return t("gotStep", nameOf(step.operator), step.by, step.has, step.how);
			case "gone":
				return t("goneStep", nameOf(step.operator), step.by, step.has);
			case "refresh":
				return t("refreshStep", step.cost);
			case "level":
				return t("levelStep", step.to);
			case "layers":
				return t("layersStep", nameOf(step.bond), step.from, step.to);
			case "active":
				return t(step.on ? "turnedOn" : "turnedOff", nameOf(step.bond));
			case "life":
				return t("lifeStep", step.from, step.to);
			case "leader":
				return t("leaderLeft", step.left);
		}
	};
	const partOf = (when: Step["when"], title: string) => {
		const own = steps.filter((step) => step.when === when);
		return own.length === 0 ? null : (
			<div data-when={when}>
				<strong>{title}</strong>
				<ul className={styles.steps}>
					{own.map((step, i) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: steps are only added at the end.
						<li data-step={step.kind} key={i}>
							{when === "after" ? null : (
								<time className={styles.muted}>{clock(step.sec ?? (step.at - round.at) / 1000)}</time>
							)}
							{textOf(step)}
						</li>
					))}
				</ul>
			</div>
		);
	};
	const field = board?.field ?? [];
	const known = field.flatMap(({ operator }) => (operator === null ? [] : [nameOf(operator)]));
	const strangers = field.length - known.length;
	const names = [...known, ...(strangers > 0 ? [t("stoodUnknown", strangers)] : [])];
	return (
		<>
			{steps.length === 0 && names.length === 0 && battle === null ? (
				<Text className={styles.muted}>{t("noSteps")}</Text>
			) : null}
			{partOf("rest", t("inRest"))}
			{names.length === 0 ? null : <Text>{t("stood", names.join("、"))}</Text>}
			{partOf("battle", t("inBattle", clock(battle?.seconds ?? 0)))}
			{partOf("after", t("inAfter"))}
		</>
	);
}

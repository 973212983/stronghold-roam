// The squad in this match: each one's round, life, layers and hand, and what their layers come to together. All of it
// comes from their screens by itself; a player without a page here is simply not in it.
import { Heading, Text } from "@earendil-works/elanor-react";
import { ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import type { Seat } from "../contract.ts";
import { messages } from "../messages.ts";
import type { Board } from "../rules/board.ts";
import { together } from "../rules/gain.ts";
import { isOld, minutesSince, unseenOf } from "../rules/held.ts";
import { HIDDEN_LAYERS, layersOf, specialRounds } from "../rules/now.ts";
import type { Operator } from "../season.ts";
import { type Calculator, Damage } from "./damage.tsx";
import { Face, Sign } from "./face.tsx";
import { Notes } from "./notes.tsx";
import type { Play } from "./props.ts";
import styles from "./squad.module.css";
import { Stands } from "./stands.tsx";

interface Props {
	readonly board: Board;
	/** What works out the damage; none for who only looks on. */
	readonly calculator: Calculator | undefined;
	readonly play: Play | undefined;
	/** The time now, and whether the person's own screen is read. */
	readonly now: number;
	readonly isRead: boolean;
	onOpen(operator: string): void;
	/** Opens a bond, at a player's layers. */
	onBond(bond: string, seat: Seat): void;
}
export function Team({ board, ...rest }: Props) {
	const { t } = useMessages(messages);
	const { match, mine, mode } = board;
	const own = mine && board.expected.get(mine.person);
	const hasHidden = specialRounds(mode).hidden !== undefined;
	return (
		<section aria-label={t("team")} className={styles.part} data-part="team">
			<Heading level={2} size={4}>
				{t("team")}
			</Heading>
			{hasHidden ? <Layers board={board} /> : null}
			<ul className={styles.seats}>
				{match.seats
					.toSorted((a, b) => Number(b === mine) - Number(a === mine))
					.map((seat) => (
						<SeatRow board={board} isMe={seat === mine} key={seat.person} seat={seat} {...rest} />
					))}
			</ul>
			<Notes
				lines={[
					hasHidden ? t("hiddenSource") : "",
					own === undefined ? "" : t(own.unknown === undefined ? "gainNote" : "gainPlaced"),
					own === undefined || own.open.length === 0 ? "" : t("gainOpen"),
					(own?.unknown ?? 0) === 0 ? "" : t("unknown"),
					mine === undefined || mine.hand.length === 0 ? "" : t("handNote"),
				]}
			/>
		</section>
	);
}

/** How far the squad's active layers are towards the hidden core. */
function Layers({ board: { match, expected } }: { readonly board: Board }) {
	const { t } = useMessages(messages);
	const sum = match.seats.reduce((all, { now }) => all + layersOf(now), 0);
	const goal = match.brief.alone ? HIDDEN_LAYERS.alone : HIDDEN_LAYERS.together;
	const read = match.seats.filter(({ now }) => now !== null).length;
	const more = together([...expected.values()]);
	return (
		<div className={styles.layers} data-layers={sum}>
			<Text>
				{t("squadLayers", sum, goal)}
				{match.brief.alone || read === 4 ? null : <span className={styles.muted}> {t("ofPlayers", read)}</span>}
			</Text>
			{more.most === 0 ? null : <Text data-gain="squad">{t("roundGain", t("gain", more.least, more.most))}</Text>}
			<meter aria-label={t("squadLayers", sum, goal)} max={goal} min={0} value={Math.min(sum, goal)} />
		</div>
	);
}

interface SeatProps extends Props {
	readonly seat: Seat;
	readonly isMe: boolean;
}
function SeatRow({ board, calculator, play, seat, isMe, now: time, isRead, onOpen, onBond }: SeatProps) {
	const { t } = useMessages(messages);
	const { now } = seat;
	// Of the person's own the shop above tells it.
	const isBehind = !isMe && now !== null && isOld(seat.at, time);
	const facts = [
		now?.round == null ? "" : t("round", now.round),
		now?.level == null ? "" : t("level", now.level),
		now?.life == null ? "" : t("life", now.life),
		isBehind ? t("updated", minutesSince(seat.at, time)) : "",
	].filter((part) => part !== "");
	const bonds = now?.bonds.filter(({ active, count }) => active || (count ?? 0) > 0) ?? [];
	const expected = board.expected.get(seat.person);
	const gainOf = (bond: string) => {
		const gain = expected?.bonds.get(bond);
		return gain === undefined ? null : <small>{t("gain", gain.least, gain.most)}</small>;
	};
	const unknown = expected?.unknown ?? 0;
	const uncounted = [...(expected?.open ?? []), ...(unknown > 0 ? [t("stoodUnknown", unknown)] : [])];
	const hand = heldOf(board, seat);
	return (
		<li className={styles.seat} data-old={isBehind} data-seat={seat.name}>
			<div className={styles.head}>
				<strong>
					{seat.name}
					{isMe ? ` ${t("isYou")}` : ""}
				</strong>
				<span className={styles.muted}>{facts.length === 0 ? t("noScreen") : facts.join(" · ")}</span>
			</div>
			{bonds.length === 0 ? null : (
				<ul className={styles.strip}>
					{bonds.map(({ bond, active, count }) => (
						<li data-active={active} key={bond}>
							<button data-strip={bond} onClick={() => onBond(bond, seat)} type="button">
								<Sign id={bond} />
								{board.bonds.get(bond)?.name ?? bond}
								{count === null ? null : <b>{count}</b>}
								{gainOf(bond)}
							</button>
						</li>
					))}
				</ul>
			)}
			{expected === undefined ? null : (
				<div data-gain="seat">
					{/* Of one bond alone it stands beside that bond already. */}
					{expected.most === 0 || expected.bonds.size < 2 ? null : (
						<Text>{t("roundGain", t("gain", expected.least, expected.most))}</Text>
					)}
					{isMe && uncounted.length > 0 ? (
						<Text className={styles.muted}>{t("notCounted", uncounted.join("、"))}</Text>
					) : null}
				</div>
			)}
			{isMe ? <Stands board={board} onOpen={onOpen} /> : null}
			{hand.length === 0 ? null : (
				<ul className={styles.hand}>
					{hand.map(({ operator, count }) => (
						<li key={operator.id}>
							<button
								aria-label={t("copies", operator.name, count)}
								className={styles.held}
								onClick={() => onOpen(operator.id)}
								type="button"
							>
								<Face operator={operator} size={36} />
								{count > 1 ? <b>{count}</b> : null}
							</button>
						</li>
					))}
				</ul>
			)}
			{isMe && isRead && play !== undefined ? <Unseen board={board} play={play} /> : null}
			{isMe && calculator !== undefined ? <Damage board={board} calculator={calculator} onOpen={onOpen} /> : null}
		</li>
	);
}

interface Held {
	readonly operator: Operator;
	readonly count: number;
}
const heldOf = (board: Board, seat: Seat): Held[] =>
	seat.hand
		.flatMap(({ operator: id, count }) => {
			const operator = board.operators.get(id);
			return operator === undefined ? [] : [{ operator, count }];
		})
		.toSorted((a, b) => b.operator.tier - a.operator.tier || b.count - a.count);

/** A card that was just bought is noted a moment before it is seen beside the board. */
const STILL_MS = 4_000;
/** Whom the person holds by what was noted, though their screen shows none: one press takes them off. */
function Unseen({ board, play }: { readonly board: Board; readonly play: Play }) {
	const { t } = useMessages(messages);
	const action = useAction(play);
	const key = unseenOf(board).join();
	const [still, setStill] = useState("");
	useEffect(() => {
		if (key === "") return setStill("");
		const timer = setTimeout(() => setStill(key), STILL_MS);
		return () => clearTimeout(timer);
	}, [key]);
	// Whoever is seen again meanwhile isn't asked about.
	const asked = new Set(key.split(",").filter((id) => still.split(",").includes(id)));
	const unseen =
		board.mine === undefined ? [] : heldOf(board, board.mine).filter(({ operator: { id } }) => asked.has(id));
	return (
		<>
			{unseen.length === 0 ? null : (
				<div className={styles.unseen} data-unseen="">
					<Text>{t("unseen")}</Text>
					<div className={styles.chips}>
						{unseen.map(({ operator, count }) => (
							<button
								aria-label={t("takeOff", operator.name, count)}
								className={styles.chip}
								disabled={action.pending}
								key={operator.id}
								onClick={() =>
									void action.run((ctx) =>
										play.hold(
											{ match: board.match.id, changes: [{ operator: operator.id, by: -count }] },
											ctx,
										),
									)
								}
								type="button"
							>
								{`${operator.name} −${count}`}
							</button>
						))}
					</div>
				</div>
			)}
			<ErrorLine text={action.error} />
		</>
	);
}

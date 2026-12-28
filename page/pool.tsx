// The shared pool: how many copies of whom are left for the four, by bond or by tier. And one operator whole, opened
// from anywhere on the page.
import { Button, Heading, Text } from "@earendil-works/elanor-react";
import { ErrorLine, SheetFrame, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "../messages.ts";
import { type Board, holdersOf, NUMERALS } from "../rules/board.ts";
import { chanceOf, copiesOf, leftOf } from "../rules/pool.ts";
import type { Operator } from "../season.ts";
import { Face, Sign } from "./face.tsx";
import type { Play } from "./props.ts";
import styles from "./squad.module.css";

const TIERS = [1, 2, 3, 4, 5, 6] as const;

interface Props {
	readonly board: Board;
	/** The bond looked at: its operators, whatever else was chosen. */
	readonly bond: string | undefined;
	onBond(bond: string | undefined): void;
	onOpen(operator: string): void;
}
export function PoolPart({ board, bond, onBond, onOpen }: Props) {
	const { t } = useMessages(messages);
	const [tier, setTier] = useState<number | "held">("held");
	const { field, pool } = board;
	const isHeld = bond === undefined && tier === "held";
	const shown = field.operators.filter((operator) =>
		bond !== undefined
			? operator.bonds.includes(bond)
			: tier === "held"
				? pool.held.has(operator.id)
				: operator.tier === tier,
	);
	const choose = (next: number | "held") => {
		setTier(next);
		onBond(undefined);
	};
	return (
		<section aria-label={t("pool")} className={styles.part} data-part="pool">
			<Heading level={2} size={4}>
				{t("pool")}
			</Heading>
			<fieldset className={styles.chips}>
				<legend className={styles.hidden}>{t("pool")}</legend>
				<button aria-pressed={isHeld} className={styles.chip} onClick={() => choose("held")} type="button">
					{t("heldOnly")}
				</button>
				{TIERS.map((one) => (
					<button
						aria-label={t("tier", one)}
						aria-pressed={bond === undefined && tier === one}
						className={styles.chip}
						key={one}
						onClick={() => choose(one)}
						type="button"
					>
						{NUMERALS[one]}
					</button>
				))}
				{bond === undefined ? null : (
					<button aria-pressed className={styles.chip} onClick={() => onBond(undefined)} type="button">
						{board.bonds.get(bond)?.name}
					</button>
				)}
			</fieldset>
			{shown.length === 0 ? (
				<Text className={styles.muted}>{isHeld ? t("nobodyHolds") : t("noneIn")}</Text>
			) : (
				<PoolRows board={board} onOpen={onOpen} operators={shown} />
			)}
		</section>
	);
}

interface RowsProps {
	readonly board: Board;
	readonly operators: readonly Operator[];
	onOpen(operator: string): void;
}
/** Operators by their tier, with what is left of each and who holds them. */
export function PoolRows({ board, operators, onOpen }: RowsProps) {
	return (
		<ul className={styles.pool}>
			{operators
				.toSorted((a, b) => a.tier - b.tier)
				.map((operator) => (
					<PoolRow board={board} key={operator.id} onOpen={onOpen} operator={operator} />
				))}
		</ul>
	);
}

function PoolRow({
	board,
	operator,
	onOpen,
}: {
	readonly board: Board;
	readonly operator: Operator;
	onOpen(operator: string): void;
}) {
	const { t } = useMessages(messages);
	const left = leftOf(board.pool, operator);
	const holders = holdersOf(board, operator.id);
	return (
		<li>
			<button className={styles.row} data-pool={operator.id} onClick={() => onOpen(operator.id)} type="button">
				<Face operator={operator} size={36} />
				<span>
					<span className={styles.name}>
						{operator.name} <small>{NUMERALS[operator.tier]}</small>
					</span>{" "}
					{holders.length === 0
						? null
						: holders.map(({ seat, count }) => <small key={seat.person}>{` ${seat.name} ${count} `}</small>)}
				</span>
				<span className={styles.count} data-few={left <= 3}>
					{t("left", left, copiesOf(operator.tier, board.pool.together))}
				</span>
			</button>
		</li>
	);
}

interface SheetProps {
	readonly board: Board;
	readonly operator: Operator;
	readonly play: Play | undefined;
	onClose(): void;
	onBond(bond: string): void;
}
export function OperatorSheet({ board, operator, play, onClose, onBond }: SheetProps) {
	const { t } = useMessages(messages);
	const { mine, mode, pool, hands } = board;
	const level = mine?.now?.level ?? undefined;
	const slots = level === undefined ? undefined : mode.shop[level - 1]?.operators;
	const isDrawn = board.field.operators.includes(operator);
	const left = leftOf(pool, operator);
	const own = mine === undefined ? 0 : (hands.get(mine.person)?.get(operator.id) ?? 0);
	return (
		<SheetFrame onClose={onClose} title={operator.name}>
			<div className={styles.sheet} data-operator={operator.id}>
				<div className={styles.head}>
					<Face operator={operator} size={64} />
					<div>
						<Text>
							{[
								t("tier", operator.tier),
								t("price", operator.price),
								operator.job,
								operator.ground ? t("ground") : t("high"),
							].join(" · ")}
						</Text>
						<div className={styles.chips}>
							{operator.bonds.map((id) => (
								<button className={styles.chip} key={id} onClick={() => onBond(id)} type="button">
									<Sign id={id} />
									{board.bonds.get(id)?.name ?? id}
								</button>
							))}
						</div>
					</div>
				</div>
				{operator.trait === "" ? null : <Text className={styles.lines}>{operator.trait}</Text>}
				{operator.elite === "" || operator.elite === operator.trait ? null : (
					<Text className={styles.lines}>
						<strong>{t("elite")}</strong> {operator.elite}
					</Text>
				)}
				{operator.own ? (
					<Text>{t("ownNote")}</Text>
				) : !isDrawn ? (
					<Text>{t("notIn")}</Text>
				) : (
					<Text>
						{t("left", left, copiesOf(operator.tier, pool.together))}
						{level === undefined || slots === undefined
							? ""
							: operator.tier > level
								? ` · ${t("needsLevel", operator.tier)}`
								: ` · ${t("chance", chanceOf(pool, new Set([operator.id]), level, slots) * 100, level)}`}
					</Text>
				)}
				{holdersOf(board, operator.id).map(({ seat, count }) => (
					<Text key={seat.person}>{t("holds", seat.name, count)}</Text>
				))}
				{mine === undefined || play === undefined ? null : (
					<Copies match={board.match.id} operator={operator} own={own} play={play} />
				)}
			</div>
		</SheetFrame>
	);
}

/** The person's own copies put right: something was sold, or taken where the screen didn't tell. */
function Copies({
	match,
	operator,
	own,
	play,
}: {
	readonly match: string;
	readonly operator: Operator;
	readonly own: number;
	readonly play: Play;
}) {
	const { t } = useMessages(messages);
	const action = useAction(play);
	const change = (by: number) =>
		void action.run((ctx) => play.hold({ match, changes: [{ operator: operator.id, by }] }, ctx));
	return (
		<div className={styles.actions}>
			<Text>{t("yours", own)}</Text>
			<Button aria-label={t("oneLess")} disabled={own === 0} hierarchy="secondary" onClick={() => change(-1)}>
				−
			</Button>
			<Button aria-label={t("oneMore")} hierarchy="secondary" onClick={() => change(1)}>
				+
			</Button>
			<Button disabled={own === 0} hierarchy="tertiary" onClick={() => change(-own)}>
				{t("sold")}
			</Button>
			<ErrorLine text={action.error} />
		</div>
	);
}

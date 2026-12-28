// The match's bonds: what is in it, what was left out, and what the one looked at does. A tap looks at a bond; one that
// was read wrongly is put right there.
import { Button, Heading, Text } from "@earendil-works/elanor-react";
import { ErrorLine, SheetFrame, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { Seat } from "../contract.ts";
import { messages } from "../messages.ts";
import { type Board, effectAt } from "../rules/board.ts";
import { bondsOf } from "../rules/field.ts";
import type { Bond } from "../season.ts";
import { Sign } from "./face.tsx";
import { PoolRows } from "./pool.tsx";
import type { Play } from "./props.ts";
import styles from "./squad.module.css";

interface ChipsProps {
	readonly bonds: readonly Bond[];
	readonly off: readonly string[];
	readonly chosen?: string | undefined;
	onPress(bond: Bond): void;
	readonly label: string;
}
export function BondChips({ bonds, off, chosen, onPress, label }: ChipsProps) {
	const { t } = useMessages(messages);
	return (
		<fieldset className={styles.chips}>
			<legend>{label}</legend>
			{bonds.map((bond) => {
				const isOff = off.includes(bond.id);
				return (
					<button
						aria-pressed={chosen === undefined ? isOff : chosen === bond.id}
						className={styles.chip}
						data-bond={bond.id}
						data-off={isOff}
						key={bond.id}
						onClick={() => onPress(bond)}
						type="button"
					>
						<Sign id={bond.id} />
						{isOff ? <s>{bond.name}</s> : bond.name}
						{isOff ? <span className={styles.hidden}>{t("isOff")}</span> : null}
					</button>
				);
			})}
		</fieldset>
	);
}

interface Props {
	readonly board: Board;
	readonly play: Play | undefined;
	readonly chosen: string | undefined;
	onChoose(bond: string | undefined): void;
}
export function Bonds({ board, play, chosen, onChoose }: Props) {
	const { t } = useMessages(messages);
	const { season, mode, match } = board;
	const { off } = match.brief;
	const shown = bondsOf(season, mode);
	const bond = chosen === undefined ? undefined : board.bonds.get(chosen);
	const press = ({ id }: Bond) => onChoose(id === chosen ? undefined : id);
	const cores = shown.filter(({ core }) => core);
	const others = shown.filter(({ core }) => !core);
	return (
		<section aria-label={t("bonds")} className={styles.part} data-part="bonds">
			<Heading level={2} size={4}>
				{t("bonds")}
			</Heading>
			<BondChips bonds={cores} chosen={chosen ?? ""} label={t("cores")} off={off} onPress={press} />
			<BondChips bonds={others} chosen={chosen ?? ""} label={t("others")} off={off} onPress={press} />
			{bond === undefined ? null : <BondDetail board={board} bond={bond} play={play} seat={board.mine} />}
		</section>
	);
}

interface DetailProps {
	readonly board: Board;
	readonly bond: Bond;
	readonly play: Play | undefined;
	/** Whose layers its numbers go by; nobody's where they play nothing. */
	readonly seat: Seat | undefined;
}
function BondDetail({ board, bond, play, seat }: DetailProps) {
	const { t } = useMessages(messages);
	const action = useAction(play);
	const isOff = board.match.brief.off.includes(bond.id);
	const layers = seat?.now?.bonds.find((one) => one.bond === bond.id)?.count ?? 0;
	const gain = seat && board.expected.get(seat.person)?.bonds.get(bond.id);
	return (
		<div className={styles.detail} data-bond-detail={bond.id}>
			<div className={styles.head}>
				<strong>{bond.name}</strong>
				<span className={styles.muted}>
					{[
						t("steps", bond.steps.join(" / ")),
						bond.layerSteps.length === 0 ? "" : t("layerSteps", bond.layerSteps.join(" / ")),
					]
						.filter((part) => part !== "")
						.join(" · ")}
				</span>
			</div>
			<Text className={styles.lines}>{effectAt(bond, layers)}</Text>
			{bond.grows.some(({ perLayer }) => perLayer !== 0) ? (
				<Text className={styles.muted}>
					{seat === undefined || seat === board.mine ? t("atLayers", layers) : t("atLayersOf", seat.name, layers)}
				</Text>
			) : null}
			{gain === undefined ? null : (
				<Text data-gain="bond">
					{t("roundGain", t("gain", gain.least, gain.most))}
					<span className={styles.muted}>
						{" "}
						{gain.from.map(({ name, least, most }) => `${name} ${t("gain", least, most)}`).join("、")}
					</span>
				</Text>
			)}
			{play === undefined ? null : (
				<div className={styles.actions}>
					<Button
						density="compact"
						hierarchy="tertiary"
						onClick={() =>
							void action.run((ctx) => play.setBond({ match: board.match.id, bond: bond.id, off: !isOff }, ctx))
						}
						pending={action.pending}
					>
						{isOff ? t("putIn") : t("putOff")}
					</Button>
					<ErrorLine text={action.error} />
				</div>
			)}
		</div>
	);
}

interface SheetProps extends DetailProps {
	onClose(): void;
	onOpen(operator: string): void;
}
/** One bond whole, opened from wherever its name stands: what it does at a player's layers, and who has it. */
export function BondSheet({ onClose, onOpen, ...detail }: SheetProps) {
	const { t } = useMessages(messages);
	const { board, bond } = detail;
	const members = board.field.operators.filter(({ bonds }) => bonds.includes(bond.id));
	return (
		<SheetFrame onClose={onClose} title={bond.name}>
			<div className={styles.sheet} data-bond-sheet={bond.id}>
				<BondDetail {...detail} />
				{members.length === 0 ? null : (
					<>
						<strong>{t("members")}</strong>
						<PoolRows board={board} onOpen={onOpen} operators={members} />
					</>
				)}
			</div>
		</SheetFrame>
	);
}

// The person's own board as their screen told it: who stands where and faces which way. It shows what the expected
// layers go by, and who wasn't recognised.
import { Text } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type Placed, type SquadId, SquadStanding } from "../contract.ts";
import { messages } from "../messages.ts";
import type { Board } from "../rules/board.ts";
import { Face } from "./face.tsx";
import styles from "./squad.module.css";

const STANDING_READ = ["standings"] as const;
/** The squad's boards just now; nothing for who only looks on. */
export function useBoards(workspace: WorkspaceId, squad: SquadId, plays: boolean) {
	const found = useHeld(SquadStanding, plays ? { workspace, squad } : undefined, STANDING_READ);
	return found.kind === "ready" ? found.held : undefined;
}
export type Boards = NonNullable<ReturnType<typeof useBoards>>;

interface Props {
	readonly board: Board;
	onOpen(operator: string): void;
}
export function Stands({ board, onOpen }: Props) {
	const { t } = useMessages(messages);
	const placed = board.mine && board.placed.get(board.mine.person);
	if (placed === undefined || placed.field.length + placed.bench.length === 0) return null;
	const { field, bench } = placed;
	const left = Math.min(...field.map(({ col }) => col));
	const top = Math.max(...field.map(({ row }) => row));
	return (
		<div className={styles.stands} data-stands="">
			{field.length === 0 ? null : (
				<ul aria-label={t("board")} className={styles.tiles}>
					{field.map(({ operator, col, row, faces }) => (
						<li key={`${col},${row}`} style={{ gridColumn: col - left + 1, gridRow: top - row + 1 }}>
							<Stand board={board} faces={faces} onOpen={onOpen} operator={operator} />
						</li>
					))}
				</ul>
			)}
			{bench.length === 0 ? null : (
				<>
					<Text className={styles.muted}>{t("bench")}</Text>
					<ul aria-label={t("bench")} className={styles.beside}>
						{bench.map((operator, place) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: a place beside the board is all that tells two apart
							<li key={place}>
								<Stand board={board} faces={null} onOpen={onOpen} operator={operator} />
							</li>
						))}
					</ul>
				</>
			)}
		</div>
	);
}

function Stand({
	board,
	operator: id,
	faces,
	onOpen,
}: Props & {
	readonly operator: string | null;
	readonly faces: Placed["field"][number]["faces"];
}) {
	const { t } = useMessages(messages);
	const operator = id === null ? undefined : board.operators.get(id);
	const name = operator?.name ?? t("stranger");
	const label = faces === null ? name : t("facing", name, faces);
	// Beside the picture, on the side they face: over it, it would hide who it is.
	const way = faces === null ? null : <i data-faces={faces} />;
	return operator === undefined ? (
		<span aria-label={label} className={styles.stand} data-operator="" role="img" title={name}>
			<span className={styles.stranger}>？</span>
			{way}
		</span>
	) : (
		<button
			aria-label={label}
			className={styles.stand}
			data-operator={operator.id}
			onClick={() => onOpen(operator.id)}
			title={name}
			type="button"
		>
			<Face operator={operator} size={32} />
			{way}
		</button>
	);
}

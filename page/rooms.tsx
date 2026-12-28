// Rooms: the person opens one or steps into a friend's, and from then on they share every match. Whoever is in none has
// only their own; at another room anybody of the squad may look on.
import { Button, Text } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type Room, SEATS_MAX, type SquadId, SquadRooms } from "../contract.ts";
import { messages } from "../messages.ts";
import styles from "./squad.module.css";

const ROOMS_READ = ["rooms"] as const;
export function useRooms(workspace: WorkspaceId, squad: SquadId) {
	const found = useHeld(SquadRooms, { workspace, squad }, ROOMS_READ);
	return found.kind === "ready" ? found.held : undefined;
}
export type Rooms = NonNullable<ReturnType<typeof useRooms>>;

const namesOf = ({ people }: Room) => people.map(({ name }) => name).join("、");

interface Props {
	readonly rooms: Rooms;
	/** Those that are open. */
	readonly open: readonly Room[];
	/** The person's own. */
	readonly own: Room | undefined;
	/** The one they look on at. */
	readonly watched: Room | undefined;
	/** Whether they play here, or only look on. */
	readonly plays: boolean;
	onWatch(room: string | undefined): void;
}
export function RoomBar({ rooms, open, own, watched, plays, onWatch }: Props) {
	const { t } = useMessages(messages);
	const action = useAction(rooms);
	const others = open.filter((room) => room !== own);
	return (
		<section aria-label={t("room", own?.number ?? 0)} className={styles.rooms} data-room={own?.number ?? ""}>
			{watched === undefined ? null : (
				<div className={styles.notice}>
					<Text>{t("looksOn", watched.number)}</Text>
					<Button hierarchy="secondary" onClick={() => onWatch(undefined)}>
						{t("lookBack")}
					</Button>
				</div>
			)}
			{!plays ? null : own === undefined ? (
				<div className={styles.actions}>
					{watched === undefined ? <Text>{t("noRoomYet")}</Text> : null}
					<Button
						hierarchy="secondary"
						onClick={() => void action.run((ctx) => rooms.plain.open(ctx))}
						pending={action.pending}
					>
						{t("openRoom")}
					</Button>
				</div>
			) : (
				<div className={styles.actions}>
					<strong>{t("room", own.number)}</strong>
					<Text>{`${namesOf(own)} · ${t("people", own.people.length)}`}</Text>
					<Button
						hierarchy="tertiary"
						onClick={() => void action.run((ctx) => rooms.plain.leave(ctx))}
						pending={action.pending}
					>
						{t("leaveRoom")}
					</Button>
				</div>
			)}
			{others.length === 0 ? null : (
				<ul aria-label={t("otherRooms")} className={styles.roomList}>
					{others.map((room) => (
						<li className={styles.actions} data-other-room={room.number} key={room.id}>
							<strong>{t("room", room.number)}</strong>
							<Text className={styles.muted}>{`${namesOf(room)} · ${t("people", room.people.length)}`}</Text>
							{!plays || own !== undefined || room.people.length >= SEATS_MAX ? null : (
								<Button
									hierarchy="secondary"
									onClick={() => {
										onWatch(undefined);
										void action.run((ctx) => rooms.plain.enter({ room: room.id }, ctx));
									}}
									pending={action.pending}
								>
									{t("enter")}
								</Button>
							)}
							{watched === room ? null : (
								<Button hierarchy="tertiary" onClick={() => onWatch(room.id)}>
									{t("look")}
								</Button>
							)}
						</li>
					))}
				</ul>
			)}
			<ErrorLine text={action.error} />
		</section>
	);
}

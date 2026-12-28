// Sharing the game's window where this page may not (Radius shows Pi in a frame that lets no window be shared): the
// reading page opens in a tab of its own (`../reader/page.ts`), reads there, and everything shows here as usual. The page
// is on a port of this machine; an owner gives it its address with a port forward of Pi's, once.
import { Button, ButtonLink, Text } from "@earendil-works/elanor-react";
import { idOf, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { ForwardsOn, PortsKind } from "@earendil-works/pi-roam/v1/ports";
import {
	ErrorLine,
	useAction,
	useHeld,
	useMe,
	useMessages,
	useMessageText,
	useThing,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { ReaderDesk, type SquadId } from "../contract.ts";
import { messages } from "../messages.ts";
import styles from "./squad.module.css";

const DESK_READ = ["port", "own", "open", "key", "phase", "gift"] as const;
/** The person's way to the reading page; nothing for who only looks on. */
export function useDesk(workspace: WorkspaceId, squad: SquadId, plays: boolean) {
	const found = useHeld(ReaderDesk, plays ? { workspace, squad } : undefined, DESK_READ);
	return found.kind === "ready" ? found.held : undefined;
}
export type Desk = NonNullable<ReturnType<typeof useDesk>>;

const useIsOwner = () => {
	const me = useMe();
	return me?.kind === "person" && me.owner;
};

/** The reading page's address for this person, with their key where no server sees it. */
function addressOf({ own, open, key }: Desk["data"], isOwner: boolean): string | undefined {
	const base = isOwner ? own : open;
	return base === null || key === null ? undefined : `${base.replace(/\/$/, "")}/#${key}`;
}

/** Opens the reading page: a link, since a browser lets a press on one open a tab at any time. */
export function ApartButton({ desk }: { readonly desk: Desk }) {
	const { t } = useMessages(messages);
	const address = addressOf(desk.data, useIsOwner());
	return address === undefined ? null : (
		<ButtonLink data-reader="" hierarchy="primary" href={address} rel="noopener noreferrer" target="_blank">
			{t("share")}
		</ButtonLink>
	);
}

/** What stands between the person and the reading page, or that there is one. */
export function ApartNote({ desk }: { readonly desk: Desk | undefined }) {
	const { t } = useMessages(messages);
	const isOwner = useIsOwner();
	if (desk === undefined) return null;
	if (desk.data.port === null) return <Text>{t("readerStarting")}</Text>;
	if (addressOf(desk.data, isOwner) !== undefined) return <Text>{t("apartNote")}</Text>;
	return isOwner ? null : <Text>{t("askOwner")}</Text>;
}

const PLACE = ["info"] as const;
const FORWARDS = ["status", "forwards"] as const;
const NOTHING = [] as const;

/** For an owner: gives the reading page its address, and lets the squad mates have it too. */
export function ReaderAccess({ desk }: { readonly desk: Desk | undefined }) {
	const isOwner = useIsOwner();
	const place = useWorkspace(PI_WORKSPACE, PLACE);
	const info = place.kind === "ready" ? place.held.data.info : undefined;
	const port = desk?.data.port ?? null;
	return isOwner && info?.present === true && port !== null ? (
		<Access hasAddress={(desk?.data.own ?? null) !== null} pi={info.workspace} port={port} />
	) : null;
}

interface AccessProps {
	readonly pi: WorkspaceId;
	readonly port: number;
	readonly hasAddress: boolean;
}
function Access({ pi, port, hasAddress }: AccessProps) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const kinds = useThings(pi, { kind: PortsKind });
	const devices = useThings(pi, { kind: ThisDevice });
	const forwards = kinds.kind === "ready" && kinds.rows[0] ? idOf(PortsKind, kinds.rows[0]) : undefined;
	const machine = devices.kind === "ready" && devices.rows[0] ? idOf(ThisDevice, devices.rows[0]) : undefined;
	const found = useHeld(
		ForwardsOn,
		forwards === undefined || machine === undefined ? undefined : { workspace: pi, forwards, machine },
		FORWARDS,
	);
	const ports = useThing(PortsKind, pi, forwards, NOTHING);
	const action = useAction(ports.kind === "ready" ? ports.held : undefined);
	const manage = ports.kind === "ready" ? ports.held.can.manage : undefined;
	if (manage === undefined || machine === undefined || found.kind !== "ready") return null;
	const { status } = found.held.data;
	const forward = found.held.data.forwards.rows.find((row) => row.port === port);
	const name = t("app");
	// Something else than a port forward leads to the page.
	if (forward === undefined && hasAddress) return null;
	if (forward === undefined)
		return status.kind === "ready" ? (
			<div className={styles.access}>
				<Button
					onClick={() => void action.run((ctx) => manage.open({ machine, port, name, public: false }, ctx))}
					pending={action.pending}
				>
					{t("prepareReader")}
				</Button>
				<Text className={styles.muted}>{t("prepareLine")}</Text>
				<ErrorLine text={action.error} />
			</div>
		) : status.kind === "unavailable" ? (
			<Text className={styles.muted}>{t("readerOff", text(status.problem.message))}</Text>
		) : null;
	const isPublic = forward.public;
	return (
		<div className={styles.access}>
			<Button
				density="compact"
				hierarchy="tertiary"
				onClick={() =>
					void action.run((ctx) => manage.setPublic({ machine, forward: forward.forward, public: !isPublic }, ctx))
				}
				pending={action.pending}
			>
				{t(isPublic ? "unshareReader" : "shareReader")}
			</Button>
			<Text className={styles.muted}>{t(isPublic ? "readerIsOpen" : "shareReaderLine")}</Text>
			<ErrorLine text={action.error} />
		</div>
	);
}

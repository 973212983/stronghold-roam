// The squad's page: what the screen showed, laid out for four. In the order it is needed during a match: the shop, the
// squad, the bonds, the shared pool, the enemy.
import { Button, Heading, Text } from "@earendil-works/elanor-react";
import type { EpochMs, PersonId, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	Invite,
	useAction,
	useHeld,
	useMe,
	useMessages,
	useSheet,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useRef, useState } from "react";
import { type DataStatus, type Match, type SquadId, StrongholdData } from "../contract.ts";
import { messages } from "../messages.ts";
import { type Board, boardOf } from "../rules/board.ts";
import { isOld, minutesSince } from "../rules/held.ts";
import { playedIn, seatOf, shownTo } from "../rules/match.ts";
import { roundOf } from "../rules/now.ts";
import { isOpen, roomOf } from "../rules/rooms.ts";
import { ApartButton, type Desk, ReaderAccess, useDesk } from "./apart.tsx";
import { BondSheet, Bonds } from "./bonds.tsx";
import { useDamage } from "./damage.tsx";
import { useSeasonFiles } from "./data.ts";
import { Enemy } from "./enemy.tsx";
import { Jump, type Part } from "./jump.tsx";
import { Line, useIsRead, useLine } from "./line.tsx";
import { canFloat, useFloating } from "./mini.tsx";
import { OperatorSheet, PoolPart } from "./pool.tsx";
import type { SquadProps } from "./props.ts";
import { type Reading, useReading } from "./reading.ts";
import { RecordPart, useRecords } from "./record.tsx";
import { Review } from "./review.tsx";
import { RoomBar, useRooms } from "./rooms.tsx";
import { screen, shareWay, useScreen } from "./screen.ts";
import { Gift, Shop, type Shown } from "./shop.tsx";
import { Small } from "./small.tsx";
import styles from "./squad.module.css";
import { useBoards } from "./stands.tsx";
import { Start } from "./start.tsx";
import { Team } from "./team.tsx";

const DATA_READ = ["status"] as const;
type DataHeld = Extract<ReturnType<typeof useData>, { readonly kind: "ready" }>["held"];
const useData = () => useHeld(StrongholdData, {}, DATA_READ);
const NOTHING = [] as const;
const MINUTE = 60_000;

/** The time now, by the minute: a match grows old while the page stands open. */
function useMinute(): EpochMs {
	const [now, setNow] = useState(() => Date.now() as EpochMs);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now() as EpochMs), MINUTE);
		return () => clearInterval(timer);
	}, []);
	return now;
}

/** An operator, or a bond at a player's layers. */
type Chosen =
	| { readonly kind: "operator"; readonly id: string }
	| { readonly kind: "bond"; readonly id: string; readonly person: PersonId | undefined };

export function SquadScreen({ held, workspace, thing, route }: SquadProps) {
	const { t } = useMessages(messages);
	const { matches } = held.data;
	const { play } = held.can;
	const me = useMe();
	const person = me?.kind === "person" ? me.person : undefined;
	const now = useMinute();
	const data = useData();
	const status = data.kind === "ready" ? data.held.data.status : undefined;
	const { season, looks, failed } = useSeasonFiles(status);
	useEffect(() => {
		if (looks !== undefined) screen.know(looks);
	}, [looks]);

	const newest = matches[0]?.at ?? now;
	const time = Math.max(now, newest);
	const rooms = useRooms(workspace, thing as SquadId);
	const openRooms = rooms?.data.rooms.filter((one) => isOpen(one, now)) ?? [];
	const room = roomOf(openRooms, person, now);
	const match = shownTo(matches, person, time, room);
	const seat = match && person && seatOf(match, person);
	const boards = useBoards(workspace, thing as SquadId, play !== undefined);
	const standings = boards?.data.standings;
	const calculator = useDamage(workspace, thing as SquadId, play !== undefined);
	const records = useRecords(workspace, thing as SquadId);
	const reading = useReading(play, season, match, seat || undefined, boards, records);
	/** The room they look on at, instead of what they play. */
	const [watching, setWatching] = useState<string>();
	const watched = watching === undefined ? undefined : openRooms.find((one) => one.id === watching && one !== room);
	const seen = watched === undefined ? match : playedIn(matches, watched, time);
	const board = useMemo(
		() => (season === undefined || seen === undefined ? undefined : boardOf(season, seen, person, standings)),
		[season, seen, person, standings],
	);
	/** Nothing of another room's can be changed from here. */
	const hand = watched === undefined ? play : undefined;
	const picture = usePicture(reading);
	const desk = useDesk(workspace, thing as SquadId, play !== undefined);
	const way = useMemo(shareWay, []);
	const isShared = useScreen().kind === "on" || (desk?.data.phase ?? null) !== null;
	const { isRead, hasStopped } = useIsRead(desk);
	const said = useLine({
		desk,
		reading,
		match,
		seat: seat || undefined,
		status,
		hasLooks: looks !== undefined,
		picture: picture.line,
		hasStopped,
		now,
	});
	// Who reads in this page is asked by it; else what the reading page saw is asked about here too.
	const asked = useAction(desk);
	const apartGift = desk?.data.gift ?? null;
	const gift = reading.gift ?? apartGift;
	const took = (operator: string | null) => {
		if (reading.gift !== null) reading.took(operator);
		else if (desk !== undefined) void asked.run((ctx) => desk.plain.took({ operator }, ctx));
	};
	// A shop belongs to the match its player sits in; what this page read is newer than what the squad was told.
	const ownNow = board?.mine === undefined ? null : (reading.now ?? board.mine.now);
	const toldAt = board?.mine?.at ?? now;
	const shown: Shown | undefined =
		ownNow === null || watched !== undefined
			? undefined
			: {
					now: ownNow,
					minutes: isRead ? undefined : minutesSince(toldAt, now),
					isOld: !isRead && (hasStopped || isOld(toldAt, now)),
					hasStopped,
				};

	const sheet = useSheet();
	const [bond, setBond] = useState<string>();
	/** What the sheet shows: one goes over into another. */
	const [chosen, setChosen] = useState<Chosen>();
	const open = (next: Chosen) => {
		setChosen(next);
		sheet.open("detail");
	};
	const openOperator = (id: string) => open({ kind: "operator", id });
	const isDetail = board !== undefined && sheet.isOpen("detail");
	const operator = chosen?.kind === "operator" ? board?.operators.get(chosen.id) : undefined;
	const chosenBond = chosen?.kind === "bond" ? board?.bonds.get(chosen.id) : undefined;
	// The small window has no room for an operator: it is opened on the page, brought to the front for it.
	const openHere = (id: string) => {
		window.focus();
		openOperator(id);
	};
	/** The matches before are looked through, instead of the one on the page. */
	const isReviewing = route.value.kind !== "match";
	const floating = useFloating(
		board === undefined ? null : (
			<Small board={board} gift={gift} onOpen={openHere} onTook={took} said={said} shown={shown} />
		),
	);
	const parts = new Set<Part>(["team", "bonds", "pool", "enemy"]);
	if (shown !== undefined) parts.add("shop");
	if (
		watched === undefined &&
		board?.mine !== undefined &&
		(board.placed.get(board.mine.person)?.field.length ?? 0) > 0
	)
		parts.add("damage");
	if (records !== undefined) parts.add("record");

	return (
		<div className={styles.page} data-stronghold={seen?.id ?? "none"} {...picture.drop}>
			<header className={styles.bar}>
				<Title board={board} match={seen} />
				<div className={styles.actions}>
					{play === undefined ? null : <ShareButton desk={desk} isMain={match !== undefined} />}
					{play === undefined || match === undefined ? null : (
						<Button hierarchy="secondary" onClick={picture.ask}>
							{t("picture")}
						</Button>
					)}
					{board === undefined || !canFloat() ? null : (
						<Button aria-pressed={floating.isOpen} hierarchy="secondary" onClick={floating.toggle}>
							{t("float")}
						</Button>
					)}
					{records === undefined ? null : (
						<Button
							aria-pressed={isReviewing}
							hierarchy="secondary"
							onClick={() => route.go({ kind: isReviewing ? "match" : "before" })}
						>
							{t("review")}
						</Button>
					)}
					<InviteButton thing={thing} workspace={workspace} />
				</div>
			</header>
			{picture.input}
			{rooms === undefined ? null : (
				<RoomBar
					onWatch={setWatching}
					open={openRooms}
					own={room}
					plays={play !== undefined}
					rooms={rooms}
					watched={watched}
				/>
			)}
			<Line said={said} />
			<ErrorLine text={reading.error ?? (failed ? t("noFiles") : undefined)} />
			{isReviewing && records !== undefined ? (
				<>
					{gift === null || board === undefined || watched !== undefined ? null : (
						<Gift board={board} offered={gift} onTook={took} />
					)}
					<Review current={match?.id} me={person} records={records} route={route} season={season} />
				</>
			) : season === undefined ? (
				<Waiting status={status} />
			) : board === undefined && watched !== undefined ? (
				<Text>{t("lookedEmpty")}</Text>
			) : board === undefined ? (
				<Start
					desk={desk}
					isShared={isShared}
					onPicture={picture.ask}
					onShare={() => void screen.start()}
					play={play}
					season={season}
					way={way}
				/>
			) : (
				<>
					{gift === null || watched !== undefined ? null : <Gift board={board} offered={gift} onTook={took} />}
					<ErrorLine text={asked.error} />
					<Jump parts={parts} />
					<div className={styles.columns}>
						<div className={styles.column}>
							{shown === undefined ? null : <Shop board={board} onOpen={openOperator} shown={shown} />}
							<Team
								board={board}
								calculator={watched === undefined ? calculator : undefined}
								isRead={isRead}
								now={now}
								onBond={(id, { person }) => open({ kind: "bond", id, person })}
								onOpen={openOperator}
								play={hand}
							/>
						</div>
						<div className={styles.column}>
							<Bonds board={board} chosen={bond} onChoose={setBond} play={hand} />
							<PoolPart board={board} bond={bond} onBond={setBond} onOpen={openOperator} />
							<Enemy board={board} />
						</div>
					</div>
				</>
			)}
			{season === undefined || records === undefined || seen === undefined || isReviewing ? null : (
				<RecordPart current={seen?.id} me={person} records={records} season={season} />
			)}
			{isDetail && operator !== undefined ? (
				<OperatorSheet
					board={board}
					key={operator.id}
					onBond={(id) => open({ kind: "bond", id, person })}
					onClose={() => sheet.close()}
					operator={operator}
					play={hand}
				/>
			) : null}
			{isDetail && chosen?.kind === "bond" && chosenBond !== undefined ? (
				<BondSheet
					board={board}
					bond={chosenBond}
					key={chosenBond.id}
					onClose={() => sheet.close()}
					onOpen={openOperator}
					play={hand}
					seat={board.match.seats.find((one) => one.person === chosen.person)}
				/>
			) : null}
			{floating.portal}
			{way === "apart" ? <ReaderAccess desk={desk} /> : null}
			{data.kind === "ready" && status?.key != null ? <DataLine data={data.held} status={status} /> : null}
		</div>
	);
}

/** Which data the page goes by, and why it isn't newer. */
function DataLine({ data, status }: { readonly data: DataHeld; readonly status: DataStatus }) {
	const { t } = useMessages(messages);
	const check = useAction(data);
	return (
		<footer className={styles.foot}>
			<Text className={styles.muted}>
				{t("dataOf", status.season ?? "", status.version ?? "")}
				{status.progress === null ? "" : ` · ${t("newer", Math.round(status.progress * 100))}`}
				{status.problem === null ? "" : ` · ${t("problem", status.problem)}`}
			</Text>
			<Button
				density="compact"
				hierarchy="tertiary"
				onClick={() => void check.run((ctx) => data.plain.check(ctx))}
				pending={check.pending}
			>
				{t("check")}
			</Button>
			<ErrorLine text={check.error} />
		</footer>
	);
}

function Title({ board, match }: { readonly board: Board | undefined; readonly match: Match | undefined }) {
	const { t } = useMessages(messages);
	const round = match && roundOf(match);
	const name = board?.season.modes.find(({ id }) => id === match?.brief.mode)?.name;
	return (
		<Heading level={1} size={3}>
			{match === undefined
				? t("app")
				: [name ?? (match.brief.alone ? t("alone") : t("app")), round === undefined ? "" : t("round", round)]
						.filter((part) => part !== "")
						.join(" · ")}
		</Heading>
	);
}

function ShareButton({ isMain, desk }: { readonly isMain: boolean; readonly desk: Desk | undefined }) {
	const { t } = useMessages(messages);
	const state = useScreen();
	if (state.kind === "on")
		return (
			<Button hierarchy="secondary" onClick={() => screen.stop()}>
				{t("stop")}
			</Button>
		);
	const way = shareWay();
	if (!isMain || way === "none") return null;
	if (way === "apart") return desk === undefined || desk.data.phase !== null ? null : <ApartButton desk={desk} />;
	return (
		<Button onClick={() => void screen.start()} pending={state.kind === "asking"}>
			{t("share")}
		</Button>
	);
}

function Waiting({ status }: { readonly status: DataStatus | undefined }) {
	const { t } = useMessages(messages);
	return (
		<Text role="status">
			{status?.problem != null ? t("noData", status.problem) : status?.key == null ? t("firstData") : t("loading")}
		</Text>
	);
}

/** A screenshot: chosen, pasted or dropped on the page. */
function usePicture(reading: Reading) {
	const { t } = useMessages(messages);
	const input = useRef<HTMLInputElement>(null);
	const [line, setLine] = useState<string>();
	const read = async (files: Iterable<File>) => {
		for (const file of files) {
			if (!file.type.startsWith("image/")) continue;
			setLine(t("readsPicture"));
			try {
				const result = reading.take(await screen.read(file));
				setLine(result === "nothing" ? t("nothingInPicture") : result === "part" ? t("part") : undefined);
			} catch {
				setLine(t("nothingInPicture"));
			}
		}
	};
	const latest = useRef(read);
	useEffect(() => {
		latest.current = read;
	});
	useEffect(() => {
		const paste = (event: ClipboardEvent) => {
			const files = event.clipboardData?.files;
			if (files !== undefined && files.length > 0) void latest.current([...files]);
		};
		document.addEventListener("paste", paste);
		return () => document.removeEventListener("paste", paste);
	}, []);
	return {
		line,
		ask: () => input.current?.click(),
		input: (
			<input
				accept="image/*"
				aria-label={t("picture")}
				className={styles.hidden}
				multiple
				onChange={(event) => {
					void read([...(event.target.files ?? [])]);
					event.target.value = "";
				}}
				ref={input}
				tabIndex={-1}
				type="file"
			/>
		),
		drop: {
			onDragOver: (event: React.DragEvent) => event.preventDefault(),
			onDrop: (event: React.DragEvent) => {
				event.preventDefault();
				void read([...event.dataTransfer.files]);
			},
		},
	};
}

/** Opens the invite sheet for the squad alone (Participant: they play here and see nothing else); only with Share. */
function InviteButton({ workspace, thing }: { readonly workspace: WorkspaceId; readonly thing: ThingId }) {
	const hold = useWorkspace(workspace, NOTHING);
	const sheet = useSheet();
	const { t } = useMessages(messages);
	if (hold.kind !== "ready" || hold.held.can.share === undefined) return null;
	return (
		<>
			<Button hierarchy="secondary" onClick={() => sheet.open("invite")}>
				{t("invite")}
			</Button>
			{sheet.isOpen("invite") ? <Invite onClose={() => sheet.close()} thing={thing} workspace={workspace} /> : null}
		</>
	);
}

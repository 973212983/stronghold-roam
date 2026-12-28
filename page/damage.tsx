// What the operators on the person's board do to the match's leader, a second: worked out on the server from who stands
// where, with which skill the person picks. What no screen shows (how far they raised their own) they say once.
import { Heading, Text } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useRef, useState } from "react";
import { type DamageAsk, type DamageDone, SquadDamage, type SquadId, type Training } from "../contract.ts";
import { messages } from "../messages.ts";
import type { Board } from "../rules/board.ts";
import { type Hitter, hittingOf, type Raised, USUAL } from "../rules/damage.ts";
import { Face } from "./face.tsx";
import styles from "./squad.module.css";

const NONE = [] as const;
/** The calculator, for who plays at the squad. */
export function useDamage(workspace: WorkspaceId, squad: SquadId, plays: boolean) {
	const found = useHeld(SquadDamage, plays ? { workspace, squad } : undefined, NONE);
	return found.kind === "ready" ? found.held : undefined;
}
export type Calculator = NonNullable<ReturnType<typeof useDamage>>;

type Piece = DamageDone["pieces"][number];
type Skill = Piece["skills"][number];

const KEPT = "local.stronghold.damage";
interface Choices extends Raised {
	/** The skill picked for an operator, where it isn't the usual one. */
	readonly skills: Readonly<Record<string, string>>;
}
const FIRST: Choices = { ...USUAL, skills: {} };
function useChoices(): readonly [Choices, (part: Partial<Choices>) => void] {
	const [choices, setChoices] = useState<Choices>(() => {
		try {
			return { ...FIRST, ...(JSON.parse(localStorage.getItem(KEPT) ?? "{}") as Partial<Choices>) };
		} catch {
			return FIRST;
		}
	});
	const choose = (part: Partial<Choices>) => {
		const next = { ...choices, ...part };
		setChoices(next);
		try {
			localStorage.setItem(KEPT, JSON.stringify(next));
		} catch {
			// It holds for this page then.
		}
	};
	return [choices, choose];
}

/** A board changes piece by piece while the player moves them: it is asked about once it stands still. */
const STILL_MS = 500;
function useReckoned(calculator: Calculator, ask: DamageAsk | undefined) {
	const { overlap, error } = useAction(calculator);
	const [done, setDone] = useState<{ readonly key: string; readonly answer: DamageDone }>();
	const key = ask === undefined ? "" : JSON.stringify(ask);
	const wanted = useRef(key);
	useEffect(() => {
		wanted.current = key;
		if (key === "") return;
		const timer = setTimeout(() => {
			void overlap(async (ctx) => {
				const answer = await calculator.plain.reckon(JSON.parse(key) as DamageAsk, ctx);
				if (wanted.current === key) setDone({ key, answer });
			});
		}, STILL_MS);
		return () => clearTimeout(timer);
	}, [key, calculator, overlap]);
	return { answer: done?.answer, isOld: done !== undefined && done.key !== key, error };
}

const TRAININGS: readonly Training[] = ["none", "one", "two", "two60"];
const POTENTIALS = [0, 1, 2, 3, 4, 5] as const;

interface Props {
	readonly board: Board;
	readonly calculator: Calculator;
	onOpen(operator: string): void;
}
export function Damage({ board, calculator, onOpen }: Props) {
	const { t } = useMessages(messages);
	const [choices, choose] = useChoices();
	const { training, potential, skills } = choices;
	const hitting = useMemo(() => hittingOf(board, { training, potential }), [board, training, potential]);
	const { answer, isOld, error } = useReckoned(calculator, hitting?.ask);
	const rows = (hitting?.hitters ?? []).map((hitter) => ({ hitter, skills: skillsOf(answer, hitter, skills) }));
	// The strongest first, as they were when the numbers came: another skill picked moves nobody from under the finger.
	// biome-ignore lint/correctness/useExhaustiveDependencies: only new numbers put them in another order.
	const order = useMemo(
		() => new Map(rows.map((row) => [row.hitter.key, Math.max(-1, ...row.skills.map(averageOf))])),
		[answer],
	);
	const stands = board.mine !== undefined && (board.placed.get(board.mine.person)?.field.length ?? 0) > 0;
	if (hitting === undefined)
		return stands && board.match.brief.leader === null ? (
			<Text className={styles.muted}>{t("damageLeader")}</Text>
		) : null;

	const counted = rows.filter((row) => row.skills.length > 0);
	const target = answer?.target;
	const missing = new Set(
		answer === undefined || target == null
			? []
			: rows.flatMap((row) => (row.skills.length === 0 && !row.hitter.isEaten ? [row.hitter.operator.name] : [])),
	);
	const uncounted = [...missing, ...(hitting.unknown > 0 ? [t("stoodUnknown", hitting.unknown)] : [])];
	const sum = (pick: (all: readonly number[]) => number) =>
		counted.reduce((all, row) => all + pick(row.skills.map(averageOf)), 0);
	const shown = rows
		.filter((row) => row.skills.length > 0 || row.hitter.isEaten)
		.toSorted((a, b) => (order.get(b.hitter.key) ?? -1) - (order.get(a.hitter.key) ?? -1));
	return (
		<section
			aria-label={t("damage")}
			className={styles.damage}
			data-damage={isOld ? "old" : "new"}
			data-part="damage"
		>
			<div className={styles.head}>
				<Heading level={3} size={5}>
					{t("damage")}
				</Heading>
				{target == null || counted.length === 0 ? null : (
					<b data-damage-sum="">
						{t(
							"damageSum",
							between(
								sum((all) => Math.min(...all)),
								sum((all) => Math.max(...all)),
							),
						)}
					</b>
				)}
			</div>
			{answer === undefined ? (
				<Text className={styles.muted}>{t("damageWaits")}</Text>
			) : target == null ? (
				<Text className={styles.muted}>{t("damageNoTarget")}</Text>
			) : (
				<>
					<Text className={styles.muted}>{t("damageTo", target.name, target.def, target.res)}</Text>
					<ul className={styles.hitters}>
						{shown.map(({ hitter, skills: own }) => (
							<Row
								hitter={hitter}
								key={hitter.key}
								onOpen={onOpen}
								onPick={(skill) => choose({ skills: { ...skills, [hitter.operator.id]: skill } })}
								skills={own}
							/>
						))}
					</ul>
				</>
			)}
			{uncounted.length === 0 ? null : <Text className={styles.muted}>{t("notCounted", uncounted.join("、"))}</Text>}
			<details className={styles.notes}>
				<summary>{t("damageBy", t("trained", training), potential + 1)}</summary>
				<div className={styles.raised}>
					<label>
						{t("training")}{" "}
						<select onChange={(event) => choose({ training: event.target.value as Training })} value={training}>
							{TRAININGS.map((one) => (
								<option key={one} value={one}>
									{t("trained", one)}
								</option>
							))}
						</select>
					</label>
					<label>
						{t("potential")}{" "}
						<select onChange={(event) => choose({ potential: Number(event.target.value) })} value={potential}>
							{POTENTIALS.map((one) => (
								<option key={one} value={one}>
									{one + 1}
								</option>
							))}
						</select>
					</label>
				</div>
				{missing.size === 0 ? null : <Text className={styles.muted}>{t("damageMissing")}</Text>}
				{hitting.isOpen ? <Text className={styles.muted}>{t("damageOpen")}</Text> : null}
				<Text className={styles.muted}>{t("damageNote")}</Text>
			</details>
			<ErrorLine text={error} />
		</section>
	);
}

interface Picked {
	readonly piece: Piece;
	/** The one the person says they use, else the usual one. */
	readonly picked: Skill;
}
const averageOf = ({ picked }: Picked) => picked.average;
/** What was worked out for one on the board: once, or as an ordinary and as an elite operator. */
function skillsOf(
	answer: DamageDone | undefined,
	{ operator, elites, isEaten, ask }: Hitter,
	chosen: Choices["skills"],
): Picked[] {
	if (answer === undefined || isEaten) return [];
	return elites.flatMap((_, i): Picked[] => {
		// While new numbers are on their way, the old ones may be of others: nobody gets another's.
		const found = answer.pieces[ask[i] ?? -1];
		const piece = found?.operator === operator.id ? found : undefined;
		const picked =
			piece?.skills.find(({ id }) => id === chosen[operator.id]) ??
			piece?.skills.find(({ isUsual }) => isUsual) ??
			piece?.skills[0];
		return piece === undefined || picked === undefined ? [] : [{ piece, picked }];
	});
}

const between = (least: number, most: number) => (least === most ? `${least}` : `${least}～${most}`);
const rangeOf = (values: readonly number[]) => between(Math.min(...values), Math.max(...values));

interface RowProps {
	readonly hitter: Hitter;
	readonly skills: readonly Picked[];
	onPick(skill: string): void;
	onOpen(operator: string): void;
}
/** One operator a line; pressed, it has the skills to pick from and how the number comes. */
function Row({ hitter: { operator, isEaten }, skills, onPick, onOpen }: RowProps) {
	const { t } = useMessages(messages);
	const [first] = skills;
	const isElite = skills.length === 1 && first?.piece.elite === true;
	const during = skills.flatMap(({ picked }) => (picked.during === null ? [] : [picked.during]));
	const name = (
		<strong>
			{operator.name}
			{isElite ? ` ${t("isElite")}` : ""}
		</strong>
	);
	return (
		<li data-hitter={operator.id}>
			<button aria-label={operator.name} className={styles.held} onClick={() => onOpen(operator.id)} type="button">
				<Face operator={operator} size={32} />
			</button>
			{first === undefined ? (
				<div className={styles.head}>
					{name}
					<span className={styles.muted}>{isEaten ? t("eaten") : ""}</span>
				</div>
			) : (
				<details>
					<summary>
						<span>
							{name} <small>{first.picked.name}</small>
						</span>
						<span className={styles.count}>
							{first.picked.isNear ? "≈ " : ""}
							{t("average", rangeOf(skills.map(averageOf)))}
							{during.length === 0 ? null : <small>{` · ${t("during", rangeOf(during))}`}</small>}
						</span>
					</summary>
					<ul className={styles.skills}>
						{first.piece.skills.map(({ id, name }) => (
							<li key={id}>
								<button aria-pressed={id === first.picked.id} onClick={() => onPick(id)} type="button">
									{name}{" "}
									<small>
										{rangeOf(
											skills.flatMap(({ piece }) =>
												piece.skills.flatMap((one) => (one.id === id ? [one.average] : [])),
											),
										)}
									</small>
								</button>
							</li>
						))}
					</ul>
					{skills.map(({ piece, picked }) => (
						<How key={`${piece.elite}`} isElite={skills.length > 1 ? piece.elite : undefined} skill={picked} />
					))}
				</details>
			)}
		</li>
	);
}

/** The calculator tells some of its notes twice, once as what it only comes near to. */
const NEAR = "近似：";
const plainNotes = (notes: readonly string[]) => [
	...new Set(notes.filter((note) => !(note.startsWith(NEAR) && notes.includes(note.slice(NEAR.length))))),
];

function How({ skill, isElite }: { readonly skill: Skill; readonly isElite: boolean | undefined }) {
	const { t } = useMessages(messages);
	const { every, lasts, before, attack, interval, from, parts, notes } = skill;
	return (
		<div className={styles.how}>
			{isElite === undefined ? null : <strong>{t(isElite ? "isElite" : "isOrdinary")}</strong>}
			<Text>{t("attackIs", attack, from)}</Text>
			<Text>
				{[
					t("intervalIs", interval),
					t("before", before),
					every === null || lasts === null ? "" : t("cycle", every, lasts),
				]
					.filter((part) => part !== "")
					.join(" · ")}
			</Text>
			<ul>
				{parts.map(({ name, kind, hit, dps }, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: two parts may have one name, and they never move
					<li key={i}>{t("blow", name, kind, hit, dps)}</li>
				))}
			</ul>
			{plainNotes(notes).map((note) => (
				<Text className={styles.muted} key={note}>
					{note}
				</Text>
			))}
		</div>
	);
}

// What the small window above the game shows, all of it in sight at once: what the player has to do, the shop a line a
// card, and their own layers with the squad's sum. The rest is on the page.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "../messages.ts";
import { type Board, NUMERALS } from "../rules/board.ts";
import { together } from "../rules/gain.ts";
import { HIDDEN_LAYERS, layersOf, specialRounds } from "../rules/now.ts";
import { Face, Sign } from "./face.tsx";
import { Line, type Said } from "./line.tsx";
import { ageOf, CardFacts, cardsOf, Gift, type Shown } from "./shop.tsx";
import styles from "./squad.module.css";

interface Props {
	readonly board: Board;
	readonly shown: Shown | undefined;
	readonly said: Said | undefined;
	readonly gift: readonly string[] | null;
	onTook(operator: string | null): void;
	onOpen(operator: string): void;
}
export function Small({ board, shown, said, gift, onTook, onOpen }: Props) {
	const { t } = useMessages(messages);
	const { match, mine, mode, expected } = board;
	const facts = [
		mine?.now?.round == null ? "" : t("round", mine.now.round),
		mine?.now?.life == null ? "" : t("life", mine.now.life),
		shown?.now.level == null ? "" : t("level", shown.now.level),
		shown?.now.upgrade == null ? "" : t("upgrade", shown.now.upgrade),
		shown?.now.funds == null ? "" : t("funds", shown.now.funds),
		shown === undefined ? "" : ageOf(shown, t),
	].filter((part) => part !== "");
	const active = mine?.now?.bonds.filter((one) => one.active) ?? [];
	const own = mine && expected.get(mine.person);
	const sum = match.seats.reduce((all, { now }) => all + layersOf(now), 0);
	const goal = match.brief.alone ? HIDDEN_LAYERS.alone : HIDDEN_LAYERS.together;
	const more = together([...expected.values()]);
	return (
		<div className={styles.small} data-small="">
			{said?.isCall ? <Line said={said} /> : null}
			{gift === null ? null : <Gift board={board} offered={gift} onTook={onTook} />}
			{facts.length === 0 ? null : <p className={styles.muted}>{facts.join(" · ")}</p>}
			{shown === undefined ? null : (
				<ul className={styles.smallCards} data-old={shown.isOld}>
					{cardsOf(board, shown.now).map(({ operator, place }) => (
						<li key={place}>
							<button data-card={operator.id} onClick={() => onOpen(operator.id)} type="button">
								<Face operator={operator} size={36} />
								<span className={styles.name}>
									{operator.name} <small>{NUMERALS[operator.tier]}</small>
								</span>
								<small>{operator.bonds.map((id) => board.bonds.get(id)?.name ?? "").join(" ")}</small>
								<CardFacts board={board} operator={operator} />
							</button>
						</li>
					))}
				</ul>
			)}
			{active.length === 0 ? null : (
				<ul className={styles.strip}>
					{active.map(({ bond, count }) => {
						const gain = own?.bonds.get(bond);
						return (
							<li data-active key={bond}>
								<Sign id={bond} />
								{board.bonds.get(bond)?.name ?? bond}
								{count === null ? null : <b>{count}</b>}
								{gain === undefined ? null : <small>{t("gain", gain.least, gain.most)}</small>}
							</li>
						);
					})}
				</ul>
			)}
			<p>
				{[
					specialRounds(mode).hidden === undefined ? "" : t("squadLayers", sum, goal),
					more.most === 0 ? "" : t("roundGain", t("gain", more.least, more.most)),
				]
					.filter((part) => part !== "")
					.join(" · ")}
			</p>
		</div>
	);
}

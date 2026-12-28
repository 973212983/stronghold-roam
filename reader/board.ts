// The match on the reading page and in its small window: the shop's facts and the squad's layers, for a player with one
// screen. The whole of it is on the squad's page.
import type { PersonId } from "@earendil-works/pi-roam/v1";
import type { Match, Now, Placed, Seat, Standing } from "../contract.ts";
import { type Board, boardOf, NUMERALS } from "../rules/board.ts";
import { type Range, together } from "../rules/gain.ts";
import { isNearElite } from "../rules/held.ts";
import { HIDDEN_LAYERS, layersOf, specialRounds } from "../rules/now.ts";
import { copiesOf, leftOf } from "../rules/pool.ts";
import type { Operator, Season } from "../season.ts";
import { button, element, joined, say } from "./parts.ts";

export function giftParts(
	season: Season,
	offered: readonly string[],
	took: (operator: string | null) => void,
): HTMLElement[] {
	const known = season.operators.filter(({ id }) => offered.includes(id));
	return [
		element(
			"section",
			{ className: "gift" },
			element("p", {}, say.gift),
			element(
				"div",
				{ className: "actions" },
				...known.map(({ id, name }) => button(name, () => took(id))),
				button(say.skip, () => took(null), "quiet"),
			),
		),
	];
}

export function boardParts(
	season: Season,
	match: Match,
	person: PersonId,
	standings: readonly Standing[],
): HTMLElement[] {
	const board = boardOf(season, match, person, standings);
	if (board === undefined) return [];
	const now = board.mine?.now ?? null;
	return [...(now === null ? [] : [shopPart(board, now)]), teamPart(board)];
}

/** The same for the small window, all of it in sight at once: the shop, the player's own layers and the squad's sum. */
export function smallParts(
	season: Season,
	match: Match,
	person: PersonId,
	standings: readonly Standing[],
): HTMLElement[] {
	const board = boardOf(season, match, person, standings);
	if (board === undefined) return [];
	const { mine, mode, expected } = board;
	const now = mine?.now ?? null;
	const facts = [
		now?.round == null ? "" : say.round(now.round),
		now?.life == null ? "" : say.life(now.life),
		now?.level == null ? "" : say.level(now.level),
		now?.upgrade == null ? "" : say.upgrade(now.upgrade),
		now?.funds == null ? "" : say.funds(now.funds),
	];
	const more = together([...expected.values()]);
	const squad = [
		specialRounds(mode).hidden === undefined ? "" : squadText(match),
		more.most === 0 ? "" : say.roundGain(gainText(more)),
	];
	return [
		element("p", { className: "muted" }, joined(facts)),
		element(
			"ul",
			{ className: "cards" },
			...(now === null ? [] : cardsOf(board, now).map((one) => cardPart(board, one))),
		),
		...(mine === undefined ? [] : [stripPart(board, mine)]),
		element("p", {}, joined(squad)),
	];
}

/** The operators of a shop from the left, as on the screen: the reader counts from the right. */
const cardsOf = (board: Board, now: Now): Operator[] =>
	now.cards.toReversed().flatMap((id) => (id === null ? [] : (board.operators.get(id) ?? [])));

function shopPart(board: Board, now: Now): HTMLElement {
	const cards = cardsOf(board, now);
	const facts = [
		now.level === null ? "" : say.level(now.level),
		now.upgrade === null ? "" : say.upgrade(now.upgrade),
		now.funds === null ? "" : say.funds(now.funds),
	];
	return element(
		"section",
		{},
		element("h2", {}, say.shop, " ", element("small", {}, joined(facts))),
		cards.length === 0
			? element("p", { className: "muted" }, say.noCards)
			: element("ul", { className: "cards" }, ...cards.map((operator) => cardPart(board, operator))),
	);
}

function cardPart({ mine, hands, pool, bonds }: Board, operator: Operator): HTMLElement {
	const own = mine === undefined ? 0 : (hands.get(mine.person)?.get(operator.id) ?? 0);
	const others = (pool.held.get(operator.id) ?? 0) - own;
	const left = leftOf(pool, operator);
	const card = element(
		"li",
		{},
		element("strong", {}, operator.name, " ", element("small", {}, NUMERALS[operator.tier] ?? "")),
		element("small", {}, operator.bonds.map((id) => bonds.get(id)?.name ?? "").join(" ")),
		element(
			"span",
			{},
			element("span", { className: own > 0 ? "some" : "" }, say.you(own)),
			pool.together ? element("span", { className: others > 0 ? "some" : "" }, say.mates(others)) : null,
			element(
				"span",
				{ className: !operator.own && left <= 3 ? "few" : "" },
				operator.own ? say.isOwn : say.left(left, copiesOf(operator.tier, pool.together)),
			),
			isNearElite(own) ? element("span", { className: "near" }, say.nearElite) : null,
		),
	);
	card.dataset.card = operator.id;
	return card;
}

const gainText = ({ least, most }: Range) => say.gain(least, most);
const squadText = ({ seats, brief }: Match) =>
	say.squadLayers(
		seats.reduce((all, { now }) => all + layersOf(now), 0),
		brief.alone ? HIDDEN_LAYERS.alone : HIDDEN_LAYERS.together,
	);

/** A player's active bonds with their layers. */
function stripPart({ bonds, expected }: Board, { person, now }: Seat): HTMLElement {
	const own = expected.get(person);
	return element(
		"span",
		{ className: "strip" },
		...(now?.bonds.filter((one) => one.active) ?? []).map(({ bond, count }) => {
			const gain = own?.bonds.get(bond);
			return element(
				"span",
				{},
				joined([bonds.get(bond)?.name ?? bond, count === null ? "" : String(count)], " "),
				gain === undefined ? null : element("small", {}, ` ${gainText(gain)}`),
			);
		}),
	);
}

function teamPart(board: Board): HTMLElement {
	const { match, mine, mode, expected } = board;
	const more = together([...expected.values()]);
	const seats = match.seats.toSorted((a, b) => Number(b === mine) - Number(a === mine));
	return element(
		"section",
		{},
		element("h2", {}, say.team),
		specialRounds(mode).hidden === undefined ? null : element("p", {}, squadText(match)),
		more.most === 0 ? null : element("p", {}, say.roundGain(gainText(more))),
		element("ul", {}, ...seats.map((seat) => seatPart(board, seat))),
	);
}

const ARROWS = { right: "→", up: "↑", left: "←", down: "↓" } as const;
/** Who stands on the player's own board, row by row from the farthest: so they see what was recognised. */
function standsPart({ operators }: Board, { field, bench }: Placed): HTMLElement {
	const nameOf = (id: string | null) => (id === null ? "？" : (operators.get(id)?.name ?? "？"));
	const rows = [...Map.groupBy(field, ({ row }) => row)].toSorted(([a], [b]) => b - a);
	const lines = rows.map(([, row]) =>
		row
			.toSorted((a, b) => a.col - b.col)
			.map(({ operator, faces }) => nameOf(operator) + (faces === null ? "" : ARROWS[faces]))
			.join(" "),
	);
	return element(
		"small",
		{ className: "stands" },
		joined([lines.join(" / "), bench.length === 0 ? "" : `${say.bench} ${bench.map(nameOf).join(" ")}`]),
	);
}

function seatPart(board: Board, seat: Seat): HTMLElement {
	const { mine, expected } = board;
	const placed = seat === mine ? board.placed.get(seat.person) : undefined;
	const own = expected.get(seat.person);
	const { now } = seat;
	const facts = [
		now?.round == null ? "" : say.round(now.round),
		now?.level == null ? "" : say.level(now.level),
		now?.life == null ? "" : say.life(now.life),
	];
	const uncounted = [...(own?.open ?? []), ...((own?.unknown ?? 0) > 0 ? [say.stoodUnknown(own!.unknown!)] : [])];
	return element(
		"li",
		{ className: "seat" },
		element("strong", {}, seat === mine ? `${seat.name} ${say.isYou}` : seat.name),
		element("small", {}, joined(facts) || say.noScreen),
		stripPart(board, seat),
		own === undefined || own.most === 0 ? null : element("small", {}, say.roundGain(gainText(own))),
		placed === undefined || placed.field.length + placed.bench.length === 0 ? null : standsPart(board, placed),
		seat !== mine || uncounted.length === 0 ? null : element("small", {}, say.notCounted(uncounted.join("、"))),
	);
}

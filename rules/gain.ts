// The layers a player may add between now and the next rest: from the traits of whom they hold, for the bonds that are
// active now. A range, never a guess: the low end is what is certain once the rest ends, the high end the limits the
// game writes on the traits. Where their screen told who stands where (`Placed`), it goes by that; else it is counted as
// if everyone they hold stood on the board, and what hangs on places is named, not counted.
import type { Placed, Seat } from "../contract.ts";
import type { Bond, Gain, Gains, Operator } from "../season.ts";

export interface Range {
	readonly least: number;
	readonly most: number;
}
export interface BondGain extends Range {
	/** Who adds to it: an operator's name, or a bond's. */
	readonly from: readonly (Range & { readonly name: string })[];
}
export interface Expected extends Range {
	readonly bonds: ReadonlyMap<string, BondGain>;
	/** Those who add more than can be told from here. */
	readonly open: readonly string[];
	/** How many on the board nobody knew, where it goes by the board; `undefined`: it goes by the hand. */
	readonly unknown: number | undefined;
}

/** Three of a kind are one elite operator (`upgradeNum` of the game's tables). */
export const ELITE = 3;

/** The most operators on the board (`maxBattleChessCnt`). */
const BOARD_MAX = 8;

/** A bond that adds layers by what happens on the field. */
const ADDS_ITSELF = /叠加[^，；\n]*盟约层数/;
/** Its operators swallow who stands in front of them, for as many layers as that one's tier (阿戈尔). */
export const SWALLOWS = /吞噬身前一格干员[\s\S]*叠加等于被吞噬者等阶的盟约层数/;

interface Season {
	readonly operators: ReadonlyMap<string, Operator>;
	readonly bonds: ReadonlyMap<string, Bond>;
}
/** What is added up: from whom, for which bond. */
interface Sum {
	add(bond: string, name: string, range: Range): void;
	readonly found: ReadonlyMap<string, readonly (Range & { readonly name: string })[]>;
	/** The active bond with the most layers. */
	readonly top: string;
	readonly active: ReadonlySet<string>;
}

function sumFor(seat: Seat): Sum | undefined {
	const layered = seat.now?.bonds.filter(({ active, count }) => active && count !== null) ?? [];
	if (layered.length === 0) return undefined;
	const active = new Set(layered.map(({ bond }) => bond));
	const top = layered.reduce((best, one) => (one.count! > best.count! ? one : best)).bond;
	const found = new Map<string, (Range & { readonly name: string })[]>();
	return {
		found,
		top,
		active,
		add(bond, name, { least, most }) {
			if (!active.has(bond) || most <= 0) return;
			const before = found.get(bond) ?? [];
			const same = before.find((one) => one.name === name);
			const one = { name, least: least + (same?.least ?? 0), most: most + (same?.most ?? 0) };
			found.set(bond, same === undefined ? [...before, one] : before.map((other) => (other === same ? one : other)));
		},
	};
}

function told({ found }: Sum, open: readonly string[], unknown: number | undefined): Expected | undefined {
	const sumOf = (all: Iterable<Range>): Range => {
		let [least, most] = [0, 0];
		for (const one of all) [least, most] = [least + one.least, most + one.most];
		return { least, most };
	};
	const each = new Map([...found].map(([bond, from]) => [bond, { ...sumOf(from), from }]));
	return each.size === 0 && open.length === 0
		? undefined
		: { ...sumOf(each.values()), bonds: each, open: [...new Set(open)], unknown };
}

export function expectedOf(seat: Seat, season: Season, placed?: Placed): Expected | undefined {
	const sum = sumFor(seat);
	if (sum === undefined) return undefined;
	return placed !== undefined && isTelling(placed) ? byBoard(seat, season, placed, sum) : byHand(seat, season, sum);
}

/** Most of who stands there must be known: things have signs like operators, and a few are always in doubt. */
function isTelling({ field }: Placed): boolean {
	const known = field.filter(({ operator }) => operator !== null).length;
	return known > 0 && known * 2 >= field.length;
}

function byHand(seat: Seat, { operators, bonds }: Season, sum: Sum): Expected | undefined {
	const open: string[] = [];
	const held = seat.hand.flatMap(({ operator: id, count }) => {
		const operator = operators.get(id);
		return operator === undefined ? [] : [{ operator, count }];
	});
	for (const { operator, count } of held) {
		if (operator.gains === undefined) continue;
		const { ordinary, elite } = operator.gains;
		// The strongest first: a second one of a kind is often on the bench, so only the high end counts it.
		const pieces: Gains[] = [
			...Array.from({ length: Math.floor(count / ELITE) }, () => elite),
			...Array.from({ length: count % ELITE }, () => ordinary),
		];
		for (const [k, { known }] of pieces.entries())
			for (const { bonds: to, least, most, to: other, of } of known) {
				if (other === "members") {
					const members = held.filter((one) => of !== undefined && one.operator.bonds.includes(of));
					const pieces = members.reduce((sum, { count: n }) => sum + Math.floor(n / ELITE) + (n % ELITE), 0);
					for (const bond of Array.isArray(to) ? (to as readonly string[]) : [])
						sum.add(bond, operator.name, { least: 0, most: most * Math.min(BOARD_MAX, pieces) });
				}
				if (other !== undefined) continue;
				for (const bond of to === "own" ? operator.bonds : to === "top" ? [sum.top] : to)
					sum.add(bond, operator.name, { least: k === 0 ? least : 0, most });
			}
		if (pieces.some((piece) => piece.open)) open.push(operator.name);
	}
	for (const id of sum.active) {
		const bond = bonds.get(id);
		if (bond !== undefined && ADDS_ITSELF.test(bond.effect)) open.push(bond.name);
		if (bond?.gives === undefined) continue;
		const { layers, members, more } = bond.gives;
		const known = held.filter(({ operator }) => operator.bonds.includes(id)).length;
		for (const to of sum.active) sum.add(to, bond.name, { least: layers, most: known >= members ? more : layers });
	}
	return told(sum, open, undefined);
}

type Way = NonNullable<Placed["field"][number]["faces"]>;
export const STEPS: Readonly<Record<Way, readonly [number, number]>> = {
	right: [1, 0],
	up: [0, 1],
	left: [-1, 0],
	down: [0, -1],
};

/** Whether those of one kind are elite ones: three copies are one. `undefined` where some may be and others not. */
export function eliteOf(seat: Seat, placed: Placed, id: string): boolean | undefined {
	const seen = [...placed.field.map(({ operator }) => operator), ...placed.bench];
	const count = seat.hand.find(({ operator }) => operator === id)?.count ?? 0;
	const elites = Math.floor(count / ELITE);
	if (count > 0 && elites === 0) return false;
	return elites >= seen.filter((one) => one === id).length ? true : undefined;
}

/** One who stands on the board. */
interface Piece {
	readonly operator: Operator;
	/** As an ordinary operator, an elite one, or either while that isn't known. */
	readonly gains: readonly Gains[];
	readonly col: number;
	readonly row: number;
	readonly faces: Way | null;
}

/** A trait that does what the next one's does stops somewhere: two may look at each other. */
const COPIES_MAX = 4;

function byBoard(seat: Seat, { operators, bonds }: Season, placed: Placed, sum: Sum): Expected | undefined {
	/** Three copies are one elite: with fewer on the board than bought, it is told which they are. */
	const gainsFor = ({ id, gains }: Operator): readonly Gains[] => {
		if (gains === undefined) return [];
		const elite = eliteOf(seat, placed, id);
		return elite === undefined ? [gains.ordinary, gains.elite] : [elite ? gains.elite : gains.ordinary];
	};
	const known = (id: string | null) => (id === null ? undefined : operators.get(id));
	const field = placed.field.flatMap(({ operator: id, col, row, faces }): Piece[] => {
		const operator = known(id);
		return operator === undefined ? [] : [{ operator, gains: gainsFor(operator), col, row, faces }];
	});
	const bench = placed.bench.flatMap((id) => known(id) ?? []);
	const unknown = placed.field.length - field.length;
	const open: string[] = [];

	/** Who stands next to one; `"unknown"` where nobody can say. */
	const beside = ({ col, row, faces }: Piece, to: "front" | "behind"): Piece | "unknown" | undefined => {
		if (faces === null) return field.length + unknown > 1 ? "unknown" : undefined;
		const [dx, dy] = STEPS[faces];
		const by = to === "front" ? 1 : -1;
		const isThere = (one: { readonly col: number; readonly row: number }) =>
			one.col === col + dx * by && one.row === row + dy * by;
		return field.find(isThere) ?? (placed.field.some(isThere) ? "unknown" : undefined);
	};
	/** The limit of what one adds in battle, as far as others may raise it. */
	const raised = (piece: Piece, most: number): number => {
		let [add, factor] = [0, 0];
		for (const other of field) {
			if (other === piece) continue;
			for (const { whose, bonds: only, add: more, factor: times } of other.gains.at(-1)?.raises ?? []) {
				const isMeant =
					whose === "around"
						? Math.abs(other.col - piece.col) <= 1 && Math.abs(other.row - piece.row) <= 1
						: whose === "front"
							? beside(other, "front") === piece
							: piece.operator.bonds.some((bond) => other.operator.bonds.includes(bond));
				if (!isMeant || (only !== undefined && !only.some((bond) => piece.operator.bonds.includes(bond)))) continue;
				[add, factor] = [add + more, factor + times];
			}
		}
		return Math.ceil(most * (1 + factor) + add);
	};
	/** How many of what a trait counts there are: those who are known, and with everyone who isn't. */
	const counted = (piece: Piece, { of }: NonNullable<Gain["each"]>, to: Gain["bonds"]): readonly [number, number] => {
		if (of === "bench") return [bench.length, placed.bench.length];
		if (of === "field") return [field.length, placed.field.length];
		const inRow = ({ row }: { readonly row: number }) => row === piece.row;
		if (of === "row") return [field.filter(inRow).length, placed.field.filter(inRow).length];
		const members = field.filter(({ operator }) => operator.bonds.includes(to[0]!));
		const tiers = new Set(members.map(({ operator }) => operator.tier)).size;
		return [tiers, tiers + unknown];
	};

	/** How often one may add to a bond in battle: until their limits are reached, and no more after that. */
	const timesOf = (piece: Piece): ReadonlyMap<string, number> | undefined => {
		const times = new Map<string, number>();
		for (const giver of field)
			for (const gain of giver.gains.at(-1)?.known ?? []) {
				if (gain.in !== "battle" || gain.to === "bench") continue;
				const isTheirs =
					gain.to === "members"
						? piece.operator.bonds.includes(gain.of ?? "")
						: gain.handed === true
							? beside(giver, "front") === piece
							: giver === piece;
				if (!isTheirs) continue;
				if (gain.step === undefined) return undefined;
				const other =
					gain.to === undefined || gain.to === "members" || gain.handed === true ? piece : beside(piece, gain.to);
				if (other === "unknown") return undefined;
				if (other === undefined) continue;
				const count = Math.ceil(raised(piece, gain.most) / gain.step);
				for (const bond of gain.bonds === "own"
					? other.operator.bonds
					: gain.bonds === "top"
						? [sum.top]
						: gain.bonds)
					times.set(bond, (times.get(bond) ?? 0) + count);
			}
		return times;
	};

	/** What one adds with a trait of its own, or of who stands in front. */
	const addOf = (piece: Piece, gains: Gains, into: Sum["add"], left = COPIES_MAX): void => {
		const { operator } = piece;
		const own = new Set<string>();
		for (const gain of gains.known) {
			let { least, most } = gain;
			if (gain.each !== undefined) {
				const [sure, all] = counted(piece, gain.each, gain.bonds).map((n) =>
					Math.min(gain.most, gain.each!.many * n),
				);
				[least, most] = [gain.each.certain ? sure! : 0, all!];
			}
			if (gain.to === "bench") {
				for (const { bonds: theirs } of bench)
					for (const bond of theirs) into(bond, operator.name, { least, most });
				if (bench.length < placed.bench.length) open.push(operator.name);
				continue;
			}
			if (gain.to === "members") {
				for (const other of field) {
					if (!other.operator.bonds.includes(gain.of ?? "")) continue;
					const theirs =
						gain.bonds === "own" ? other.operator.bonds : gain.bonds === "top" ? [sum.top] : gain.bonds;
					for (const bond of theirs) into(bond, operator.name, { least, most: raised(other, most) });
				}
				continue;
			}
			if (gain.to !== undefined) {
				const other = beside(piece, gain.to);
				if (other === "unknown") open.push(operator.name);
				if (other === undefined || other === "unknown") continue;
				if (gain.in === "battle") most = raised(gain.handed === true ? other : piece, most);
				// A bond both of them have may get it once or twice: the game's words leave that open.
				for (const bond of other.operator.bonds)
					into(bond, operator.name, { least: own.has(bond) ? 0 : least, most });
				continue;
			}
			if (gain.in === "battle") most = raised(piece, most);
			for (const bond of gain.bonds === "own" ? operator.bonds : gain.bonds === "top" ? [sum.top] : gain.bonds) {
				own.add(bond);
				into(bond, operator.name, { least, most });
			}
		}
		if (gains.echo !== undefined) {
			const front = beside(piece, "front");
			const times = front === "unknown" || front === undefined ? undefined : timesOf(front);
			if (front !== undefined && times === undefined) open.push(operator.name);
			for (const [bond, count] of times ?? []) into(bond, operator.name, { least: 0, most: count * gains.echo });
		}
		if (gains.vague === true) open.push(operator.name);
		if (gains.copies !== true || left === 0) return;
		const front = beside(piece, "front");
		if (front === "unknown") open.push(operator.name);
		if (front === undefined || front === "unknown") return;
		const [theirs, strongest] = [front.gains[0], front.gains.at(-1)];
		if (theirs === undefined) return;
		// Of one who may be elite, the least is an ordinary operator's and the most an elite one's.
		const known = theirs.known.flatMap((gain, i): Gain[] => {
			const { most, each } = strongest?.known[i] ?? gain;
			const so = each === undefined ? {} : { each: { ...each, certain: each.certain && theirs === strongest } };
			return gain.in === "rest" ? [{ ...gain, most, ...so }] : [];
		});
		const copies = theirs.copies === true ? { copies: true as const } : {};
		addOf(piece, { known, open: false, ...copies }, into, left - 1);
	};
	/** One that is an ordinary operator or an elite one adds anything between the two. */
	const addBetween = (name: string, add: ((into: Sum["add"]) => void)[]): void => {
		const all = add.map((one) => {
			const sums = new Map<string, Range>();
			one((bond, _name, { least, most }) => {
				const before = sums.get(bond) ?? { least: 0, most: 0 };
				sums.set(bond, { least: before.least + least, most: before.most + most });
			});
			return sums;
		});
		for (const bond of new Set(all.flatMap((sums) => [...sums.keys()]))) {
			const ranges = all.map((sums) => sums.get(bond) ?? { least: 0, most: 0 });
			sum.add(bond, name, {
				least: Math.min(...ranges.map(({ least }) => least)),
				most: Math.max(...ranges.map(({ most }) => most)),
			});
		}
	};

	for (const piece of field)
		addBetween(
			piece.operator.name,
			piece.gains.map((gains) => (into) => addOf(piece, gains, into)),
		);
	for (const operator of bench) {
		const away = { operator, gains: [], col: Number.NaN, row: Number.NaN, faces: null };
		addBetween(
			operator.name,
			gainsFor(operator).map(
				({ known }) =>
					(into) =>
						addOf(away, { known: known.filter((gain) => gain.away === true), open: false }, into),
			),
		);
	}
	for (const id of sum.active) {
		const bond = bonds.get(id);
		if (bond === undefined) continue;
		const members = field.filter(({ operator }) => operator.bonds.includes(id));
		if (SWALLOWS.test(bond.effect)) {
			const fronts = members.map((piece) => ({ piece, front: beside(piece, "front") }));
			for (const { piece, front } of fronts) {
				if (front === "unknown") open.push(bond.name);
				if (front === undefined || front === "unknown") continue;
				// Who is swallowed, or wanted by two of them, may leave one without.
				const isContested = fronts.some(
					(other) =>
						other.piece !== piece && (other.front === piece || other.front === front || front === other.piece),
				);
				const { tier } = front.operator;
				sum.add(id, bond.name, { least: isContested ? 0 : tier, most: tier });
			}
		} else if (ADDS_ITSELF.test(bond.effect)) open.push(bond.name);
		if (bond.gives === undefined) continue;
		const { layers, members: needed, more } = bond.gives;
		const have = new Set(members.map(({ operator }) => operator.id)).size;
		const range = {
			least: have >= needed ? more : layers,
			most: have + unknown >= needed ? more : layers,
		};
		for (const to of sum.active) sum.add(to, bond.name, range);
	}
	return told(sum, open, unknown);
}

/** What a squad may add together, as far as its players' screens were read. */
export function together(all: readonly (Expected | undefined)[]): Range {
	return all.reduce<Range>(
		(sum, one) => ({ least: sum.least + (one?.least ?? 0), most: sum.most + (one?.most ?? 0) }),
		{ least: 0, most: 0 },
	);
}

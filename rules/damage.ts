// What a player's board is to the damage calculator (`../dps/worker.ts`): who stands there, as ordinary or elite ones,
// the active bonds with their layers and members, and what hangs on places: who stands by a 灵巧 operator, and whom an
// 阿戈尔 one swallows. What the screen doesn't tell is left open, not guessed.
import type { DamageAsk, Placed, Training } from "../contract.ts";
import type { Operator } from "../season.ts";
import type { Board } from "./board.ts";
import { eliteOf, STEPS, SWALLOWS } from "./gain.ts";

/** How far the player's own operators are raised: the mode makes them stronger for it, and no screen shows it. */
export interface Raised {
	readonly training: Training;
	/** 0 to 5: one less than the game counts. */
	readonly potential: number;
}
export const USUAL: Raised = { training: "two60", potential: 5 };

/** One on the board, and how the calculator is asked for them. */
export interface Hitter {
	readonly key: string;
	readonly operator: Operator;
	/** Ordinary, elite, or either where that isn't known. */
	readonly elites: readonly boolean[];
	/** Swallowed as the battle begins. */
	readonly isEaten: boolean;
	/** Which of the pieces asked about each of `elites` is. */
	readonly ask: readonly number[];
}
export interface Hitting {
	readonly ask: DamageAsk;
	readonly hitters: readonly Hitter[];
	/** How many on the board nobody knew. */
	readonly unknown: number;
	/** An 阿戈尔 operator whose prey isn't certain: its attack is counted without. */
	readonly isOpen: boolean;
}

/** The bond whose operators quicken who stands beside them, and all around from its layers' first step on. */
const BESIDE = "skillfulShip";

type Piece = Placed["field"][number] & { readonly known: Operator };

export function hittingOf(board: Board, { training, potential }: Raised): Hitting | undefined {
	const { mine, match, mode, operators, bonds } = board;
	const placed = mine && board.placed.get(mine.person);
	const { leader } = match.brief;
	if (mine === undefined || placed === undefined || leader === null) return undefined;
	const field = placed.field.flatMap((one): Piece[] => {
		const known = one.operator === null ? undefined : operators.get(one.operator);
		return known === undefined ? [] : [{ ...one, known }];
	});
	if (field.length === 0) return undefined;
	const eliteFor = (id: string) => eliteOf(mine, placed, id);
	const active = (mine.now?.bonds ?? []).filter((one) => one.active);
	const membersOf = (bond: string) => field.filter(({ known }) => known.bonds.includes(bond));

	const near = active.find(({ bond }) => bond === BESIDE);
	const reach =
		near !== undefined && (near.count ?? 0) >= (bonds.get(BESIDE)?.layerSteps[0] ?? Number.POSITIVE_INFINITY);
	const isNear = ({ col, row }: Piece) =>
		near !== undefined &&
		membersOf(BESIDE).some((one) => {
			const [dx, dy] = [Math.abs(one.col - col), Math.abs(one.row - row)];
			return Math.max(dx, dy) === 1 && (reach || dx + dy === 1);
		});

	/** Who swallows whom, where nothing about it is in doubt. */
	const eaten = new Map<Piece, Piece>();
	let isOpen = false;
	for (const { bond } of active) {
		if (!SWALLOWS.test(bonds.get(bond)?.effect ?? "")) continue;
		const eaters = membersOf(bond).map((piece) => {
			const step = piece.faces === null ? undefined : STEPS[piece.faces];
			const isFront = (one: { readonly col: number; readonly row: number }) =>
				step !== undefined && one.col === piece.col + step[0] && one.row === piece.row + step[1];
			const front = field.find(isFront);
			return { piece, front, isDoubt: step === undefined || (front === undefined && placed.field.some(isFront)) };
		});
		for (const { piece, front, isDoubt } of eaters) {
			const isContested = eaters.some(
				(other) =>
					other.piece !== piece && (other.front === piece || (front !== undefined && other.front === front)),
			);
			const isChain = eaters.some((other) => other.piece === front && other.front !== undefined);
			if (front !== undefined && !isContested && !isChain && eliteFor(front.known.id) !== undefined)
				eaten.set(piece, front);
			else if (isDoubt || front !== undefined) isOpen = true;
		}
	}
	const prey = new Set(eaten.values());

	/** The same asked twice is one question. */
	const pieces = new Map<string, DamageAsk["pieces"][number]>();
	const askFor = (piece: DamageAsk["pieces"][number]): number => {
		const key = JSON.stringify(piece);
		if (!pieces.has(key)) pieces.set(key, piece);
		return [...pieces.keys()].indexOf(key);
	};
	const hitters = field.map((piece): Hitter => {
		const { id } = piece.known;
		const elite = eliteFor(id);
		const elites = elite === undefined ? [false, true] : [elite];
		const isEaten = prey.has(piece);
		const front = eaten.get(piece);
		const eats = front === undefined ? null : { operator: front.known.id, elite: eliteFor(front.known.id) === true };
		return {
			key: `${piece.col},${piece.row}`,
			operator: piece.known,
			elites,
			isEaten,
			ask: isEaten ? [] : elites.map((one) => askFor({ operator: id, elite: one, isNear: isNear(piece), eats })),
		};
	});
	return {
		ask: {
			leader,
			mode: mode.id,
			training,
			potential,
			bonds: active.map(({ bond, count }) => ({
				bond,
				layers: count ?? 0,
				// It is active, so it has as many as that takes, seen or not.
				members: Math.max(
					bonds.get(bond)?.steps[0] ?? 0,
					new Set(membersOf(bond).map(({ known }) => known.id)).size,
				),
			})),
			pieces: [...pieces.values()],
		},
		hitters,
		unknown: placed.field.length - field.length,
		isOpen,
	};
}

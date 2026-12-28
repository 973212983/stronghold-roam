// A season of the mode as pages, server and tests use it: what the game's tables say (`core/season-of.ts` makes it), as
// plain data. Its ids are the game's own.

/** A bond (盟约): operators of one side or craft that get stronger together. */
export interface Bond {
	readonly id: string;
	readonly name: string;
	/** Whether it is one of the ten a lineup is built around (核心盟约). */
	readonly core: boolean;
	/** How many different members each of its steps needs: `[3, 6]`. */
	readonly steps: readonly number[];
	/** The layers at which it does more: `[40]`. */
	readonly layerSteps: readonly number[];
	/** Whether a match may leave it out. */
	readonly drawn: boolean;
	/** What it does; `{0}` stands for the first of the numbers that grow. */
	readonly effect: string;
	readonly grows: readonly Growth[];
	/** What it gives every active bond as a rest ends (助力): so many layers, and `more` from `members` members on. */
	readonly gives?: { readonly layers: number; readonly members: number; readonly more: number };
}
/**
 * The layers an operator's trait may add between now and the next rest, on the field: at least `least` where nothing
 * but its being there is asked, at most `most`, to each of `bonds` that is active.
 */
export interface Gain {
	/** `own`: the operator's bonds; `top`: the active one with the most layers. */
	readonly bonds: readonly string[] | "own" | "top";
	readonly least: number;
	readonly most: number;
	/**
	 * To whom, where that isn't the operator: who stands next to them as they face, everybody beside the board, or each
	 * member of the bond `of` on the board, the operator too.
	 */
	readonly to?: "front" | "behind" | "bench" | "members";
	readonly of?: string;
	/** It is theirs from then on: what raises their limits raises this one. */
	readonly handed?: true;
	/**
	 * So many for each of these, `most` at most: who stands in the operator's row, on the board, beside it, or the
	 * different tiers of the first of `bonds` on the board. `certain`: as soon as they stand there.
	 */
	readonly each?: {
		readonly of: "row" | "field" | "bench" | "tiers";
		readonly many: number;
		readonly certain: boolean;
	};
	/** It comes as a rest ends, or in battle, where others may raise its limit. */
	readonly in?: "rest" | "battle";
	/** In battle: how many at a time, until `most` is reached. */
	readonly step?: number;
	/** Also while the operator is beside the board. */
	readonly away?: true;
}
/** A trait that raises what others may add in battle. */
export interface Raise {
	/** Whose: who stands in front, on the eight tiles around, or anywhere with a bond of the operator's. */
	readonly whose: "front" | "around" | "sharing";
	/** Only those with one of these. */
	readonly bonds?: readonly string[];
	readonly add: number;
	readonly factor: number;
}
export interface Gains {
	readonly known: readonly Gain[];
	/** It adds more than `known` says without knowing who stands where. */
	readonly open: boolean;
	readonly raises?: readonly Raise[];
	/** So many more each time who stands in front adds layers in battle, beside their limit (阿米娅). */
	readonly echo?: number;
	/** It does what the trait of who stands in front does as a rest ends. */
	readonly copies?: true;
	/** It adds more, which nobody can tell even from the board. */
	readonly vague?: true;
}
export interface Growth {
	readonly base: number;
	readonly perLayer: number;
	/** The most it grows to; `0`: no end. */
	readonly max: number;
	readonly percent: boolean;
	readonly digits: number;
}

export interface Operator {
	/** The character: `char_4207_branch`. */
	readonly id: string;
	readonly name: string;
	/** 等阶, 1 to 6. */
	readonly tier: number;
	readonly price: number;
	readonly job: string;
	/** Stands on the ground, not on high places. */
	readonly ground: boolean;
	readonly bonds: readonly string[];
	/** 特质, as an ordinary operator and as an elite one. */
	readonly trait: string;
	readonly elite: string;
	/** As an ordinary operator and as an elite one; none in files made before there was such a thing. */
	readonly gains?: { readonly ordinary: Gains; readonly elite: Gains };
	/** Who the shop shows instead to a player who hasn't got them. */
	readonly standIn: string | null;
	/** Not in the shops: a strategy or an item gives it. */
	readonly given: boolean;
	/** One of the player's own (自选编队): only their own shop has it. */
	readonly own: boolean;
}

export interface Armour {
	readonly def: number;
	readonly res: number;
}

export interface Leader {
	readonly id: string;
	/** Its enemy, whose picture it has. */
	readonly enemy: string;
	readonly name: string;
	/** Only in the last round of a match that went very well (隐秘核心). */
	readonly hidden: boolean;
	/** By mode. */
	readonly life: Readonly<Record<string, number>>;
	/** As the game's list of enemies has it. */
	readonly def: number;
	readonly res: number;
	/** By mode, as its level there makes it; none where that couldn't be read. */
	readonly armour?: Readonly<Record<string, Armour>>;
	readonly notes: readonly string[];
}

/** A kind of enemy a match has more of (特训敌人). */
export interface Foe {
	readonly id: string;
	readonly name: string;
	readonly text: string;
	readonly picture: string;
	readonly enemies: readonly {
		readonly id: string;
		readonly name: string;
		readonly def: number;
		readonly res: number;
		readonly notes: readonly string[];
	}[];
}

export interface Mode {
	readonly id: string;
	readonly name: string;
	/** Whether it is played together (联合模拟). */
	readonly together: boolean;
	readonly difficulty: "standard" | "hard" | "harder" | "hardest" | null;
	/** The bonds it never has. */
	readonly without: readonly string[];
	readonly rounds: readonly {
		/** Cards to pick come before it (机变). */
		readonly cards: boolean;
		readonly leader: boolean;
	}[];
	/** The shop's levels: what the next one costs at first, and how many operators it shows. */
	readonly shop: readonly { readonly upgrade: number; readonly operators: number }[];
}

export interface Season {
	/** The game's resources it was read from. */
	readonly version: string;
	readonly name: string;
	readonly bonds: readonly Bond[];
	readonly operators: readonly Operator[];
	readonly leaders: readonly Leader[];
	readonly foes: readonly Foe[];
	readonly modes: readonly Mode[];
}

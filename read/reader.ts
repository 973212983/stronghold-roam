// Follows a match on the screen, picture after picture: a briefing once it is there, then the shop, and what the player
// takes from it. It keeps the little that one picture can't tell: where the game lies on the picture, and what the shop
// showed before.
import type { Placed } from "../contract.ts";
import { readBattle, type SeenBattle } from "./battle.ts";
import { readBriefing, type SeenBriefing } from "./briefing.ts";
import { choosingFrame, isChoosing, readLine, type SeenLine } from "./choosing.ts";
import { type Frame, findFrame, plainFrame } from "./frame.ts";
import type { Looks } from "./looks.ts";
import { type KeptFaces, People } from "./people.ts";
import type { Pixels } from "./pixels.ts";
import { readShop, type SeenShop } from "./shop.ts";
import { readStrip, type SeenLayers } from "./strip.ts";

export type Seen =
	| { readonly kind: "nothing" }
	| { readonly kind: "briefing"; readonly briefing: SeenBriefing }
	| {
			readonly kind: "shop";
			readonly shop: SeenShop;
			/** The player's bonds, at the top of the same picture. */
			readonly strip: readonly SeenLayers[];
			/** The operators just bought, one for each copy. */
			readonly bought: readonly string[];
			/** Who stands where above it; nothing while that isn't clear. */
			readonly placed?: Placed | undefined;
	  }
	/** The board of a rest with the shop put away. */
	| { readonly kind: "board"; readonly placed: Placed }
	/** The board while a choice is open: no shop, but the player's bonds and the match's line. */
	| { readonly kind: "choosing"; readonly line: SeenLine; readonly placed?: Placed | undefined }
	| { readonly kind: "battle"; readonly battle: SeenBattle }
	/** One of three operators to take, for three of a kind. */
	| { readonly kind: "gift"; readonly offered: readonly string[] };

const NOTHING: Seen = { kind: "nothing" };

/** Between two tries to find the game among bars around it, which take long; rarer after some in vain. */
const SEARCH_MS = 4_000;
const SEARCH_RARE_MS = 20_000;
const SEARCHES = 6;
/** Between two looks for the game elsewhere than where it was. */
const ELSEWHERE_MS = 3_000;

export class Reader {
	readonly #looks: Looks;
	#frame: Frame | undefined;
	#size = "";
	#searches = 0;
	#searchAt = 0;
	#elsewhereAt = 0;
	/** The shop as it last stood still, but for a gift shown over it. */
	#shop: SeenShop | undefined;
	/** The bonds seen with it. */
	#strip: readonly SeenLayers[] = [];
	#last: SeenShop | undefined;

	/** Who stands on the board, and how they look. */
	readonly people: People;

	constructor(looks: Looks, frames: ReadonlyMap<string, Frame> = new Map(), faces: KeptFaces = {}) {
		this.#looks = looks;
		this.people = new People(looks.tiers, faces);
		this.#frames = new Map(frames);
	}
	/** Where the game lay in pictures of a size: a window keeps its bars. */
	readonly #frames: Map<string, Frame>;
	get frames(): ReadonlyMap<string, Frame> {
		return this.#frames;
	}

	/** What `p` shows, taken `now` (in milliseconds). */
	read(p: Pixels, now: number): Seen {
		const shop = this.#shopOn(p, now);
		if (shop !== undefined) {
			const seen = this.#followed(shop, p);
			if (seen.kind !== "shop") return seen;
			this.people.bought(seen.bought, now);
			const placed = this.people.see(p, shop.frame, "shop", now);
			// Who stands there now is of the shop that is just coming.
			return { ...seen, placed: seen.shop === shop ? placed : undefined };
		}
		this.#last = undefined;
		const choosing = this.#frame === undefined ? choosingFrame(p, this.#looks) : this.#frame;
		if (choosing !== undefined && isChoosing(p, choosing)) {
			const line = readLine(p, this.#looks, choosing);
			return { kind: "choosing", line, placed: this.people.glance(p, choosing, now) };
		}
		const battle = this.#frame && readBattle(p, this.#looks, this.#frame);
		if (battle !== undefined) return { kind: "battle", battle };
		const briefing = readBriefing(p, this.#looks);
		if (briefing === undefined) {
			const placed = this.#frame && this.people.see(p, this.#frame, "board", now);
			return placed === undefined ? NOTHING : { kind: "board", placed };
		}
		this.#shop = undefined;
		this.people.begin();
		return { kind: "briefing", briefing };
	}

	#shopOn(p: Pixels, now: number): SeenShop | undefined {
		const size = `${p.width}x${p.height}`;
		if (size !== this.#size) {
			this.#size = size;
			this.#frame = this.#frames.get(size);
			this.#searches = 0;
			this.#searchAt = now + SEARCH_MS;
		}
		if (this.#frame !== undefined) {
			const shop = readShop(p, this.#looks, this.#frame);
			if (shop !== undefined) return shop;
			// The player's setting may have changed since, or the bars; most of the time there just is no shop.
			if (now < this.#elsewhereAt) return undefined;
			this.#elsewhereAt = now + ELSEWHERE_MS;
		}
		const plain = plainFrame(p, this.#looks);
		const shop = readShop(p, this.#looks, plain);
		if (shop !== undefined) return this.#keep(plain, shop);
		if (this.#frame !== undefined || now < this.#searchAt) return undefined;
		this.#searches++;
		this.#searchAt = now + (this.#searches < SEARCHES ? SEARCH_MS : SEARCH_RARE_MS);
		const found = findFrame(p, this.#looks);
		const there = found && readShop(p, this.#looks, found);
		return there && this.#keep(found!, there);
	}

	#keep(frame: Frame, shop: SeenShop): SeenShop {
		this.#frame = frame;
		this.#frames.set(this.#size, frame);
		return shop;
	}

	/**
	 * What changed in the shop. It counts once two pictures agree: cards slide in, and a hand may cover them. A purchase
	 * whose cards cost just what was paid counts at once: a quick player leaves no time for a second look.
	 */
	#followed(shop: SeenShop, p: Pixels): Seen {
		const last = this.#last;
		this.#last = shop;
		if (isGift(shop)) return { kind: "gift", offered: shop.cards.slice(0, GIFTS).map(({ operator }) => operator!) };
		const strip = readStrip(p, this.#looks, shop.frame);
		const quick = last === undefined || isGift(last) ? undefined : purchaseBetween(last, shop);
		if (quick?.isExact) {
			[this.#shop, this.#strip] = [shop, strip];
			return { kind: "shop", shop, strip, bought: quick.gone };
		}
		// All of a look is of one time: the layers of the next round never go with the shop of the last.
		if (last === undefined || !sameCards(last, shop))
			return this.#shop === undefined
				? { kind: "shop", shop, strip, bought: [] }
				: { kind: "shop", shop: this.#shop, strip: this.#strip, bought: [] };
		const slow = this.#shop && purchaseBetween(this.#shop, shop);
		[this.#shop, this.#strip] = [shop, strip];
		return { kind: "shop", shop, strip, bought: slow?.gone ?? [] };
	}
}

const sameCards = (a: SeenShop, b: SeenShop) =>
	a.cards.length === b.cards.length && a.cards.every(({ operator }, k) => operator === b.cards[k]!.operator);

const GIFTS = 3;
/** Three operators for nothing, and no other card: the shop lends its places to a gift. */
export const isGift = ({ cards }: SeenShop) =>
	cards.slice(0, GIFTS).every(({ operator, price }) => operator !== null && price === 0) &&
	cards.slice(GIFTS).every(({ operator, price }) => operator === null && price === undefined);

/**
 * What was bought between two looks at the shop: cards whose places are empty now, while the others stayed, and which
 * were paid for. A card that is only covered costs nothing. `isExact`: the funds went down by just what they cost.
 */
export function purchaseBetween(
	before: SeenShop,
	now: SeenShop,
): { readonly gone: readonly string[]; readonly isExact: boolean } | undefined {
	const gone: string[] = [];
	let cost: number | undefined = 0;
	for (const [k, card] of before.cards.entries()) {
		const same = now.cards[k];
		if (same === undefined) return undefined;
		if (card.operator === same.operator) continue;
		if (card.operator === null || same.operator !== null || same.price !== undefined) return undefined;
		gone.push(card.operator);
		cost = cost === undefined || card.price === undefined ? undefined : cost + card.price;
	}
	if (gone.length === 0) return undefined;
	const paid = before.funds === undefined || now.funds === undefined ? undefined : before.funds - now.funds;
	if (paid !== undefined && (paid <= 0 || paid < (cost ?? 0))) return undefined;
	return { gone, isExact: paid !== undefined && paid === cost };
}

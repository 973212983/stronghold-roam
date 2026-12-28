// What becomes of what is read: a briefing puts the person in its match, their shop and layers are told to the squad,
// and what they buy goes to their hand. Nobody presses anything for it.
import { useAction } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Battle, Brief, Match, Now, Placed, Seat } from "../contract.ts";
import type { Seen } from "../read/reader.ts";
import { type Fight, fought, leftOf } from "../rules/battle.ts";
import { briefOf } from "../rules/brief.ts";
import { isNext, UNKNOWN } from "../rules/match.ts";
import { filledIn, lineOf, nowOf, sameNow } from "../rules/now.ts";
import type { Season } from "../season.ts";
import type { Play } from "./props.ts";
import type { Records } from "./record.tsx";
import { screen } from "./screen.ts";
import type { Boards } from "./stands.tsx";

export interface Reading {
	/** Takes what a screenshot showed, as if the screen had. */
	readonly take: (seen: Seen) => "briefing" | "part" | "shop" | "nothing";
	/** A briefing is in sight, but not all of it. */
	readonly isPart: boolean;
	/** The person's own shop just now, also while nobody has seen the match's briefing. */
	readonly now: Now | null;
	/** Three operators, one of which the person took: the screen doesn't say which. */
	readonly gift: readonly string[] | null;
	readonly took: (operator: string | null) => void;
	readonly error: string | undefined;
}

/** Stands for a briefing nobody saw, in place of its key. */
const UNTOLD = "untold";
/** How long a match that was just begun may take to show on the page. */
const SETTLE_MS = 1_500;
const keyOf = ({ off, leader }: Brief) => JSON.stringify([off.toSorted(), leader]);

export function useReading(
	play: Play | undefined,
	season: Season | undefined,
	match: Match | undefined,
	seat: Seat | undefined,
	boards: Boards | undefined,
	records: Records | undefined,
): Reading {
	const { overlap, error } = useAction(play);
	const stands = useAction(boards);
	const fights = useAction(records);
	const fight = useRef<Fight | undefined>(undefined);
	/** The board told last, with its match. */
	const stood = useRef("");
	const [isPart, setPart] = useState(false);
	const [now, setNow] = useState<Now | null>(null);
	const [gift, setGift] = useState<readonly string[] | null>(null);
	/** The briefing told last: the same page is read many times over. */
	const begun = useRef("");
	const told = useRef<Now | null>(null);
	/** A match is being begun: until it is there, a shop seen meanwhile says nothing about whose it is. */
	const isBeginning = useRef(false);
	/** The gift that was answered: its page may stay on the screen for a while. */
	const answered = useRef("");

	/** `seen`: what the shop showed of a match that is only begun by it. */
	const begin = (brief: Brief, key: string, seen?: Now) => {
		if (play === undefined || begun.current === key) return;
		begun.current = key;
		told.current = null;
		isBeginning.current = true;
		const all = async (ctx: Parameters<typeof play.begin>[1]) => {
			const id = await play.begin(brief, ctx);
			if (seen !== undefined) await play.look({ match: id, now: seen }, ctx);
		};
		void overlap(all).then(({ kind }) => {
			if (kind === "failed" && begun.current === key) begun.current = "";
			setTimeout(() => {
				isBeginning.current = false;
			}, SETTLE_MS);
		});
	};
	const stand = (placed: Placed | undefined) => {
		if (placed === undefined || boards === undefined || match === undefined || seat === undefined) return;
		const key = JSON.stringify([match.id, placed]);
		if (key === stood.current) return;
		stood.current = key;
		void stands.overlap((ctx) => boards.plain.stand({ match: match.id, placed }, ctx));
	};
	const tellFight = (battle: Battle | undefined) => {
		if (battle === undefined || records === undefined || match === undefined || seat === undefined) return;
		void fights.overlap((ctx) => records.plain.fight({ match: match.id, battle }, ctx));
	};
	const take = (seen: Seen): ReturnType<Reading["take"]> => {
		if (seen.kind === "battle") {
			const next = fought(fight.current, seen.battle, performance.now());
			fight.current = next.fight;
			tellFight(next.tell);
			return "shop";
		}
		if (seen.kind === "briefing" || seen.kind === "shop" || seen.kind === "choosing") {
			tellFight(leftOf(fight.current));
			fight.current = undefined;
		}
		if (seen.kind === "briefing") {
			const brief = season && briefOf(season, seen.briefing);
			setPart(brief === undefined);
			if (brief === undefined || play === undefined) return "part";
			const key = keyOf(brief);
			if (key !== begun.current) setNow(null);
			begin(brief, key);
			return "briefing";
		}
		setPart(false);
		if (seen.kind === "gift") {
			const key = seen.offered.join();
			if (key !== answered.current) setGift((before) => (before?.join() === key ? before : seen.offered));
			return "shop";
		}
		if (seen.kind === "board") {
			stand(seen.placed);
			return "shop";
		}
		if (seen.kind !== "shop" && seen.kind !== "choosing") return "nothing";
		answered.current = "";
		const now = seen.kind === "shop" ? nowOf(seen.shop, seen.strip) : lineOf(seen.line, told.current);
		// A shop of a match nobody told of: the page came late, or the next match began unseen.
		const isNew = seat === undefined || isNext(seat, now);
		const next = filledIn(now, isNew ? null : told.current);
		setNow((before) => (sameNow(before, next) ? before : next));
		if (play === undefined) return "shop";
		if (isNew) {
			if (!isBeginning.current) begin(UNKNOWN, UNTOLD, next);
			return "shop";
		}
		if (match === undefined) return "shop";
		stand(seen.placed);
		if (begun.current === UNTOLD) begun.current = "";
		if (!sameNow(told.current, next)) {
			told.current = next;
			void overlap((ctx) => play.look({ match: match.id, now: next }, ctx));
		}
		if (seen.kind === "shop" && seen.bought.length > 0) {
			const changes = [...Map.groupBy(seen.bought, (id) => id)].map(([operator, copies]) => ({
				operator,
				by: copies.length,
			}));
			void overlap((ctx) => play.hold({ match: match.id, changes }, ctx));
		}
		return "shop";
	};

	const latest = useRef(take);
	useEffect(() => {
		latest.current = take;
	});
	const isReady = play !== undefined && season !== undefined;
	useEffect(() => (isReady ? screen.hear((seen) => latest.current(seen)) : undefined), [isReady]);

	const took = (operator: string | null) => {
		answered.current = gift?.join() ?? "";
		setGift(null);
		if (operator === null || match === undefined || play === undefined) return;
		void overlap((ctx) => play.hold({ match: match.id, changes: [{ operator, by: 1 }] }, ctx));
	};
	const stable = useCallback((seen: Seen) => latest.current(seen), []);
	return { take: stable, isPart, now, gift, took, error };
}

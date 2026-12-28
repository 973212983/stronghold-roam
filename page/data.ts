// The season's files on the page: fetched once for each version, and shared by everything that shows them.
import { useEffect, useState } from "react";
import type { DataStatus } from "../contract.ts";
import { strongholdPlugin } from "../plugin.ts";
import { type Looks, looksOf, type SentLooks } from "../read/looks.ts";
import type { Season } from "../season.ts";

/** A file's address: `art/bond-yanShip.png`. */
export const fileUrl = (path: string) => strongholdPlugin.route(path);
export const pictureOf = (kind: "bond" | "operator" | "leader" | "foe", id: string) => fileUrl(`art/${kind}-${id}.png`);

const fetched = new Map<string, Promise<unknown>>();
function json<T>(path: string): Promise<T> {
	let found = fetched.get(path);
	if (found === undefined) {
		found = fetch(fileUrl(path)).then((answer) => {
			if (!answer.ok) throw new Error(`${path}: ${answer.status}`);
			return answer.json();
		});
		// One that failed is asked for again by whoever wants it next.
		found.catch(() => fetched.delete(path));
		fetched.set(path, found);
	}
	return found as Promise<T>;
}

export interface SeasonFiles {
	readonly season: Season | undefined;
	/** What screens are read with; it comes a little later than the season when both are new. */
	readonly looks: Looks | undefined;
	readonly failed: boolean;
}
const NONE: SeasonFiles = { season: undefined, looks: undefined, failed: false };

export function useSeasonFiles(status: DataStatus | undefined): SeasonFiles {
	const [files, setFiles] = useState(NONE);
	const key = status?.key ?? null;
	const hasLooks = status?.looks ?? false;
	useEffect(() => {
		if (key === null) return;
		let isCurrent = true;
		const take = (part: Partial<SeasonFiles>) => {
			if (isCurrent) setFiles((now) => ({ ...now, ...part }));
		};
		const failed = () => take({ failed: true });
		const read = json<Season>(`${key}/season.json`);
		read.then((season) => take({ season, failed: false }), failed);
		if (hasLooks)
			Promise.all([json<SentLooks>(`${key}/looks.json`), read]).then(
				([sent, season]) => take({ looks: looksOf(sent, season) }),
				failed,
			);
		return () => {
			isCurrent = false;
		};
	}, [key, hasLooks]);
	return files;
}

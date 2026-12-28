// Reads decoded game data without trusting its shape: a field the game renamed or dropped answers empty, never a crash.
export type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };
type Step = string | number;

export function at(value: Json | undefined, ...path: readonly Step[]): Json | undefined {
	let now = value;
	for (const step of path) {
		if (now === null || typeof now !== "object") return undefined;
		now = (now as { readonly [step: Step]: Json })[step];
	}
	return now;
}

export function text(value: Json | undefined, ...path: readonly Step[]): string {
	const found = at(value, ...path);
	return typeof found === "string" ? found : "";
}

export function num(value: Json | undefined, ...path: readonly Step[]): number {
	const found = at(value, ...path);
	return typeof found === "number" ? found : 0;
}

export function list(value: Json | undefined, ...path: readonly Step[]): readonly Json[] {
	const found = at(value, ...path);
	return Array.isArray(found) ? found : [];
}

export function entries(value: Json | undefined, ...path: readonly Step[]): readonly (readonly [string, Json])[] {
	const found = at(value, ...path);
	return found !== null && typeof found === "object" && !Array.isArray(found) ? Object.entries(found) : [];
}

export const isTrue = (value: Json | undefined, ...path: readonly Step[]) => at(value, ...path) === true;

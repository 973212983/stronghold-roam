import type { ThingViewProps } from "@earendil-works/pi-roam/v1/web";
import type { SquadKind } from "../contract.ts";
import type { Place } from "./place.ts";

/** What the squad's page reads: there from its first render. */
export const SQUAD_READ = ["matches", "name"] as const;
export type SquadProps = Pick<
	ThingViewProps<typeof SquadKind, typeof SQUAD_READ, Place>,
	"held" | "workspace" | "thing" | "route"
>;
/** What a person may do who takes part. */
export type Play = NonNullable<SquadProps["held"]["can"]["play"]>;

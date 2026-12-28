// Where in the squad's page the person is, as its address says: at the match, among those before, or in one of them. So
// Back leads through them one by one, and a reload stays.
import type { RouteShape, ViewRoute } from "@earendil-works/pi-roam/v1/web";

export type Place =
	| { readonly kind: "match" }
	| { readonly kind: "before" }
	| { readonly kind: "played"; readonly match: string };

const BEFORE = "before";
export const placeRoute: RouteShape<Place> = {
	parse: ([first, match, ...more]) => {
		if (first === undefined) return { value: { kind: "match" }, inner: [] };
		if (first !== BEFORE || more.length > 0) return undefined;
		return { value: match === undefined ? { kind: "before" } : { kind: "played", match }, inner: [] };
	},
	format: (place) => (place.kind === "match" ? [] : place.kind === "before" ? [BEFORE] : [BEFORE, place.match]),
};
export type PlaceRoute = ViewRoute<Place>;

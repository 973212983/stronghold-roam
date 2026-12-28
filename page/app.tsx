// The app: the Pi's one squad, found and shown as its own view shows it.
import { Text } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	type AppProps,
	ErrorLine,
	useMessages,
	useThing,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { type SquadId, SquadKind } from "../contract.ts";
import { messages } from "../messages.ts";
import type { Place, PlaceRoute } from "./place.ts";
import { SQUAD_READ } from "./props.ts";
import { SquadScreen } from "./squad.tsx";

const INFO = ["info"] as const;

export function StrongholdPage({ route }: AppProps<Place>) {
	const { t } = useMessages(messages);
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	// The built-in invite asks about the place by its own id; who isn't let in to the Pi itself has only its alias.
	const place = pi.kind === "ready" ? pi.held.data.info.workspace : PI_WORKSPACE;
	const squads = useThings(place, { kind: SquadKind });
	const squad = squads.kind === "ready" ? squads.rows[0]?.thing : undefined;
	if (squads.kind === "failed") return <ErrorLine text={squads.error} />;
	if (squads.kind === "unavailable") return <Text>{squads.why ?? t("notAvailable")}</Text>;
	return squad === undefined || pi.kind === "loading" ? (
		<Text>{t("loading")}</Text>
	) : (
		<Squad place={place} route={route} thing={squad as SquadId} />
	);
}

interface Props {
	readonly place: WorkspaceId;
	readonly thing: SquadId;
	readonly route: PlaceRoute;
}
function Squad({ place, thing, route }: Props) {
	const { t } = useMessages(messages);
	const hold = useThing(SquadKind, place, thing, SQUAD_READ);
	switch (hold.kind) {
		case "loading":
			return <Text>{t("loading")}</Text>;
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "unavailable":
			return <Text>{hold.why ?? t("notAvailable")}</Text>;
	}
	return <SquadScreen held={hold.held} route={route} thing={thing} workspace={place} />;
}

// The page's side: the squad's view (what an invited friend opens), and the app that shows the Pi's one squad.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, PolicyIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { SquadKind, SquadView, StrongholdApp } from "./contract.ts";
import { messages } from "./messages.ts";
import { StrongholdPage } from "./page/app.tsx";
import { placeRoute } from "./page/place.ts";
import { SQUAD_READ } from "./page/props.ts";
import { SquadScreen } from "./page/squad.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, SquadKind, {
		title: messages.message("kind"),
		icon: PolicyIcon,
		views: [
			{
				id: SquadView,
				title: messages.message("view"),
				area: "main",
				component: SquadScreen,
				read: SQUAD_READ,
				route: placeRoute,
			},
		],
	});
	appView(self, {
		id: StrongholdApp,
		title: messages.message("app"),
		icon: PolicyIcon,
		component: StrongholdPage,
		route: placeRoute,
	});
	self.contribute(Translations, messages.translations);
});

// Before the squad knows a match: share the game's window (a computer), hand over a screenshot (a phone), or tap in what
// is left out. Whoever comes first does it for all four.
import { Button, Heading, Text } from "@earendil-works/elanor-react";
import { ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "../messages.ts";
import { isWhole, LEFT_OUT } from "../rules/brief.ts";
import { bondsOf } from "../rules/field.ts";
import type { Bond, Season } from "../season.ts";
import { ApartButton, ApartNote, type Desk } from "./apart.tsx";
import { BondChips } from "./bonds.tsx";
import type { Play } from "./props.ts";
import { needsHttps, type Way } from "./screen.ts";
import styles from "./squad.module.css";

interface Props {
	readonly season: Season;
	readonly play: Play | undefined;
	readonly way: Way;
	readonly desk: Desk | undefined;
	/** The window is shared already: what is needed now is the briefing. */
	readonly isShared: boolean;
	onShare(): void;
	onPicture(): void;
}
export function Start({ season, play, way, desk, isShared, onShare, onPicture }: Props) {
	const { t } = useMessages(messages);
	const [isByHand, setByHand] = useState(false);
	if (play === undefined) return <Text>{t("waiting")}</Text>;
	const canShare = way !== "none";
	const how = canShare ? "startShare" : needsHttps() ? "startHttps" : "startPhone";
	return (
		<section className={styles.start}>
			<Heading level={2} size={3}>
				{t(isShared ? "sharedTitle" : canShare ? "startTitle" : "pictureTitle")}
			</Heading>
			<Text>{t(isShared ? "sharedNote" : how)}</Text>
			{way === "apart" && !isShared ? <ApartNote desk={desk} /> : null}
			<div className={styles.actions}>
				{isShared ? null : way === "here" ? (
					<Button onClick={onShare}>{t("share")}</Button>
				) : way === "apart" && desk !== undefined ? (
					<ApartButton desk={desk} />
				) : null}
				<Button hierarchy={canShare ? "secondary" : "primary"} onClick={onPicture}>
					{t("picture")}
				</Button>
				<Button aria-expanded={isByHand} hierarchy="tertiary" onClick={() => setByHand(!isByHand)}>
					{t("byHand")}
				</Button>
			</div>
			<Text className={styles.muted}>{t("private")}</Text>
			{isByHand ? <ByHand play={play} season={season} /> : null}
		</section>
	);
}

/** The bonds left out, tapped one by one; the last one needed starts the match by itself. */
function ByHand({ season, play }: { readonly season: Season; readonly play: Play }) {
	const { t } = useMessages(messages);
	const modes = season.modes.filter(({ together }) => together);
	const [id, setId] = useState(modes.at(-1)?.id);
	const [off, setOff] = useState<readonly string[]>([]);
	const action = useAction(play);
	const mode = modes.find((one) => one.id === id);
	if (mode === undefined) return null;
	const goal = mode.without.length === 0 ? LEFT_OUT.all : LEFT_OUT.some;
	const bonds = bondsOf(season, mode).filter(({ drawn }) => drawn);
	const cores = bonds.filter(({ core }) => core);
	const others = bonds.filter(({ core }) => !core);
	const press = ({ id: bond, core }: Bond) => {
		const next = off.includes(bond) ? off.filter((one) => one !== bond) : [...off, bond];
		const many = next.filter((one) => (core ? cores : others).some((other) => other.id === one)).length;
		if (many > (core ? goal.core : goal.other)) return;
		setOff(next);
		if (isWhole(season, mode, next))
			void action.run((ctx) => play.begin({ off: next, mode: mode.id, alone: false, leader: null, foes: [] }, ctx));
	};
	const count = (group: readonly Bond[]) => off.filter((one) => group.some((bond) => bond.id === one)).length;
	return (
		<div className={styles.byHand}>
			<fieldset className={styles.chips}>
				<legend>{t("mode")}</legend>
				{modes.map((one) => (
					<button
						aria-pressed={one.id === id}
						className={styles.chip}
						key={one.id}
						onClick={() => {
							setId(one.id);
							setOff([]);
						}}
						type="button"
					>
						{one.name}
					</button>
				))}
			</fieldset>
			{goal.core === 0 ? null : (
				<BondChips bonds={cores} label={t("tapCores", count(cores), goal.core)} off={off} onPress={press} />
			)}
			<BondChips bonds={others} label={t("tapOthers", count(others), goal.other)} off={off} onPress={press} />
			<ErrorLine text={action.error} />
		</div>
	);
}

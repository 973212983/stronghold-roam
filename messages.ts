// The texts as Pi's pages and its server take them.
import { strongholdPlugin } from "./plugin.ts";
import { en, zh } from "./words.ts";

export const messages = strongholdPlugin.messages({ en, "zh-Hans": zh });

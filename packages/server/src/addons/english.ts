// Every text of the app in English, keyed by the Russian in the code: the console's, the Foundry module's and the
// server's. A community language translates these; the i18n test keeps them complete.
import { EN_MESSAGES } from '@skald/shared';
import { EN as CONSOLE } from '../../../web/src/lang/en.ts';
import { EN as MODULE } from '../../../foundry-module/src/lang/en.ts';

export const ENGLISH: Readonly<Record<string, string>> = { ...EN_MESSAGES, ...CONSOLE, ...MODULE };

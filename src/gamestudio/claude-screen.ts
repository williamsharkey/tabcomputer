/** Claude Code's screens, read from a terminal's text (2.1.x): the Game Studio's agents and Game Feed's sign-in */
export const CLAUDE_SIGNIN = /Select login method|Paste code here|Opening browser to sign in|Browser didn't open/i;
/** First-run screens with nothing to decide (the text style's default, "Login successful", security notes, trusting the folder): Enter, once each */
export const CLAUDE_ONWARD: Array<[string, RegExp]> = [['theme', /Choose the text style/i], ['login-ok', /Login successful/i], ['security', /Security notes/i], ['trust', /Quick safety check|trust this folder|Do you trust the files/i]];
export const CLAUDE_WORKING = /esc to interrupt/i;
export const CLAUDE_READY = /\? for shortcuts|^[\s│|]*❯[\s│|]*$/m;

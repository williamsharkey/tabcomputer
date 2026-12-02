// What the Game Studio says to its agents (src/desktop/apps/gamestudio.ts, src/gamestudio/studio.ts),
// in one place so the scenario evals (skills/eval/run-scenarios.mjs) say exactly the same.

/** The game folder's CLAUDE.md: every agent reads it each turn, so it stays short */
export const CLAUDE_MD = `# A tabgame game

A three.js game for tabcomputer's Game Studio. Read the \`tabgame\` skill before changing a file, and your role's skill (\`game-master\`, \`game-gameplay\`, \`game-art\`, \`game-sound\`, \`game-music\`, \`game-level\`, \`game-ui\`, \`game-errors\`, \`game-watcher\`). PROMPT.md, when there is one, is what the player asked for. Test every change with \`game test .\`; it must exit 0. The running game updates by itself when you save a file; \`game refresh\` rebuilds the level when a change is too big for that.
`;

/** Which files each role owns */
export const ROLE_FILES = {
  master: 'the whole game', gameplay: 'systems/move, systems/gameplay, tunables', art: 'prefabs.js, style.json', sound: 'sfx.js', music: 'music.js',
  level: 'setup.js', ui: 'systems/ui', errors: 'fixes and signals.json filters', watcher: 'signals.json watches',
};

/**
 * Tools a game agent never uses: left out of every model call (about 3,000 tokens each, 15%
 * of a call's context; measured 2026-12-01 with Claude Code 2.1.316)
 */
export const UNUSED_TOOLS = ['WebFetch', 'WebSearch', 'NotebookEdit', 'Task', 'Agent', 'TodoWrite', 'ExitPlanMode', 'EnterPlanMode', 'KillShell', 'BashOutput', 'SlashCommand'];

/**
 * The model game agents run on. Measured in a tab on 2026-12-02 ("too hard, make it easier" on
 * Mole Daddy, current skills): Haiku 11.5 s and 1¢, Sonnet 9.1 s and 17¢, Opus 17 s and 33¢, all
 * the same result; the ten scenarios (skills/eval/RESULTS.md) pass on Haiku. /model in the panel
 * switches a session.
 */
export const MODEL = 'haiku';

/** An agent's appended system prompt (the reply rule is here too: a skill's alone was read as "a short list") */
export const systemPrompt = (role) => `You are the ${role} agent of this tabgame game. Use the tabgame skill and the game-${role} skill. You own: ${ROLE_FILES[role]}. Test every change with: game test . The player is playing the game while you work: reply in 1-3 plain sentences (what changed, what to try), with no lists, headings, file names or test output.`;

/** Go's first message to the master agent: the prompt and where the game starts from */
export const goMessage = (want, picks) => picks.length
  ? `Make this game: ${want} (also in PROMPT.md). It starts from the ${picks.join(' + ')} preset${picks.length > 1 ? 's, already combined here' : ''} and is running in the studio right now; each file you save updates it live. Read the game-master skill first, change the game step by step so it plays as asked, and test each step with game test .`
  : `Make this game: ${want} (also in PROMPT.md). The folder is empty: write the whole game. It runs in the studio as you save files. Read the game-master skill first and test each step with game test .`;

/** PROMPT.md */
export const promptFile = (want, picks) => `# What the player asked for\n\n${want}\n\n${picks.length ? `Started from the ${picks.join(' + ')} preset${picks.length > 1 ? 's, already combined in this folder' : ''}.` : 'Started from an empty folder.'}\n`;

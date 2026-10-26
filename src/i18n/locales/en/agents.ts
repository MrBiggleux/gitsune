import type { Messages } from '../../index';

/** “Agents” view: Copilot cloud agent tasks, Claude Code sessions. */
export const agents: Messages['agents'] = {
  title: 'Agents',
  toolbarTitle: 'Cloud agents: GitHub Copilot tasks and Claude Code sessions',
  back: 'Back to the graph',
  new: 'New task',
  refresh: 'Refresh',
  loading: 'Loading…',
  start: 'Start',
  prompt: 'Task',
  promptPlaceholder:
    'Describe the work to hand to the agent: what to do, where, and how to check it.',
  started: 'Task handed to GitHub Copilot: it shows up in the list.',
  claudeStarted: 'Claude Code session started in a terminal: follow its setup there.',
  claudeDone: 'Command finished: you can close this window.',
  startFailed: 'Could not start the task',
  detailFailed: 'Could not read the task',
  states: {
    queued: 'Queued',
    in_progress: 'In progress',
    completed: 'Completed',
    failed: 'Failed',
    idle: 'Idle',
    waiting_for_user: 'Waiting for you',
    timed_out: 'Timed out',
    cancelled: 'Cancelled',
  },
  copilot: {
    name: 'GitHub Copilot',
    title: 'GitHub Copilot (cloud agent)',
    unsupported:
      'A GitHub remote and a GitHub account in Gitsune (Settings › Accounts) are needed to see and hand tasks to the Copilot cloud agent.',
    empty: 'No task handed to the Copilot cloud agent on this repository.',
    open: 'On GitHub',
    session: 'Session {n}',
    usage: '{amount} {unit}',
    base: 'Base branch',
    model: 'Model',
    modelAuto: 'GitHub’s choice',
    customAgent: 'Custom agent',
    customAgentHint: 'name (.github/agents)',
    createPr: 'Open a pull request at the end',
    note: 'The agent works on GitHub, in its own branch; the task counts toward your Copilot plan. API in preview: a fine-grained token with the “Agent tasks” permission may be needed.',
  },
  claude: {
    name: 'Claude Code',
    title: 'Claude Code (cloud sessions)',
    note: 'Sessions found in recent commits (“Claude-Session:” line): no API lists them, follow their status on claude.ai.',
    empty: 'No Claude Code session in recent commits.',
    open: 'On claude.ai',
    commits: {
      one: '{count} commit',
      other: '{count} commits',
    },
    missing:
      'Claude Code (the “claude” CLI) was not found: install it and sign in (`claude auth login`) to start a cloud session from Gitsune.',
    startNote:
      'Gitsune opens a terminal on the repository and runs “claude --cloud”: the session starts from branch “{branch}” as it is on GitHub.',
    unpushed:
      'This branch has unpushed commits (or no upstream): push it first, otherwise the session won’t see them.',
  },
};

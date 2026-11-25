import type { Messages } from '../../index';

/** AI helpers: settings (provider, model, key) and commit message writing. */
export const assist: Messages['assist'] = {
  intro:
    'Gitsune can write your commit messages, explain a commit, review your changes before committing, suggest conflict resolutions and write your hooks and skills, with the model of your choice. Nothing is sent until you ask, and only what the request needs (staged diff, commit, conflicts or script).',
  provider: 'Provider',
  enabled: 'AI features',
  enabledDesc:
    'AI helpers, skills and assistant files editors. When off, nothing AI-related appears in Gitsune and nothing is sent (the default).',
  policyOff:
    'AI features are turned off on this machine by the {variable} rule, set by your administrator.',
  policyLocal:
    'Machine rule {variable}=local: only the local model is allowed; the assistant (coding agents) and online services are turned off.',
  providerDesc: 'The provider only receives what you ask it to process.',
  providers: {
    anthropic: 'Claude (Anthropic)',
    openai: 'ChatGPT (OpenAI)',
    gemini: 'Gemini (Google)',
    copilot: 'GitHub Copilot',
    local: 'Local model',
    compatible: 'OpenAI compatible endpoint',
  },
  model: 'Model',
  modelDesc:
    'Price per million tokens (input / output), billed by the provider to your account. A commit message uses a few thousand.',
  modelHints: {
    fast: 'Fastest and cheapest',
    balanced: 'Fast and sharper',
    capable: 'Most capable',
  },
  key: 'API key',
  keyDesc: 'Stored in the system keychain, never in a file.',
  keyNotes: {
    openai: 'An OpenAI API key, billed per use: a ChatGPT subscription does not include one.',
    gemini:
      'A Gemini API key, created in Google AI Studio. Launch prices: Google raises them late 2026 (Flash and Argon).',
  },
  keySaved: 'Key stored in the keychain',
  createKey: 'Create a key',
  save: 'Save',
  verify: 'Verify',
  remove: 'Remove the key',
  verified: 'Valid key',
  saved: 'Key saved',
  removed: 'Key removed',
  checkFailed: 'Key not verified',
  saveFailed: 'Could not save the key',
  commit: {
    generate: 'Write the message with AI',
    stop: 'Writing: click to stop',
    setup: 'AI helpers to set up (Settings › AI)',
    nothingStaged: 'Stage some changes first',
    failed: 'Could not write the message',
    replaceTitle: 'Replace the message?',
    replaceMessage: 'The message already typed will be replaced by the one the AI suggests.',
    replace: 'Replace',
    truncated: {
      one: 'Diff too long: {count} file was only sent as a summary ({files})',
      other: 'Diff too long: {count} files were only sent as a summary ({files})',
    },
  },
  local: {
    server: 'Server',
    serverDesc:
      'App that runs the model on your machine. Start its local server (LM Studio: Developer tab › Start Server; Ollama: starts with the app).',
    custom: 'Other (enter the address)',
    url: 'API address',
    checking: 'Connecting to the server…',
    reachable: {
      one: 'Server reachable: {count} model available',
      other: 'Server reachable: {count} models available',
    },
    connected: {
      one: 'Local server reachable: {count} model',
      other: 'Local server reachable: {count} models',
    },
    test: 'Test',
    download: 'Download {name}',
    modelDesc: 'Model downloaded on the server, picked from the list or typed in.',
    modelPlaceholder: 'Choose a model',
    noModels:
      'No model on this server: download one (Qwen3 or Gemma 3 for instance), then click “Test”.',
    unknownModel:
      'The server does not offer this model: pick one from the list (or load it in the server).',
    note: 'Nothing leaves your machine and no key is needed. A local model is slower and less accurate than an online one: Gitsune sends it a shorter diff, and a context window of at least 8,000 tokens (a server setting) is recommended.',
  },
  compatible: {
    urlDesc:
      'OpenAI compatible “Chat Completions” endpoint (Azure OpenAI, Mistral, OpenRouter, a company gateway…), with your personal key.',
    examples: 'Examples: {list}',
    connected: {
      one: 'Endpoint reachable: {count} model',
      other: 'Endpoint reachable: {count} models',
    },
    testFailed: 'Could not test the endpoint',
    modelDesc:
      'Name of the model at this provider; “Test” lists those it offers (and checks the key).',
    note: 'The request goes to this address with your key, stored in the system keychain. Prices and data retention are those of this provider.',
  },
  mcp: {
    title: 'MCP server',
    enabled: 'Gitsune MCP server',
    enabledDesc:
      'Lets Claude Code, GitHub Copilot, VS Code… look up the repositories known to Gitsune (the names and labels you gave them, status, branches, latest commits), read-only. When off, the server refuses to start.',
    add: 'Add to an assistant',
    copy: 'Copy',
    copied: 'Configuration copied',
    tools: 'Tools (read-only):',
    writeTools: 'Write tools (confirmed in Gitsune)',
    writeToolsDesc:
      'Assistants can also ask to create a branch, check out, commit, stash, fetch, pull or push. Gitsune opens the repository and asks you to confirm each request, then runs it like its own operations. Gitsune must be open.',
    writeToolsList: 'Write tools:',
    request: {
      title: '{client} asks for an operation',
      someone: 'A coding assistant',
      intro: 'Request received by Gitsune’s MCP server, on the repository:',
      allow: 'Allow',
      refuse: 'Refuse',
      more: {
        one: '{count} more request waiting',
        other: '{count} more requests waiting',
      },
      message: 'Message',
      tools: {
        createBranch: 'Create the branch {name} from {from}',
        createBranchHere: 'Create the branch {name} from the current position',
        andCheckout: 'and check it out',
        checkout: 'Check out the branch {branch}',
        commit: 'Commit the staged changes',
        commitAll: 'Stage all changes, then commit them',
        stash: 'Stash the current changes',
        stashUntracked: 'Stash the current changes, untracked files included',
        fetch: 'Fetch from the remotes',
        pull: 'Pull the current branch',
        push: 'Push the branch {branch}',
        pushCurrent: 'Push the current branch',
        open_repository: 'Open the repository in Gitsune',
      },
    },
    targets: {
      claude: {
        name: 'Claude Code',
        desc: 'Run this command once in a terminal: the server is then available in all your projects.',
      },
      copilot: {
        name: 'GitHub Copilot CLI',
        desc: 'Put this in ~/.copilot/mcp-config.json (or add it with /mcp add in Copilot CLI).',
      },
      vscode: {
        name: 'VS Code (Copilot)',
        desc: 'Put this in VS Code’s mcp.json (“MCP: Open User Configuration” command) or in .vscode/mcp.json.',
      },
      other: {
        name: 'Others (Claude Desktop, Cursor…)',
        desc: '“mcpServers” format shared by most MCP clients.',
      },
    },
  },
  copilot: {
    cli: 'GitHub Copilot CLI',
    detecting: 'Looking for the CLI…',
    installed: 'Version {version} installed: Gitsune runs it for each request.',
    missing: 'Not found: install it, then click “Look again”.',
    install: 'Install',
    detect: 'Look again',
    login: 'Sign-in',
    loginDesc:
      'With your GitHub account and its Copilot subscription (personal or business): Gitsune never sees a token. A GitHub CLI (gh) session works too.',
    loginButton: 'Sign in',
    switchAccount: 'Switch account',
    connected: 'Signed in',
    disconnected: 'Not signed in',
    notConnected: 'No sign-in found.',
    viaLogin:
      'Signed in to GitHub as @{login} (copilot login); if the token has expired, Gitsune will tell you on the first request.',
    viaConfig: 'Signed in to GitHub (token in the Copilot CLI configuration).',
    viaGh: 'Signed in through the GitHub CLI (gh) session as @{login}.',
    viaEnv:
      'Identified by the {variable} environment variable, which takes precedence over any signed-in account.',
    loggingIn: 'Waiting for authorization…',
    deviceTitle: 'Enter this code on GitHub',
    deviceHint:
      'Code copied and GitHub page opened: paste it, then authorize GitHub Copilot CLI. Gitsune updates once access is granted.',
    copyCode: 'Copy the code',
    codeCopied: 'Code copied',
    openDevice: 'Open GitHub',
    loggedIn: 'GitHub Copilot CLI signed in',
    loginFailed: 'Could not sign in: run “copilot login --device-code” in a terminal',
    modelDesc:
      '“auto” lets Copilot choose; otherwise a model of your subscription (the CLI’s /model command lists them).',
    note: 'Each request counts toward your Copilot subscription usage. The model has no tools: it reads and changes nothing on your machine.',
  },
  explain: {
    action: 'Explain with AI',
    title: 'AI explanation',
    stop: 'Stop',
    again: 'Explain again',
    close: 'Close the explanation',
    writing: 'Reading the commit…',
    failed: 'Could not explain the commit',
    truncated: {
      one: '{count} file was only read as a summary (commit too long).',
      other: '{count} files were only read as a summary (commit too long).',
    },
  },
  branch: {
    action: 'Explain with AI',
    title: 'Branch {branch}',
    subtitle: 'Compared to {base}',
    noBase: 'Latest commits of the branch',
    writing: 'Reading the branch…',
    note: 'The branch’s commits and its diff since the common ancestor are sent to the chosen model.',
    failed: 'Could not explain the branch',
    truncated: {
      one: '{count} file was only read as a summary (diff too long).',
      other: '{count} files were only read as a summary (diff too long).',
    },
  },
  review: {
    action: 'Review with AI',
    title: 'AI review',
    subtitle: '{count} staged files',
    stop: 'Stop',
    again: 'Review again',
    writing: 'Reviewing the staged changes…',
    nothingStaged: 'Stage some changes first',
    failed: 'Could not review',
    note: 'Only the staged diff is sent to Claude. Its remarks are leads: check them before fixing.',
    truncated: {
      one: '{count} file was only reviewed as a summary (diff too long): {files}',
      other: '{count} files were only reviewed as a summary (diff too long): {files}',
    },
  },
  conflicts: {
    action: 'Suggest with AI',
    actionTitle: 'Claude suggests a resolution for each conflict of the file',
    stop: 'Stop',
    choice: 'AI',
    choiceTitle: 'Keep the AI suggestion',
    acceptAll: 'Keep the AI suggestions',
    proposal: 'AI suggestion',
    writing: 'Analysing the conflicts…',
    failed: 'Could not suggest a resolution',
    none: 'No usable suggestion received',
    omitted: {
      one: '{count} conflict was too long to send: resolve it by hand.',
      other: '{count} conflicts were too long to send: resolve them by hand.',
    },
  },
  write: {
    generate: 'Write',
    stop: 'Stop',
    close: 'Close AI help',
    writing: 'Writing…',
    setup: 'AI assistance is not set up yet (provider and API key).',
    openSettings: 'Open Settings › AI',
  },
  hook: {
    open: 'Write with AI',
    title: 'What should this hook do?',
    placeholder:
      'E.g. reject the commit if a staged file contains “console.log” — or, for an existing script: add a check of the message format',
    desc: 'The current script and your request are sent to the chosen model. Its proposal replaces the editor content: review it before saving.',
    proposed: 'Script proposed by AI: review it before saving.',
    undo: 'Back to the previous script',
    failed: 'Could not write the script',
  },
  doc: {
    open: 'Write with AI',
    skillTitle: 'What should this skill do?',
    skillPlaceholder:
      'E.g. review a pull request against our conventions (tests, naming, security) — or, for an existing skill: add an example',
    fileTitle: 'What should this file say?',
    filePlaceholder:
      'E.g. describe the build and test commands and our naming conventions — or: shorten this section',
    desc: 'The current content and your request are sent to the chosen model. Its proposal replaces the editor text: review it before saving.',
    proposed: 'Text proposed by AI: review it before saving.',
    undo: 'Back to the previous text',
    failed: 'Could not write it',
  },
};

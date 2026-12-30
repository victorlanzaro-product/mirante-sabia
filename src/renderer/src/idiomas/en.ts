import type { Texts } from './textos'

export const en: Texts = {
  top: {
    tabsLabel: 'Project areas',
    tabs: { ade: 'Work', office: 'Office' },
    demo: 'Sample data',
    project: (name) => `Project ${name}`,
    nextRequest: (shortcut) => `Go to the next request (${shortcut})`,
    requests: (count) => `${count} ${count === 1 ? 'request' : 'requests'}`,
    activity: 'Activity',
    settings: 'Settings'
  },
  language: {
    title: 'Language',
    meta: 'Applies to this computer and is saved',
    note: 'The English translation is in progress: some screens still appear in Portuguese. The Mirante language does not change your code.'
  },
  tools: {
    ready: (version) => version ? `ready (${version})` : 'ready',
    simulated: 'ready (simulated)',
    missing: 'not found on this computer. To install it:',
    signedOut: 'you still need to sign in:',
    outdated: (path) => path ? `old version. Mirante uses the copy at ${path}. To update that copy:` : 'old version. To update it:',
    failed: 'I could not check it. Check again; if it keeps failing, open the tool in your terminal to see what happens.',
    checking: 'checking…',
    unchecked: 'not checked yet',
    desktopOnly: 'you can check it in the desktop app',
    readOnly: 'Chat and reading only for now.',
    marks: { ready: 'ready', todo: 'needs action', failed: 'error', checking: 'checking', desktopOnly: 'desktop app only' },
    copy: 'Copy',
    copied: 'Copied',
    openInTerminal: 'Open in terminal'
  },
  git: {
    missing: 'Git is missing on this computer. It keeps every version of the project and separates the agents’ work from your folder. Run this command in the Mac Terminal:',
    missingWindows: 'Git is missing on this computer. It keeps every version of the project and separates the agents’ work from your folder. Install Git for Windows:',
    after: 'An Apple window will ask to install it. When it finishes, come back here. You do not need to reopen Mirante.',
    afterWindows: 'Download the installer, finish setup, and come back here. You do not need to reopen Mirante.',
    downloadWindows: 'Open the Git for Windows page',
    recheck: 'Check again',
    checking: 'Checking…',
    still: 'I still cannot find Git. If the installation is running, wait for it to finish and check again.'
  },
  review: {
    adjustNotice: 'When you request changes, the agent goes back to work right away and uses your AI account.'
  },
  office: {
    agents: 'agents',
    agentsEmpty: 'agents · talk to Mirante to get started',
    active: 'active',
    freePlaces: (count: number) => count === 1 ? 'free spot' : 'free spots',
    filterLabel: 'Filter Office spots',
    all: 'All',
    working: 'Working',
    waiting: 'Waiting for you',
    clearings: 'Office clearings',
    clearing: (number: number) => `Clearing ${number}`,
    freePlace: 'Free spot',
    create: '+ Create agent',
    createHere: 'Create an agent in this free spot',
    waitingLongest: 'waiting for you the longest',
    closePanel: 'Close panel',
    idleTitle: 'Tell me what you need',
    idleSubtitle: 'Start a conversation with Mirante'
  },
  privacy: {
    title: 'Privacy and feedback',
    subtitle: 'What stays on your computer, what leaves it, and how to reach us.',
    tabs: { privacy: 'Privacy', feedback: 'Feedback' },
    lead: 'Mirante collects nothing. Your code, conversations, passwords and project names never reach us.',
    demoOnly: 'Available in the installed app.',
    retry: 'Try again',
    factsTitle: 'Where everything goes',
    facts: [
      { title: 'Your code', before: 'Stays in the project folder. When an agent works, ', strong: 'excerpts go to the AI you connected', after: '.' },
      { title: 'Your conversations', before: 'The history stays on this computer. What you write ', strong: 'goes to the AI you connected', after: ', so don’t paste passwords in the conversation.' },
      { title: 'Accounts and passwords', before: 'You sign in through the AI tool itself. Mirante never sees or stores the password.' },
      { title: 'History', before: 'Stays on this computer only. You can see and delete it.' },
      { title: 'GitHub', before: 'When you ask to download, send or publish a project, with your own account. If you open a pull request (PR) from Mirante, it checks that PR’s progress on its own until the PR is closed.' }
    ],
    ai: {
      title: 'AIs connected now',
      meta: 'They receive conversations and code excerpts',
      text: 'Each company handles what it receives under its own rules.',
      rules: (company) => `Read ${company}’s rules`,
      rulesError: 'I couldn’t open the browser. The rules are at this address:',
      loading: 'Checking connected AIs…',
      noneTitle: 'No AI connected',
      noneText: 'For now, no conversation and no code leaves this computer.',
      noneAction: 'Connect an AI',
      errorTitle: 'I couldn’t check which AIs are connected',
      errorText: 'Everything written above still applies.'
    },
    data: {
      title: 'Your data on this computer',
      history: 'This project’s history',
      historyText: 'Conversations, tasks and audit log.',
      openFolder: 'Open the folder',
      openFolderError: 'I couldn’t open the folder.',
      delete: 'Delete history…',
      deleteBlocked: 'Stop the work in progress to delete.',
      confirmTitle: (project) => `Delete the history of ${project}?`,
      confirmText: 'This project’s conversations, tasks and audit log will be gone from Mirante. Your code doesn’t change. This can’t be undone.',
      confirmPending: (count) => count === 1
        ? '1 delivery hasn’t been added to the project yet. Its folder stays on this computer, but Mirante will no longer show that delivery.'
        : `${count} deliveries haven’t been added to the project yet. Their folders stay on this computer, but Mirante will no longer show those deliveries.`,
      confirmYes: 'Delete history',
      confirmNo: 'Keep it',
      deleting: 'Deleting…',
      deleted: 'History deleted. Your code didn’t change.',
      oldCopiesTitle: 'An old copy may still contain this text.',
      oldCopiesBefore: 'It is in the data folder and may also hold the history of other projects, so I don’t delete it on my own. To see or delete it, open the folder and look for:',
      oldCopiesAfter: 'The history is gone from Mirante and your code didn’t change. The copy is still in the data folder and may also hold the history of other projects. To see or delete it, open the folder and look for:',
      busyTitle: 'Work is still in progress',
      busyText: 'Nothing was deleted. Stop the agents, wait for Mirante’s reply and for any PR being sent, checked or integrated, and close this project’s terminals. Then try again.',
      errorTitle: 'I couldn’t delete the history',
      errorText: 'It is still complete on this computer. Close other Mirante windows and try again.'
    },
    feedback: {
      lead: 'Tell us about a problem or an idea. Nothing leaves before you see the text and click to send.',
      kind: 'What is it?',
      problem: 'A problem',
      idea: 'An idea',
      field: 'Tell us in your own words',
      hint: 'Up to 2,000 characters. Don’t include passwords or customer data.',
      placeholder: 'E.g. I clicked approve and the screen froze.',
      versions: 'Include the Mirante and macOS versions',
      versionsHint: 'Helps us find the problem.',
      next: 'See it before sending',
      empty: 'Write at least one sentence to continue.',
      prepareError: 'I couldn’t prepare the text. Nothing was sent. Try again.'
    },
    review: {
      title: 'This is all that will leave',
      text: 'Check the text. If something shouldn’t go, go back and change it.',
      masked: (count) => count === 1 ? 'I hid 1 part that looks like a password' : `I hid ${count} parts that look like passwords`,
      maskedText: 'Check that nothing else private is left.',
      publicTitle: 'The report is public',
      publicText: 'It goes to Mirante’s page on GitHub, under your account name there. The text leaves your computer when you click Open on GitHub. It is only published when you confirm there.',
      back: 'Go back and change',
      copy: 'Copy text',
      copied: 'Copied',
      copyError: 'I couldn’t copy it. Select the text above and copy it.',
      open: 'Open on GitHub'
    },
    sent: {
      title: 'Now confirm on GitHub',
      text: 'I opened the page in your browser with your text. Sign in and confirm there to publish it. If you change your mind, just close the page.',
      pasteTitle: 'Now paste and confirm on GitHub',
      pasteText: 'The text is too long to go along with the page, so I copied it for you. Sign in, paste the text in the field and confirm there to publish it. If you change your mind, just close the page.',
      again: 'Open again',
      another: 'Write another'
    },
    openError: {
      title: 'I couldn’t open the browser',
      text: 'Nothing was sent and your text is still here. Copy it and paste it on this GitHub page:'
    }
  },
  onboarding: {
    steps: { tool: 'Tool', project: 'Project', team: 'Team', request: 'First request' },
    titles: {
      tool: 'Hi! I’m Mirante.',
      project: 'Which project are we working on?',
      team: 'This is your team.',
      request: 'What should we do first?'
    },
    progress: (position, total, step) => `Step ${position} of ${total}: ${step}`,
    stepDone: '(done)',
    next: 'Continue',
    skip: 'Skip for now',
    tool: {
      intro: 'You say what you need. I organize the work, one agent does it, another reviews it, and nothing enters your project without your approval.',
      found: (tool) => `I found ${tool} on this computer.`,
      searching: 'Looking for AI tools on this computer…',
      missing: 'You still need to connect an AI tool. Copy the command, run it in the terminal, then click Check again.',
      others: 'See other tools',
      checking: 'Checking…',
      recheck: 'Check again',
      demo: 'See a demo'
    },
    project: {
      unnamed: 'Project',
      open: (name) => `${name} is open.`,
      notGit: 'This folder does not use Git. Choose the main folder of a project that already does. I never turn Git on by myself.',
      choose: 'Choose a folder that already uses Git. Each agent works on a separate copy, and your folder only changes when you approve.',
      chooseFolder: 'Choose folder',
      chooseOther: 'Choose another folder',
      download: 'Download a project from GitHub'
    },
    team: {
      developer: 'Developer',
      developerJob: 'Makes the change and writes the test.',
      reviewer: 'Reviewer',
      reviewerJob: 'Checks the work before it reaches you.',
      findingTool: 'Looking for the tool…',
      defaultModel: (tool) => `${tool} default model`,
      testBefore: 'Before the review, I run',
      testAfter: 'on your computer.',
      noTest: 'Without a test command, the Reviewer gets the work with no proof that it runs.',
      notGit: 'This folder does not use Git, so the test does not run before the review.',
      adjust: 'Adjust',
      reviewLegend: 'When the Reviewer steps in',
      reviewAsNeeded: 'When it makes sense',
      reviewAsNeededDetail: 'Mirante decides in the plan whether another agent checks the work.',
      reviewAlways: 'On every delivery',
      reviewAlwaysDetail: 'Another agent checks everything before it reaches you.',
      preparing: 'Getting ready…',
      start: 'Start'
    },
    request: {
      intro: 'Pick a suggestion or write your own. If it changes code, I show you the plan first.',
      ideasLabel: 'Suggestions to get started',
      ideas: [
        'Explain how this project is organized',
        'Make one small, safe improvement, with a test',
        'Write a test for a part that has no coverage'
      ],
      field: 'Your request',
      send: 'Send'
    }
  }
}

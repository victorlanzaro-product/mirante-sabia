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
  review: {
    adjustNotice: 'When you request changes, the agent goes back to work right away and uses your AI account.'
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
      missing: 'You still need to connect an AI tool. Run the command in your terminal, then check here.',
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

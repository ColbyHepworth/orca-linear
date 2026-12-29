// One made-up Linear and Orca per test, on a fixed day, so a test can change them freely.
import { TEAM_ENG, WS_ACME, WS_HOME, issue as anIssue } from '../test/fixtures.mjs'

export const NOW = '2026-03-10T12:00:00Z'

const TEAM_DES = { id: 'team-des', key: 'DES', name: 'Design', color: '#d36ec4' }
const TEAM_LAB = { id: 'team-lab', key: 'LAB', name: 'Lab', color: '#4cb782' }

export const STATES = [
  { id: 's-triage', name: 'Triage', type: 'triage', color: '#fc7840', position: 0 },
  { id: 's-backlog', name: 'Backlog', type: 'backlog', color: '#bec2c8', position: 1 },
  { id: 's-todo', name: 'Todo', type: 'unstarted', color: '#e2e2e2', position: 2 },
  { id: 's-progress', name: 'In Progress', type: 'started', color: '#f2c94c', position: 3 },
  { id: 's-review', name: 'In Review', type: 'started', color: '#0f9d58', position: 4 },
  { id: 's-done', name: 'Done', type: 'completed', color: '#5e6ad2', position: 5 },
  { id: 's-canceled', name: 'Canceled', type: 'canceled', color: '#95a2b3', position: 6 }
]
const state = (name) => STATES.find((s) => s.name === name)

export const PAT = { id: 'user-me', name: 'Pat Example', avatarUrl: null }
export const SAM = { id: 'user-sam', name: 'Sam Example', avatarUrl: 'https://pictures.example/sam.png' }

const label = (name, color) => ({ id: `label-${name}`, name, color })
const BUG = label('Bug', '#eb5757')
const SYNC = { id: 'proj-sync', name: 'Offline sync', color: '#4ea7fc' }
const BILLING = { id: 'proj-billing', name: 'Billing', color: '#f2c94c' }
const CYCLE = { id: 'cycle-24', number: 24, name: null, startsAt: '2026-03-05T00:00:00Z', endsAt: '2026-03-19T00:00:00Z' }

const eng = (n, title, status, priority, rest = {}) => anIssue({ key: `ENG-${n}`, title, state: state(status), priority, assignee: PAT, ...rest })
const des = (n, title, status, priority, rest = {}) => eng(n, title, status, priority, { key: `DES-${n}`, team: TEAM_DES, url: `https://linear.app/acme/issue/des-${n}`, ...rest })

const issues = () => [
  eng(1, 'Retry queued writes', 'In Progress', 1, { project: SYNC, cycle: CYCLE, labels: [BUG], estimate: 3, dueDate: '2026-03-11' }),
  eng(2, 'Show a conflict banner', 'In Progress', 2, { labels: [BUG, label('UX', '#f2994a'), label('Infra', '#26b5ce'), label('Speed', '#4ea7fc'), label('Docs', '#bb87fc')] }),
  eng(3, 'Cut the start time', 'In Review', 2, { cycle: CYCLE, estimate: 1 }),
  eng(4, 'Fix the rounding of invoices', 'Todo', 1, { project: BILLING, cycle: CYCLE, dueDate: '2026-03-09' }),
  des(5, 'Draw the empty states', 'Todo', 4),
  eng(6, 'Plot the growth curves', 'Backlog', 0, { key: 'LAB-6', team: TEAM_LAB, workspace: WS_HOME, url: 'https://linear.app/home-lab/issue/lab-6' }),
  eng(7, 'Steady the flaky reconnect test', 'Done', 3),
  des(8, 'Redraw the old pictures', 'Canceled', 0),
  eng(9, 'Keep the order of the queue', 'Todo', 3, { assignee: SAM }),
  eng(20, 'Send dunning emails', 'Backlog', 2, { assignee: null, project: BILLING }),
  eng(21, 'Compress large payloads', 'Backlog', 3, { assignee: SAM, project: SYNC }),
  eng(22, 'Crash on an empty name', 'Triage', 1, { assignee: null }),
  eng(23, 'Sync in the background', 'In Progress', 2, { assignee: SAM, cycle: CYCLE }),
  eng(24, 'Count the conflicts', 'Done', 3, { assignee: SAM, cycle: CYCLE })
]

const IN_VIEW = {
  mine: (i) => i.assignee?.id === PAT.id,
  cycle: (i) => i.cycle?.id === CYCLE.id,
  backlog: (i) => i.state.type === 'backlog',
  created: (i) => ['ENG-2', 'ENG-20'].includes(i.key),
  triage: (i) => i.state.type === 'triage'
}

export function madeUpLinear() {
  const all = issues()
  const find = (key) => all.find((i) => i.key === key)
  const notFound = () => Object.assign(new Error('That issue was not found.'), { kind: 'not-found' })
  const details = {
    'ENG-1': {
      description: 'Writes wait in a queue. See `flush()` and the [notes](https://example.com/notes).\n\n## Expected\n\n- Order is kept\n- [x] Nothing is lost\n\n<img src=x onerror=alert(1)>',
      comments: [
        { id: 'c1', body: 'Seen on **slow** Wi-Fi.', createdAt: '2026-03-08T12:00:00Z', parentId: null, user: SAM },
        { id: 'c2', body: 'I will cap the wait.', createdAt: '2026-03-10T09:00:00Z', parentId: 'c1', user: PAT },
        { id: 'c3', body: 'Ready for review.', createdAt: '2026-03-10T11:30:00Z', parentId: null, user: PAT }
      ],
      children: ['ENG-7', 'ENG-9'],
      relations: [{ id: 'r1', kind: 'blocks', issue: { id: 'issue-ENG-23', key: 'ENG-23', title: 'Sync in the background', url: 'https://linear.app/acme/issue/eng-23' } }],
      attachments: [{ id: 'a1', title: 'Retry with backoff #12', subtitle: 'Open', url: 'https://code.example/pull/12', source: 'code', createdAt: NOW }]
    },
    // Every kind of formatting.
    'ENG-3': {
      description: [
        'The start takes **longer than it *should*** on a cold disk. See [Sync in the background](<https://linear.app/acme/issue/ENG-23/sync-in-the-background>).',
        '| Step | Now | Wanted |\n| -- | --: | --: |\n| Read the settings | 120 ms | 40 ms |\n| Open the `cache\\|index` and check that it is whole | 900 ms | 200 ms |',
        '> [!WARNING]\n> Measure on battery too.\n>\n> * Twice',
        '<!-- linear:callout icon=Rocket color=#26b5ce -->\n> [!NOTE]\n> The new disk helps.',
        '## Order',
        '1. Measure\n   * Cold\n   * Warm\n     * After a minute\n2. Cut\n3. Measure again',
        '- [x] A first number\n- [ ] A target',
        '> The first screen counts.\n>\n> The rest can wait.',
        '| Disk | Cold | Warm | Battery | Second run | Third run |\n| -- | -- | -- | -- | -- | -- |\n| Old | 2.1 s | 1.4 s | 3.0 s | 1.3 s | 1.3 s |',
        '```js\nconst start = performance.now()\n```',
        '+++ Notes for later\n\n* The index could be read in the background.\n\n+++',
        '+++ ### Numbers\n\nNone yet.\n\n+++'
      ].join('\n\n')
    }
  }
  const linear = {
    issues: all,
    find,
    details,
    teams: [
      { ...TEAM_ENG, workspaceId: WS_ACME.id, workspaceName: WS_ACME.name, org: 'acme' },
      { ...TEAM_DES, workspaceId: WS_ACME.id, workspaceName: WS_ACME.name, org: 'acme' },
      { ...TEAM_LAB, workspaceId: WS_HOME.id, workspaceName: WS_HOME.name, org: 'home-lab' }
    ],
    projects: [
      { id: SYNC.id, name: SYNC.name, workspaceId: WS_ACME.id, teamIds: [TEAM_ENG.id] },
      { id: BILLING.id, name: BILLING.name, workspaceId: WS_ACME.id, teamIds: [] }
    ],
    keyed: [{ ...WS_ACME }]
  }
  linear.keys = {
    list: async () => linear.keyed,
    add: async (key) => {
      if (key !== 'lin_api_made_up') throw Object.assign(new Error('Linear refused the API key.'), { kind: 'unauthenticated' })
      linear.keyed.push({ ...WS_HOME })
      return WS_HOME
    },
    remove: async (id) => void (linear.keyed = linear.keyed.filter((w) => w.id !== id))
  }
  const here = (ws) => (x) => ws === 'all' || (x.workspaceId ?? x.workspace?.id) === ws
  linear.selector = {
    mode: async () => 'auto',
    workspaces: async () => ({ workspaces: [WS_ACME, WS_HOME].map((w) => ({ ...w, backend: linear.keyed.some((k) => k.id === w.id) ? 'api' : 'cli' })), errors: [] }),
    teams: async (ws) => linear.teams.filter(here(ws)),
    projects: async (ws) => linear.projects.filter(here(ws)),
    listIssues: async (ws, q) => {
      const wanted = q.view === 'search' ? (i) => i.title.toLowerCase().includes(q.text.toLowerCase()) : IN_VIEW[q.view]
      return { issues: structuredClone(all.filter((i) => here(ws)(i) && wanted(i) && (!q.team || i.team.id === q.team) && (!q.project || i.project?.id === q.project))), partial: false, errors: [] }
    },
    issue: async (ws, key) => {
      const issue = find(key)
      if (!issue) throw notFound()
      const { description = null, comments = [], children = [], relations = [], attachments = [] } = details[key] ?? {}
      return structuredClone({ issue: { ...issue, description }, comments, children: children.map(find), relations, attachments, more: {} })
    },
    teamMeta: async () => ({ states: structuredClone(STATES), members: [PAT, SAM], labels: [] }),
    update: async (ws, key, change) => {
      const issue = find(key)
      if (change.state) issue.state = STATES.find((s) => s.id === change.state.id)
      if ('priority' in change) issue.priority = change.priority
      if ('assignee' in change) issue.assignee = change.assignee === 'me' ? PAT : ([PAT, SAM].find((p) => p.id === change.assignee) ?? null)
    },
    comment: async (ws, key, body) => {
      const detail = (details[key] ??= {})
      ;(detail.comments ??= []).push({ id: `c${detail.comments.length + 1}`, body, createdAt: NOW, parentId: null, user: PAT })
    }
  }
  return linear
}

// Orca's command line: three projects, one of them named after the Engineering team.
export function madeUpOrca() {
  const orca = {
    worktrees: [],
    commands: [],
    created: { worktree: { id: 'wt-new' }, launch: { prompt: { outcome: 'journaled' }, outcome: { sessionId: 'chat-new' } } },
    run: async (args) => {
      const command = args.slice(0, 2).join(' ')
      if (command === 'repo list') return { repos: ['Engineering', 'Website', 'Tools'].map((displayName) => ({ id: `repo-${displayName.toLowerCase()}`, kind: 'git', displayName })) }
      if (command === 'worktree list') return { worktrees: structuredClone(orca.worktrees) }
      orca.commands.push(args)
      return command === 'worktree create' ? orca.created : {}
    }
  }
  return orca
}

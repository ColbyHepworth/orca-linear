// "Start work" on an issue from the panel. A workspace that is already on the issue opens with
// `workspace.open`. Otherwise `orca worktree create` makes one in the project the issue belongs to
// and starts an agent in it that is told which issue to work on; there is no host method that also
// links the issue and names the branch.
import { LinearError, bad } from './errors.mjs'
import { branchFor, fillPrompt, keyFromBranch, oneLine } from './model.mjs'
import { checkKey } from '../backends/cli.mjs'

export const DEFAULT_PROMPT = 'Start "{title}" ({url}). This workspace was made for it, so do the work here. If it needs a plan, show the plan before changing anything.'
export const DEFAULT_AGENT = 'claude'
const AGENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const ISSUE_URL = /^https:\/\/linear\.app\/([^/\s]+)\/issue\/[^\s"<>]+$/
const MAX_TITLE = 512
// Orca itself allows a new workspace ten minutes. Giving up sooner would not stop it.
const CREATE_TIMEOUT_MS = 11 * 60_000
const LIST_LIMIT = '1000'
const DELIVERED = ['journaled', 'handed-to-terminal']

const teamOf = (key) => key.split('-')[0]
const bare = (branch) => String(branch ?? '').replace(/^refs\/heads\//, '')
const same = (a, b) => Boolean(a && b) && a.toLowerCase() === b.toLowerCase()

// The issue Orca has linked to the workspace decides. Without a link, a workspace named after the
// issue, or a branch that carries its key, counts.
export function isOnIssue(worktree, { key, title, url, branchName }) {
  if (worktree.linkedLinearIssue) {
    const linkedOrg = worktree.linkedLinearIssueOrganizationUrlKey
    const org = ISSUE_URL.exec(url ?? '')?.[1]
    return same(worktree.linkedLinearIssue, key) && (!linkedOrg || !org || same(linkedOrg, org))
  }
  if (worktree.isMainWorktree) return false
  const branch = bare(worktree.branch)
  return same(oneLine(worktree.displayName), oneLine(title)) || keyFromBranch(branch, [teamOf(key)]) === key || same(branch, branchName)
}

// Whether Orca may have made the workspace although the command failed.
const mayHaveStarted = ({ kind, orcaCode }) => kind === 'timeout' || (kind === 'error' && (!orcaCode || /unknown|timeout/i.test(orcaCode)))

export function createStartWork({ host, run, projects, setting = async () => undefined, teams = async () => [], log = () => {}, now = Date.now }) {
  const starting = new Map()
  const unsettled = new Map()
  let known = []
  let knownRepos = []

  const worktrees = async () => (known = (await run(['worktree', 'list', '--limit', LIST_LIMIT])).worktrees ?? [])
  const allRepos = async () => (knownRepos = (await run(['repo', 'list'])).repos ?? [])
  const gitOnly = (repos) => repos.filter((r) => r.kind === 'git').map((r) => ({ id: r.id, name: r.displayName }))
  const repositories = async () => gitOnly(await allRepos())

  const issueOf = (input = {}) => {
    const { workspace, title, url, branchName } = input
    if (typeof workspace !== 'string' || !workspace || workspace === 'all' || workspace.includes('|')) throw bad('Pick a Linear workspace.')
    return {
      workspace,
      key: checkKey(input.key),
      title: oneLine(title).slice(0, MAX_TITLE),
      url: typeof url === 'string' && ISSUE_URL.test(url) ? url : null,
      branchName: typeof branchName === 'string' ? branchName : null,
      labels: Array.isArray(input.labels) ? input.labels : []
    }
  }

  const checkProject = async (projectId) => {
    const project = (await repositories()).find((r) => r.id === projectId)
    if (!project) throw bad('Pick a project that is in Orca.')
    return project
  }

  const namedLike = (repos, names) => repos.filter((r) => names.some((name) => same(oneLine(r.name), oneLine(name))))

  // The project that has the team's name, when there is exactly one.
  const namedAfter = (team, repos) => {
    const found = namedLike(repos, [team?.name])
    return found.length === 1 ? found[0] : null
  }
  const namedAfterTeam = async ({ workspace, key }, repos) => namedAfter((await teams().catch(() => [])).find((t) => t.workspaceId === workspace && t.key === teamOf(key)), repos)

  // A step after the chat has started: its failure is worth a log line, not a failed start.
  const optional = async (args) => {
    try {
      await run(args)
      return true
    } catch (error) {
      log(`start: ${args[0]} ${args[1]}: ${error.message}`)
      return false
    }
  }

  const launch = async (issue, input) => {
    const id = `${issue.workspace}|${issue.key}`
    if (!issue.title || !issue.url) throw bad('Open the issue again first; its title or link is missing.')
    const open = (await worktrees()).find((w) => isOnIssue(w, issue))
    if (open) {
      await host.call('workspace.open', { workspaceId: open.id })
      return { created: false, workspace: open.displayName }
    }
    if (now() < unsettled.get(id)) throw new LinearError('error', 'Orca may still be making a workspace for this issue. Look for it in Orca, or try again in ten minutes.')
    const project = await checkProject(input.projectId)
    const agent = oneLine(await setting('startAgent')) || DEFAULT_AGENT
    if (!AGENT.test(agent)) throw bad('The agent in this plugin’s settings is not a usable name.')
    const template = await setting('startPrompt')
    const prompt = fillPrompt(typeof template === 'string' && template.trim() ? template.trim() : DEFAULT_PROMPT, issue)
    const { name, branch } = branchFor(issue.title, issue.labels, [teamOf(issue.key), ...(await teams().catch(() => [])).map((t) => t.key)])
    let result
    try {
      result = await run(
        ['worktree', 'create', '--repo', `id:${project.id}`, '--name', name, '--branch', branch, '--linear-issue', issue.url, '--no-parent', '--agent', agent, `--prompt=${prompt}`, '--activate'],
        { timeoutMs: CREATE_TIMEOUT_MS }
      )
    } catch (error) {
      if (!mayHaveStarted(error)) throw error
      unsettled.set(id, now() + CREATE_TIMEOUT_MS)
      log(`start: no clear answer: ${error.message}`)
      throw new LinearError('error', 'Orca gave no clear answer. The workspace may still appear, so look for it in Orca.')
    }
    unsettled.delete(id)
    const made = result?.worktree?.id ?? result?.launch?.worktreeId
    const started = DELIVERED.includes(result?.launch?.prompt?.outcome)
    if (!started) log(`start: the chat did not start: ${JSON.stringify(result?.launch ?? null).slice(0, 600)}`)
    const { sessionId: session, handle: terminal } = result?.launch?.outcome ?? {}
    const named = await Promise.all([
      made ? optional(['worktree', 'set', '--worktree', `id:${made}`, `--display-name=${issue.title}`]) : false,
      session
        ? optional(['chat', 'rename', '--session', session, `--name=${issue.title}`])
        : terminal
          ? optional(['terminal', 'rename', '--terminal', terminal, `--title=${issue.title}`])
          : !started
    ])
    return { created: true, started, named: named.every(Boolean), workspace: issue.title, project: project.name }
  }

  return {
    // The workspaces already on this issue, the projects it can start in, and the one it would: the
    // one its label names, else the one picked for its team, else the one with the team's name.
    // `project` is null when the person has to say: labels name more than one, the picked one is gone
    // from Orca, or the team has none. `byLabel` says that labels decide, so the team's project doesn't count.
    async find(input) {
      const issue = issueOf(input)
      const [all, repos, picked] = await Promise.all([worktrees(), repositories(), projects.pickedFor(issue.workspace, teamOf(issue.key))])
      const labeled = namedLike(repos, issue.labels)
      const decide = () => {
        if (labeled.length) return labeled.length === 1 ? labeled[0] : null
        return picked ? repos.find((r) => r.id === picked) : namedAfterTeam(issue, repos)
      }
      return {
        workspaces: all.filter((w) => isOnIssue(w, issue)).map((w) => ({ id: w.id, name: w.displayName, branch: bare(w.branch) })),
        projects: repos,
        project: (await decide()) ?? null,
        byLabel: labeled.length > 0
      }
    },

    // Remembers a project for every issue of this issue's team.
    async pick(input = {}) {
      const { workspace, key } = issueOf(input)
      const project = await checkProject(input.projectId)
      await projects.pick(workspace, teamOf(key), project.id)
      return { project }
    },

    async open({ workspaceId } = {}) {
      if (typeof workspaceId !== 'string' || !workspaceId || workspaceId.length > 1024) throw bad('Pick a workspace to open.')
      if (!(await worktrees()).some((w) => w.id === workspaceId)) throw bad('That workspace is gone.')
      await host.call('workspace.open', { workspaceId })
      return { created: false }
    },

    // A second press while the first still runs gets the first one's answer.
    async start(input = {}) {
      const issue = issueOf(input)
      const id = `${issue.workspace}|${issue.key}`
      if (!starting.has(id)) starting.set(id, launch(issue, input).finally(() => starting.delete(id)))
      return starting.get(id)
    },

    // The issue linked to a workspace, and its project. Orca is asked again only for a workspace not seen
    // before. The focused workspace's id comes as `identity:<identity key>`, not as the id in Orca's list.
    async workspace(workspaceId) {
      if (!workspaceId) return null
      const is = (w) => w.id === workspaceId || `identity:${w.identity?.key}` === workspaceId
      const hit = known.find(is) ?? (await worktrees()).find(is)
      return hit ? { issue: hit.linkedLinearIssue ?? null, projectId: hit.repoId ?? null } : null
    },

    // The team whose issues start in a project, the reverse of `find`. Without one, the team of those of
    // `issues` that a label sends there, or sent there when it was last asked: finished issues drop out of the
    // list. Null when no team fits, or more than one.
    async teamOfProject(projectId, issues = []) {
      const is = (r) => r.id === projectId
      const all = knownRepos.some(is) ? knownRepos : await allRepos()
      const repos = gitOnly(all)
      const project = repos.find(is)
      if (!project) return null
      const candidates = await teams()
      const startsIn = await Promise.all(candidates.map(async (t) => (await projects.pickedFor(t.workspaceId, t.key)) ?? namedAfter(t, repos)?.id))
      const starting = candidates.filter((_, i) => startsIn[i] === projectId)
      if (starting.length) return starting.length === 1 ? starting[0] : null

      const name = oneLine(project.name)
      if (!name || namedLike(repos, [name]).length > 1) return null
      const idOf = (t) => `${t.workspaceId}|${t.key}`
      const sent = new Set(issues.filter((i) => i.labels?.some((l) => same(oneLine(l.name), name))).map((i) => `${i.workspace?.id}|${i.team?.key}`))
      if (sent.size > 1) return null
      const [labeled] = sent
      if (labeled) await projects.keepLabelTeam(name, labeled)
      const team = labeled ?? (await projects.labelTeam(name))
      return candidates.find((t) => idOf(t) === team) ?? null
    }
  }
}

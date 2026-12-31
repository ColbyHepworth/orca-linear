# Linear Issues for Orca

Your Linear issues in [Orca](https://github.com/stablyai/orca)'s sidebar: not only the issue of
the branch you are on, but everything assigned to you, the current cycle, your team's backlog,
what you created and triage. Open an issue to read it, change its status, priority or assignee,
comment, or start a workspace for it. A status bar item counts what is in progress and urgent.

Not affiliated with Linear. It uses Orca's own Linear connection, so there is nothing to set up.

**[Open in Orca →](https://onorca.dev/plugins/bautistapessagno.linear-issues)** &nbsp;·&nbsp;
share link: `orca://plugins/bautistapessagno.linear-issues?catalog=community`

![The panel in Orca's sidebar beside a terminal: made-up issues grouped by status, the branch's issue pinned on top, and the status bar count](images/cover.png)

## What you get

- **My issues**, grouped the way Linear groups them: In Progress, In Review, Todo, Backlog, then
  recently completed and canceled work, collapsed. Urgent first inside each group. In Progress and
  Todo show even when they are empty.
- **Ready**: the issues of yours that can start now. Nothing that blocks them or their parent is
  still open, they are not on hold, and they have no open sub-issues.
  Without an API key, a sub-issue of somebody else's issue is counted as not checked, because Orca
  doesn't say which issue it belongs to.
- A blocked issue says what blocks it, wherever one of your issues is listed.
- An issue with open sub-issues says that the work is in its parts, and names one of them, a part in
  progress first. Its page has a button for each open part in place of the start button.
- A sub-issue names the issue it is part of, in the list and on its page. Without an API key, that is
  left out where Orca doesn't say it.
- **Cycle**, **Backlog**, **Created** and **Triage** (when the team has a triage state).
- Each row shows the priority, identifier, status, title and assignee, then labels, project,
  cycle, estimate and due date (overdue in red).
- The button beside the tabs hides the tabs and statuses you don't use. A line below the list says
  how many issues are hidden.
- The title is the selected team. Press it to change the team, or the Linear workspace if more than
  one is connected.
- A project filter and a filter box. Press Enter in it to search all of Linear.
- The issue of the Orca workspace you have open is pinned at the top and marked in the list. It is
  read from the issue linked to the workspace, from the branch name, such as `pat/eng-142-fix-sync`,
  or from the workspace's name. When you go to another Orca workspace, the sidebar shows its issue, or
  the list if it has none. An issue you opened yourself stays until then, and so does a comment you
  haven't sent, also after that.
- The sidebar's list goes to the team of the Orca project you go to: the team that starts its work
  there, or else the one whose issues have a label with the project's name. In a project without a
  team, the team stays. A team or a tab you pick yourself stays until you go to another workspace.
- **Issue details** in the panel: description, sub-issues, relations, links and comments.
  **Open in Linear** opens it in your browser. A link to another issue opens it in the panel.
- **Changes**: status, priority, assignee and new comments, sent to Linear when you pick them.
- **Start work**: one press makes an Orca workspace for the issue and starts a chat in it that is
  told which issue to work on. Both are named after the issue and open in the background, so you stay
  where you are. If the issue already has a workspace, the button opens that one. An issue starts in
  the Orca project that has the name of one of its labels, or else of its Linear team. If neither
  has one, you pick the team's project the first
  time. The arrow beside the button picks another project for every issue of the team, on this
  computer. A label is the way to make an exception, so when two projects share a team, give the
  issues of one of them a label with that project's name. Such an issue has no arrow. If its labels
  fit two projects, the button asks each time. The start message and the agent are in the plugin's settings. Whether the
  agent opens as a chat or in a terminal follows your choice for it in Orca.
- **A full tab**: press the count in the status bar, or `Ctrl+Alt+L` (`⌘⌥L` on a Mac). It shows
  the list over the full width, the list with the open issue beside it, or a board with a column of
  cards for each status. Drag a card to another column to change its status in Linear. Orca's right
  sidebar closes while the tab is in front, and comes back when you leave it.
- **Status bar**: `3 in progress · 1 urgent`, amber while something urgent is open.
- Optional desktop notification when an issue is newly assigned to you.

![My issues grouped by status with the branch's issue pinned on top, and the team backlog, in Orca's light theme](images/my-issues.png)

![An issue with its status picker open, and the same issue scrolled to its sub-issues, links and comments, in Orca's dark theme](images/issue.png)

![The current cycle with its progress in dark theme, and the API key settings in light theme](images/cycle.png)

All issues, teams and people in these images are made up.

## Install

Needs Orca 1.4.248 or newer, with Linear connected in Orca's settings.

1. Open [the plugin's page](https://onorca.dev/plugins/bautistapessagno.linear-issues) and click
   **Open in Orca**, or in Orca: Settings → Plugins → search **Linear Issues** in the community
   catalog. By hand: **Install plugin** → Git URL →
   `https://github.com/BautistaPessagno/orca-linear#v0.1.0`.
2. Full-access plugins need Orca's setting that allows them (off by default).
3. Review what it asks for and click **Enable**:
   - its own storage, settings and encrypted secrets (the issue cache, your settings, API keys);
   - read your focused workspace's name and branch (to find its issue, and to know when you leave
     the tab);
   - open your workspaces (for **Start work**, which makes new ones through Orca's command line) and
     run Orca's own commands (to close and open its right sidebar);
   - show desktop notifications (only if you turn them on).
4. Open **Linear Issues** in the right sidebar, or as a tab with `Ctrl+Alt+L`. The tab has its own
   row, **Linear Issues**, in Orca's left sidebar.

## The current cycle: add a Linear API key

Orca's Linear connection tells the plugin everything except which cycle is current. To see the
**Cycle** view, add a personal API key for that Linear workspace:

1. In Linear: Settings → Security & access → **Personal API keys** → New key. Changes you make
   from the panel go through the key too, so give it write access if Linear asks.
2. In the panel: the gear icon → paste the key → **Add key**. The plugin checks it with Linear and
   keeps it in Orca's encrypted secrets.

A key belongs to one Linear workspace; add one per workspace. With a key, that workspace is read
through Linear's API directly (one request per view); the rest keep using Orca's connection.
Remove a key from the same screen.

## Keyboard

| Key | In the list | In an issue |
| --- | --- | --- |
| `j` `k` or arrows | move, among cards also with `h` `l` | |
| `Enter` | open the issue | |
| `/` | filter | |
| `1`–`6` | switch view | |
| `r` | refresh | |
| `o` | open in Linear | open in Linear |
| `s` `p` `a` | | status, priority, assignee |
| `c` | | write a comment (`⌘↵` sends) |
| `Esc` | clear the filter | back to the list |

## Settings

Orca → Settings → Plugins → Linear Issues:

- **Connection**: Auto (Orca's connection, plus API keys where you added one), Orca's connection
  only, or API keys only.
- **Refresh every**: how often your issues and the status bar refresh (default 5 minutes).
- **Show completed work from the last**: days of completed and canceled issues kept in the list.
- **Statuses that mean on hold**: issues with these statuses never show as ready (default `On hold`).
- **Notify me of new assignments**: off by default.
- **Orca CLI path**: only if the plugin cannot find Orca's command line tool by itself.

## Privacy

Issue data goes only between Orca, this plugin and Linear. The plugin keeps a cache of your lists
in its own storage so the panel opens instantly; API keys stay in Orca's encrypted secrets. Issue
text is shown as text: links open only when you click them, and nothing in an issue can run code
in the panel.

## Development

Plain `.mjs`, no build step. The plugin installs no packages: the one library it uses, `marked`, is
a file in `panel/vendor/`, unchanged from its npm package. The panel's tests need Playwright
(`npm install`) and Google Chrome.

```sh
npm test                         # both sets of tests
node --test                      # everything but the panel; or: orca plugin test .
npx playwright test              # the panel, in Chrome
npm run test:pictures            # pictures before and after, see panel-test/pictures.config.mjs
orca plugin validate .
orca plugin check .
orca plugin dev watch . --check --shot .orca/shots
```

Writes are tested against fakes only. With a file `.scratch/fixtures.json` in the folder
(git-ignored), the worker serves made-up issues instead of yours, for screenshots; see
`scripts/fixture-backend.mjs`. The images in `images/` (cover, screenshots, icon) are rendered
from the real panel and worker on that data with `node scripts/render-listing-images.mjs` (needs
Google Chrome). Research and design: `docs/research/linear-backends.md` and
`docs/specs/linear-issues/spec.md`.

## License

MIT

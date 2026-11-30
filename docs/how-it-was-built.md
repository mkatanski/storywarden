# How Storywarden Was Built

Storywarden was built by one developer working with AI coding agents. The agents wrote the design
specs, the implementation plans, the code, the tests, most of the docs and the code reviews. The
developer set the direction, took the product and design decisions, and reviewed and accepted the
work. This page tells how that went, for readers outside the project. Its numbers are counted from
the repository and a test run; the last section shows how.

The design records it mentions are in [`history/`](history/README.md), kept as they were written.

## In Numbers

As of pull request #108, merged on 2026-11-30:

| What              | Count                                                                                                      |
| ----------------- | ---------------------------------------------------------------------------------------------------------- |
| Commits on `main` | 150: 42 pushed directly (2026-04-18 to 2026-11-25), then 108 squash-merged pull requests                   |
| Pull requests     | 108, #1 to #108, merged from 2026-11-25 to 2026-11-30                                                      |
| Written reviews   | 66 of the 108 pull requests carry one on GitHub: every pull request from #42 on, except one docs change    |
| Specs and tests   | 365 spec files with 2,407 tests in 17 projects, all passing; 82 test files and 595 tests when CI was added |
| Code              | about 50,000 lines of TypeScript outside the specs and test helpers, and about 60,000 lines of specs       |
| Design records    | 22 specs and 21 plans (about 44,500 lines), three architecture records, and the platform epics             |

## April 2026: Specs, Plans And A First Platform

The first version was built in seven days, from 2026-04-18 to 2026-04-24, under an earlier working
name, in 40 commits pushed straight to `main`. Features went through three steps:

1. **A design spec** ([`history/specs/`](history/specs/)): what to build and why, the data model,
   the tool contracts and what stays out. The developer and an agent worked it out in
   conversation, and most specs record that the developer approved them before the work began.
2. **An implementation plan** ([`history/plans/`](history/plans/)), written from the spec: small
   tasks, each naming its files, most starting with a failing test and ending with a commit.
3. **Agents carried out the plan** task by task, and the feature reached `main` as a commit.

That week produced the platform: the deterministic tools the GM calls, served over MCP; SQLite
persistence with versioned migrations; versioned system modules; characters; checks, saves,
attacks and contests; resources, effects and recovery; combat and time; table policy and the
owner's audit; narrative state; validation for module authors; a rules compendium; derived values
and progression; a terminal UI on ink; and the first 5e module, a small slice built on the SRD. The GM ran in a Codex subprocess and reached
the tools through a separate MCP server process. The platform epics this work closed are listed in
[`history/platform-readiness-epics.md`](history/platform-readiness-epics.md).

## November 2026: Issues, Pull Requests And Review

Work resumed on 2026-11-25. From pull request #1 that day, every change reached `main` through a
pull request, in a flow that settled into this shape:

- **An issue.** Each change starts as an issue in a private tracker: the problem, the goal, the
  acceptance criteria and the developer's decisions on the open questions. The `SW-N` in a commit
  subject is the issue's id; 106 of the 108 pull requests name one.
- **An implementing agent.** An agent works the issue on its own branch, usually in its own git
  worktree, and opens a pull request that says what changed, which decisions it took, how it
  verified the change and what it could not verify. Several agents work at once on separate
  issues, and a coordinating agent assigns the files they share and merges `main` into their
  branches.
- **A reviewing agent.** A second agent, which did not write the change, reviews the pull request
  against the issue and the design and writes up its findings. The author fixes them, and the
  reviewer checks the fixes. From #42 on, the reviews are posted on the pull requests.
- **The developer** answers the questions the issue left open and reviews the result. A pull
  request is squash-merged once CI passes and its review approves it. The repository allows
  squash merges only, so each pull request is one commit on `main`.

In this flow, 108 pull requests were merged in six days.

## How The Code Was Hardened

- **The basics first.** The November work began by making the type check cover the source and the
  tests, which found eight type errors. Pull request #1 added CI with Prettier, ESLint on
  typescript-eslint's `strictTypeChecked` set, type checking and the specs. #2 found that the MCP
  server's `tools/list` failed on a schema that JSON Schema cannot express, so the GM had been
  getting none of its tools; specs now start the server over real stdio (#2, #3).
- **Lint rules that are never switched off.** No `any`, no rule disabled by a comment (the code
  has none), at most 400 lines per production file and 150 per function. Nx tags hold which
  library may import which, a layer rule holds the layers inside each library, and specs in
  `tools/architecture/` pin both.
- **Parsed boundaries.** Every tool input and every database row is parsed with zod (#4, #12, #14).
- **End-to-end specs** drive the built MCP server over stdio: a snapshot of every tool's schema, a
  whole session played by MCP clients with a terminal turn in between, and the packed Claude
  Desktop extension started the way Claude Desktop starts it. CI runs them on the development Node
  and again on Node 24.15, the lowest the apps support and the line Claude Desktop runs.
- **Gaps closed later**, each with its specs: tools that accepted the ids of other campaigns (#85),
  events that did not carry their turn (#84), commands whose writes were not all in one
  transaction (#80), and a prototype-pollution path in the policy setter that an MCP client's
  model could reach (#102).

## The Move To Nx, NestJS, Drizzle And CQRS

On 2026-11-26 and 2026-11-27 the code was first reorganised in place (#4 to #41): each tool defined
once with zod, the runtime services built once, giant functions split, a domain-oriented layout
with import boundaries, use cases independent of the terminal, a provider-neutral port for the AI
runtime, and the domain code and the tools as classes.

Then it moved onto a framework. A spike tried the toolchain first (#46,
[`history/architecture/2026-11-nestjs-nx-spike.md`](history/architecture/2026-11-nestjs-nx-spike.md)),
and a target design with a file map gave every file its new path (#47). The move itself took two
days, from #49 to #79, one pull request per step:

- an Nx workspace with the code in `apps/` and `libs/`, project boundaries held by tags, and
  TypeScript project references (#49 to #52)
- each bounded context a NestJS module, and one application context per process (#53 to #62)
- persistence on Drizzle, taking over the existing migration history (#63 to #67)
- commands, queries and aggregates in every context, with combat event-sourced (#69 to #77)
- the last remnants removed, and the architecture described as it is (#78, #79)

[`history/architecture/2026-11-nestjs-nx-migration.md`](history/architecture/2026-11-nestjs-nx-migration.md)
records how the move went. The result is described in
[`architecture/design.md`](architecture/design.md).

## From A Codex Subprocess To API Keys And Claude Desktop

On 2026-11-29 the developer set a new direction: two ways to play on one engine. The terminal app
runs the GM itself on the player's own API key, and the MCP server becomes a complete way to play
from an MCP client such as Claude Desktop, with the client's model as the GM. Pull requests #88 to
#108 built it in two days:

- the GM and the campaign studio on the OpenAI Responses API (#91) and on the Claude API (#93),
  with the tools in the same process
- the GM turn, the session opening and wrap-up, and campaign drafts as operations that an external
  GM can drive (#89, #94)
- SQLite on Node's built-in `node:sqlite`, so the apps carry no native module (#96)
- the Codex runtime removed (#98), with notes on it kept in
  [`history/architecture/2026-11-codex-runtime-notes.md`](history/architecture/2026-11-codex-runtime-notes.md)
- the MCP server's host mode, in which an MCP client's model creates and opens campaigns, plays a
  whole session and reads the owner's audit (#100, #102, #103)
- a one-click Claude Desktop extension, packed and tested in CI, with a player guide (#105)

Not proven yet: no live call has gone through either API runtime, whose specs use fake clients,
and no session has been played in Claude Desktop itself. [`current-state.md`](current-state.md)
keeps the list.

## How The Numbers Were Counted

With `main` at the squash commit of pull request #108 (`02979626`) checked out, from the
repository root:

```sh
# Commits, pull requests and dates
git log --oneline | wc -l                                  # 150
git log --oneline | grep -c -E '\(#[0-9]+\)$'              # 108
git log --oneline | grep -E '\(#[0-9]+\)$' | grep -c 'SW-' # 106
git log --format=%ad --date=short | sort | uniq -c         # commits per day

# Spec files, and the tests in them: the sum of Vitest's "Tests" lines over the 17 projects
git ls-files '*.spec.ts' '*.spec.tsx' | wc -l              # 365
npx nx run-many -t test e2e --output-style=stream          # 2,407 passed

# Lines of TypeScript, blank lines and comments included
git ls-files 'apps/*.ts' 'apps/*.tsx' 'libs/*.ts' 'libs/*.tsx' 'tools/*.ts' \
  | grep -v -E '\.spec\.tsx?$|/testing/|-e2e/' | xargs wc -l | tail -1   # 49,807
git ls-files '*.spec.ts' '*.spec.tsx' | xargs wc -l | tail -1              # 60,430

# Pull requests with a written review: a GitHub review, or a comment that mentions a review
gh pr list --state merged --limit 200 --json number,reviews,comments --jq '[.[]
  | select((.reviews | length) > 0 or ([.comments[] | select(.author.login != "linear-code")
  | select(.body | test("(?i)review"))] | length) > 0)] | length'          # 66
```

The 82 test files and 595 tests at the start of the November work are the numbers pull request #2
reported. The design records' sizes come from `wc -l` over `docs/history/`.

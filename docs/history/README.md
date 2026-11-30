# History

Dated design records from the building of Storywarden, from April to November 2026. They were
written with AI coding agents at the time of the work they describe, and they are kept as they
were written, apart from the edits the last point lists:

- Their paths, file names, class names and plans are those of their time. Many of those files
  no longer exist, and many records use the project's earlier working name.
- They are not kept up to date with the code. Where a record and the code disagree, the code and
  [`docs/architecture/design.md`](../architecture/design.md) are right.
- The checkboxes in the plans were never ticked. They are not a record of progress: the commits
  on `main` are.
- Three kinds of edits were made later: absolute paths from the author's machine were replaced
  with a description of the source, links that the move into `docs/history/` broke were fixed, and
  links into the private issue tracker were replaced with the plain issue id. Nothing else changed.

[`docs/how-it-was-built.md`](../how-it-was-built.md) tells how the work went, with its numbers.

## Layout

- [`specs/`](specs/): 22 design specs, one per feature or change, each named after its date and
  topic. A spec describes what to build and why; about half say they were approved in
  conversation before the work began.
- [`plans/`](plans/): 21 implementation plans, most with the date and topic of their spec. A
  plan breaks a spec into tasks for an agent to carry out one by one, most of them starting with
  a failing test and ending with a commit.
- [`architecture/`](architecture/): three records from November 2026: the toolchain spike that
  chose the Nx and NestJS setup, how the code moved to Nx, NestJS, Drizzle and CQRS, and notes on
  the Codex runtime that ran the GM before the OpenAI and Claude API runtimes replaced it.
- [`platform-readiness-epics.md`](platform-readiness-epics.md): the platform epics, all done,
  that came before the first 5e module.

The plans open with a note for the agent that carried them out. The skills it names
(`superpowers:…`) come from Superpowers, a public skill library for coding agents. Before they
moved here, the specs and plans lived in `docs/superpowers/`, and the architecture records in
`docs/architecture/history/`.

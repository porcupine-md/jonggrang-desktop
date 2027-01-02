# CLAUDE.md

This repo is a native jonggrang client built with NSH (macOS, Linux, iOS, Android). Read
[AGENTS.md](AGENTS.md) for the project's conventions, layout, theme rules, bridge API rules and
gate commands, and [README.md](README.md) for what the project is.

The `jonggrang` binary manages the workflow: tasks, file leases, the gate, messages between agents
and project memory. Run `jonggrang skill` first and follow it. Use `jonggrang skill <topic>` for
details.

- Edit only the paths your task leases. `task_done` runs the gate and makes the commit.
- Never edit `../jonggrang2`. Gaps in the SDK or operator API go in `bridge/API_GAPS.txt` and to
  the lead.

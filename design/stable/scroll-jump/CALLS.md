# Operator calls jonggrang-desktop makes while connected

Audit for the scroll jump (task `scroll-jump-geometry`, 2027-01-02). Source: `bridge/src`,
`app/ext/jonggrang-native/src/lib.rs`, `app/src/store/store.ts`, `app/src/screens/panes/*`.

## Summary

- **The app never opens a candi client.** There is no `jonggrang attach`, no tunnel `term` stream
  (`Session::terminal` is never called), and no spawned terminal. The bridge speaks only the
  operator stream: iroh tunnel `Session::operator()`, lite, or stdio (`jonggrang mcp --operator`
  locally or over `ssh`). candi lets only attach clients with a shell surface claim tab
  geometry (`client_views.rs` `claim_shell_tab_geometry`), so the app cannot take it.
- **The agent terminal view reads the pane stream.** On 0.48+ hosts that is `pane/subscribe` →
  `pane/output`, which never resizes. Older hosts, or a refused stream, fall back to `pane_read`
  polling. No size is sent with a read or a subscribe. The stream's `resize` events are only
  read, to size the local VT.
- **Nothing the app does on its own focuses or navigates candi.** `pane_focus`, `tab_focus` and
  `workspace_focus` exist in the store API but have no caller in the UI. `pane_open_shell`,
  `tab_create` and `pane_split` go out with `focus: false` (the operator's default; the app
  never passes `focus: true`).
- **`pane_resize` only goes to shells this connection opened** (`pane_open_shell`, tracked in
  `store.ownedPanes`). The view controller checks this, and since this task `store.paneResize`
  drops every other pane before calling the host (`store053.test.tsx`).

If a candi TUI still jumps while the app is connected, the second client is another attach: for
example the user's own `jonggrang attach --remote`, or an older tunnel `term` client. It is not
this app.

## Calls by trigger

| When | Tool (args) | Cadence | Geometry / focus effect |
|---|---|---|---|
| connect | `host_info`, tool list, `agent_features`, `harness_status`, `pending_confirms`, `projects`, `set_project` / session follow | once per connect / reconnect | none |
| connect, snapshot | `workspace_list`, `tab_list`, `pane_list`, `layout_get`, `team_status`, `task_list`, `review_list`, `lease_requests`, task ledger | once, and again on an event reset | none (reads) |
| while online | `events/subscribe` (0.48+, push) or `events` long-poll | continuous | none |
| pane / process events | `pane_list` | trailing debounce (`paneRefreshMs`) | none |
| task / team events | `team_status`, `task_get`, `review_list`, `lease_requests` | 50 ms trailing debounce | none |
| while online | `ping` (0.53) or a timed `host_info` | every 15 s | none |
| a pane view is open (AgentView, LivePane) | `pane/subscribe` stream (scrollback 1000), `pane_read {screen: true}` for the first frame | continuous | none (no size sent) |
| a pane view is open, older host or no stream | `pane_read {lines, ansi: true}`, stripped to plain text by the bridge | 4 Hz while visible; every `hiddenEvery` ticks (4th) while hidden | none |
| focus mode, no stream | `pane_read {screen: true}` | every 120 ms | none |
| "Load earlier output" (shell panes only; an agent pane points to its Conversation) | `pane_read {offset, lines: 200, ansi: true}` | on click | none |
| agent conversation with no host transcript (pi, opencode, a 0.49 host) | `pane_read {lines, ansi: true}`, stripped by the bridge | 1 Hz while open | none |
| agent conversation | `agent_transcript`, `agent_prompt_list` | on open and on agent events | none |
| user sends a prompt | `agent_prompt` (text, wait) | on send | none (prompt typing does not resize; jonggrang2 checked this) |
| user Stop / queue actions | `agent_interrupt`, `agent_prompt_cancel`, `agent_prompt_send_now` | on click | none |
| user answers a question / confirm | `pane_keys` / `pane_send` to the agent pane | on click | input only; a non-shell API client does not claim geometry |
| user types in a shell view | `pane_write` (owned shell, 0.53) or `pane_send` / `pane_keys` | batched 12–400 ms while typing | input only |
| an owned shell's view is resized | `pane_resize {pane, cols, rows}` | 250 ms settle, only when the size changed, **owned shells only** | sizes that one app-owned pane |
| user "New shell" | `pane_open_shell` (0.53), else `tab_create {label: shell, focus: false}` / `pane_split {direction: down}` | on click | new pane; candi reflows that tab (`pane_split`) or adds a tab, without moving focus |
| user "Close shell" | `pane_close` | on click, after a dialog | reflows that tab |
| user "Zoom on host" (pane menu) | `pane_zoom {mode: toggle}` | on click | changes that tab's layout on the host (explicit) |
| user drags a host split divider (HostLayout) | `split_resize {ratio}` | debounced while dragging | resizes that tab's panes (explicit) |
| user drags a host tab (HostLayout) | `tab_move` | on drop | none |
| user applies a layout preset | `layout_apply` | on click | re-lays out that tab (explicit) |
| task / review / lease / team actions | `task_add`, `task_retry`, `task_cancel`, `review_approve`, `review_reject`, `lease_release`, `lease_keep`, `agent_add`, `agent_stop`, `agent_restart`, `link_send`, `mark_seen` | on click | none |
| files / git / memory screens | `files_list`, `files_read`, `grep`, `git_*`, `diff`, `memory_search`, `memory_get`, `report`, gate log | on open / click | none |

The explicit layout actions (zoom, divider drag, layout preset, close) change candi's layout
because the user asked for it. None of them runs on a timer, on mount or on focus.

## The real cause (jonggrang2 0.54, operator-no-geometry-claim-3)

On jonggrang 0.53 and older, a **plain-text** `pane_read` of scrollback (no `screen`, no
`ansi`) made candi wheel-scroll an idle full-screen agent with mouse reporting (pi, Claude Code
full screen) up to harvest its history and back down: the up-then-down jump, in the TUI and in
every pane stream. One `pane_read {lines: 40}` gave 43 pi repaints (103 KB). candi keys this on the
agent it detects in the pane, so a shell running `claude` counts too. ANSI reads, `screen: true`
reads and `pane/subscribe` never trigger it (candi `alt_screen_read_spec` harvests only
`format: text`, `source: recent`).

Since task `no-lines-read` the bridge never sends one, on any host: `Remote::pane_read` and
`pane_read_with` send a scrollback read as `ansi: true` and strip it (`remote::plain_of_ansi`),
so every app caller (the 4 Hz poll fallback, the agent conversation's scrollback parse, the
composer) is covered whatever the pane is. `screen: true` reads stay plain. The fake operator
counts plain scrollback reads (`scrolls`); `sdk053.rs` asserts none reach a 0.53 host. On 0.54+
the same path is used (the harvest is a `scroll_history` opt-in there, which the app never asks for).

## Follow-ups

- If a future view must type into a pane through a real candi client (a `term` stream), open it
  only while the user types there, and attach with `--follow-size` (candi 0.54+; feature-detect
  `host_info` version ≥ 0.54). Today no view needs one.

Screens: entry components the shell (src/shell) mounts. Each screen task fills
in its own folder; keep the export names and props stable. Every entry takes
ScreenProps { store, shell, item } from ./types.ts (overlays: { store, shell }).

  inbox/index.tsx     InboxScreen      view "inbox"     desktop tab, mobile Inbox tab root
                      ActivityScreen   view "activity"  desktop tab
  board/index.tsx     BoardScreen      view "board"     desktop tab, mobile Board tab root
  files/index.tsx     FilesScreen      view "files"     desktop tab, mobile Files tab root
                      MemoryScreen     view "memory"    desktop tab
  machines/index.tsx  MachinesScreen   view "machines"  desktop tab, mobile Machines tab root,
                                                        and the route when no machine is connected
                      MachinePage      item kind "machine" / "project"
  panes/index.tsx     AgentScreen      item kind "agent" (agent or shell pane: header,
                                       actions, Terminal, composer); mobile pushed page
  overlays/index.tsx  Overlays         mounted once over the window (toasts, dialogs)

Navigation: call props.shell.open(item, mode?) to open something (desktop tab /
split, tablet main view, mobile push), shell.back(), shell.inspect(item) for the
inspector, shell.openPalette(). itemKey/itemLabel in types.ts.
Placeholders render <EmptyState testID="screen-<name>">; tests of the shell
look for those ids, so keep a root testID "screen-<name>" when you fill them in.

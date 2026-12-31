// The inspector's content for the current selection (docs/design/README.md
// §4.6). Data the API lacks is left out, not faked.
import type { Store } from "../store";
import { itemLabel, type NavItem } from "../screens";
import { BOARD_STATUS, Inspector, type InspectorField, type Tone } from "../ui";
import { resolveAgentStatus } from "./status";

interface Section {
  title: string;
  fields: InspectorField[];
}

function details(store: Store, item: NavItem | null): { title: string; subtitle?: string; sections: Section[] } {
  if (!item) return { title: "No selection", sections: [] };
  if (item.kind === "agent") {
    const agent = store.agents().find((a) => a.name === item.name);
    const pane = store.panes().find((p) => p.id === item.pane || p.agent?.name === item.name);
    if (!agent) {
      const fields: InspectorField[] = [{ label: "pane", value: pane?.id ?? item.pane ?? "—" }];
      if (pane?.cwd) fields.push({ label: "cwd", value: pane.cwd });
      return { title: item.name, subtitle: "shell", sections: [{ title: "Pane", fields }] };
    }
    const status = BOARD_STATUS[resolveAgentStatus(pane?.agent?.status, agent.status)];
    const agentFields: InspectorField[] = [{ label: "status", value: `${status.glyph} ${status.label}`, tone: status.tone }];
    if (agent.role) agentFields.push({ label: "role", value: agent.role });
    if (agent.kind) agentFields.push({ label: "harness", value: agent.kind });
    if (agent.context_used != null) {
      const pct = Math.round(agent.context_used * 100);
      const tone: Tone = pct >= 85 ? "error" : pct >= 60 ? "warn" : "text";
      agentFields.push({ label: "context", value: `${pct}%`, tone });
    }
    if (pane) agentFields.push({ label: "pane", value: pane.id });
    const sections: Section[] = [{ title: "Agent", fields: agentFields }];
    const task = store.tasks().find((t) => t.assignee === item.name && t.status !== "done" && t.status !== "cancelled");
    if (task) {
      const fields: InspectorField[] = [
        { label: "id", value: task.id },
        { label: "title", value: task.title },
      ];
      if (task.status) fields.push({ label: "status", value: String(task.status) });
      if (task.deps?.length) fields.push({ label: "deps", value: task.deps.join(", ") });
      sections.unshift({ title: "Task", fields });
      const leases = store.board()?.leases.filter((l) => l.task === task.id || l.holder === item.name) ?? [];
      if (leases.length) sections.push({ title: `Leases (${leases.length})`, fields: leases.map((l) => ({ label: "held", value: l.glob })) });
    }
    return { title: item.name, subtitle: [item.project, item.machine].filter(Boolean).join(" on "), sections };
  }
  if (item.kind === "project") {
    const tasks = store.tasks();
    const done = tasks.filter((t) => t.status === "done").length;
    return {
      title: item.name,
      subtitle: "project",
      sections: [
        {
          title: "Team",
          fields: [
            { label: "agents", value: String(store.agents().length) },
            { label: "tasks", value: `${done}/${tasks.length} done` },
            { label: "approval", value: String(store.reviews().length), tone: store.reviews().length ? "review" : "text" },
          ],
        },
      ],
    };
  }
  if (item.kind === "machine") {
    const m = store.machines().find((x) => x.name === item.name);
    const fields: InspectorField[] = [];
    if (m) fields.push({ label: "mode", value: m.mode }, { label: "transport", value: m.transport });
    if (store.conn().machine === item.name) fields.push({ label: "state", value: store.conn().state });
    return { title: item.name, subtitle: "machine", sections: [{ title: "Machine", fields }] };
  }
  return { title: itemLabel(item), sections: [] };
}

export function InspectorPanel(props: { store: Store; item: NavItem | null; class?: string; testID?: string }) {
  const d = () => details(props.store, props.item);
  return <Inspector testID={props.testID ?? "inspector"} title={d().title} subtitle={d().subtitle} sections={d().sections} />;
}

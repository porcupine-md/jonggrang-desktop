// Agent markdown as the Conversation draws it (assistant replies, the drawer's Conversation tab,
// the plan card): NSH's TextView, so CommonMark + GFM (tables, task lists, strikethrough, quotes,
// rules, links, nested lists) are all native, selectable, and code blocks carry a copy button.
// Restyled to the Conversation's type scale (14/21), not TextView's 15/25.5 reading typography.
// Tables size columns to their content, wrap long cells, and scroll sideways when wider than the
// Conversation.
import { Clipboard, Text, View } from "nsh";
import { Button as BaseButton, TextView, type TextViewClasses, type TextViewTable } from "nsh/base";
import { Icon } from "../../ui";
import { agentMarkdown, tableMarkdown } from "./markdown";

const CLASSES: TextViewClasses = {
  root: "gap-2 text-[14px] leading-[21px] text-foreground",
  paragraph: "text-[14px] leading-[21px] text-foreground",
  heading: "mt-1 font-semibold text-strong",
  heading1: "text-[17px] leading-[24px]",
  heading2: "text-[16px] leading-[22px]",
  heading3: "text-[15px] leading-[21px]",
  heading4: "text-[14px] leading-[21px]",
  heading5: "text-[14px] leading-[21px]",
  heading6: "text-[14px] leading-[21px] text-muted-foreground",
  strong: "font-semibold text-strong",
  code: "rounded-[3px] bg-raised font-mono text-[12.5px] text-strong",
  link: "text-tone-blue",
  strikethrough: "text-muted-foreground",
  blockquote: "border-l-2 border-hairline pl-3 text-muted-foreground",
  list: "gap-1",
  listMarker: "text-muted-foreground",
  codeBlock: "rounded-md border border-hairline bg-surface",
  codeBlockCode: "font-mono text-[12.5px] leading-[18px] text-foreground",
  rule: "bg-hairline",
  table: "gap-1",
  tableGrid: "rounded-md border border-hairline",
  tableHead: "bg-surface",
  tableRow: "border-t border-hairline",
  tableHeaderCell: "px-3 py-1.5 text-[13px] leading-[19px] font-semibold text-strong",
  tableCell: "px-3 py-1.5 text-[13px] leading-[19px] text-foreground",
};

/** "Copy as markdown" over a table: the table written back as GFM. */
function TableActions(props: { table: TextViewTable }) {
  return (
    <View class="flex-row justify-end">
      <BaseButton
        testID="tx-md-table-copy"
        accessibilityLabel="Copy table as markdown"
        onPress={() => void Clipboard.writeText(tableMarkdown(props.table)).catch(() => {})}
        class="flex-row items-center gap-1 rounded-[4px] px-1.5 py-0.5 hover:bg-raised">
        <Icon name="copy" size={12} tone="faint" />
        <Text class="text-[11.5px] leading-[15px] text-muted-foreground">Copy as markdown</Text>
      </BaseButton>
    </View>
  );
}

/** Agent markdown (headings, lists and task lists, quotes, rules, code, tables, links). */
export function Markdown(props: { text: string; testID?: string }) {
  return (
    <TextView
      testID={props.testID ?? "tx-markdown"}
      markdown={agentMarkdown(props.text)}
      options={{ preserveLineBreaks: true, math: false, html: false, images: false, alerts: true }}
      classes={CLASSES}
      selectable
      links="open"
      codeBlockActions={[{ id: "copy", label: "Copy code" }]}
      renderTableActions={(t) => <TableActions table={t} />}
    />
  );
}

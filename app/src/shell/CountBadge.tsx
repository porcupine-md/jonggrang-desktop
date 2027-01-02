// The Inbox count (design/previews/v3/desktop-main.png, mobile-01): a solid red
// circle with white text, in the sidebar's Inbox row and the phone pill nav. Only
// the agents needing you are counted here; done-unseen is the blue dot on rows.
import { Text, View } from "nsh";

export function CountBadge(props: { n: number; label: string; testID?: string }) {
  return (
    <View
      testID={props.testID}
      accessibilityLabel={`${props.n} ${props.label}`}
      class="h-[18px] min-w-[18px] items-center justify-center rounded-full bg-tone-red px-[5px]"
    >
      {/* White on red in both themes (on-tone is dark in the dark theme). */}
      <Text class="font-sans text-[11px] leading-[14px] font-bold text-white">{String(props.n)}</Text>
    </View>
  );
}

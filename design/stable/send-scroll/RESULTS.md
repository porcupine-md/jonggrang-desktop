# send-scroll-jump: real-host before / after

User report: each message sent from the composer made the Conversation jump (to the top, then back
down). Driver: `sendscroll.py` (run by `scripts/e2e-real/run.sh --driver`). It captures every
Conversation scroll event through the `jonggrang.scrollTrace` storage key plus frames at about 17 fps
around each send. `gap` is how far the content's end is below the viewport's bottom at each event.
While the user is at the end it must stay 0.

| Run | App | Session | Sends | Sends with a frame off the end | Max gap after a send |
|---|---|---|---|---|---|
| [before](before/report.md) | 42457f2 (frozen) | jge2e-270102-134533-1656 | 5 + 5, short replies | 2 / 10 | 70 pt |
| [after-1](after-1/report.md) | row keys + reset keeps items, follow from onLayout | jge2e-270102-135956-8447 | 6 + 6, odd sends 25-line replies | 11 / 12 | 633 pt |
| [after-2](after-2/report.md) | + follow by `reveal` of the end marker in the same turn | jge2e-270102-140636-457 | 6 + 6, odd sends 25-line replies | 0 / 12 | 0 pt |

Agents: worker-1 is claude:haiku and worker-2 is pi. None of the runs saw a flash frame, a
frame unlike both of its neighbours.

## What was wrong

1. **Every row was rebuilt on each update.** The rows were keyed by the identity of a fresh `Shown`
   object. A send changes the store (state, queue, transcript events), and each change rebuilt
   every row. That can leave the content empty for a frame and clamp the offset to 0, the likely cause
   of the jump to the top on long conversations (no run here reproduced a jump to the top). Fix: `rowKey` (index, kind and content) in `model.ts`.
2. **A host transcript reset cleared the items** before the refetch came back, so the list was
   empty and then full again. Fix: `resetTx` in `agentModel.ts` now keeps the items, collects
   every page and then swaps them in.
3. **The follow was one frame late.** `scrollToEnd` ran from the content's `onLayout`, which comes
   after the native layout and paint. Each new row (the user's bubble, 70–90 pt) or reply (up to
   633 pt) was first drawn below the viewport, and the view caught up 50 ms later. The before run
   shows this on short transcripts, and after-1 shows it on every send once the content exceeds the
   viewport. Fix: when the shown rows change and the user is at the end, the end marker is revealed
   in the same turn (`reveal({vertical: "end", animated: false})`). `reveal` applies once this
   turn's changes are laid out, so the first frame with the new row is already at the end.
   `onLayout` of the content and of the viewport (a queued chip or a growing composer) still
   follows as a backstop.

If the user has scrolled up, the view stays put, and new rows show the "New messages ↓" chip
(`conversation-new`). Headless regression guards: `app/src/screens/agent/sendscroll.test.tsx`.

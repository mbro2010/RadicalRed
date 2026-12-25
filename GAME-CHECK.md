# What to check in the running game: team cards, team set-up and better teams, as one update

**Build:** branch `claude/all-three`, commit `6a43f5e` (the app is as of that commit; later ones on the branch only touch notes, tests and tools). It calls itself v148.
**It has in it:** the live v146, team cards (v145, `89ab37a`), team set-up (v144, `c56d918`), better teams (v147, `667c42d`), and what joining them needed.
**Don't publish.** That waits for the player's yes, once for all of it. The version to go back to is v146.
Use a copy of a save, never the real one, and keep results and save details out of this repository: it's public.

## Files to publish

Two are new and must go up with the rest: **`app/next/six.js`** and **`app/coach/deeper.js`** (`index.html` loads both; `old.html` loads only `deeper.js`).

- `app/advice.js`
- `app/coach/battle.js`
- `app/coach/candy.js`
- `app/coach/deeper.js` (new)
- `app/coach/draw.js`
- `app/coach/extras.js`
- `app/coach/follow.js`
- `app/coach/live.js`
- `app/coach/plan.js`
- `app/coach/runs.js`
- `app/coach/setup.js`
- `app/emu/play-worker.js`
- `app/index.html`
- `app/next/base.css`
- `app/next/moment.js`
- `app/next/next.css`
- `app/next/panel.js`
- `app/next/signal.js`
- `app/next/six.js` (new)
- `app/old.html`
- `app/play.js`
- `app/sim.js`
- `app/worker.js`

23 files, against the live v146 (`551201b`).

## New since the last checks: do these first

1. **A TM over a move, with a full moveset.** The set-up used to hang on "Stop trying to teach ...?" It should finish; press Stop once in the middle of a TM as well, and press Carry on after. If a move can't be found in the list after three looks, it ends with a line that names it, and doesn't sit there.
2. **Eevee evolving at Lv 9** into Sylveon (and one evolving with nothing new to learn): not handed over; the right moves stay.
3. **Stop past the PC steps:** the line counts what's done ("after 7 of 25 changes"), not 0.
4. **"Check your PC now"** never comes up after a Stop, whether pressed in the PC, just after it, or later. Wait 20 seconds each time. The two builds both changed this code, so try it a few times.
5. **How sure, on the cards.** After Pick my six for a fight under 97% nobody faints:
   - The six come first and work at once. Under them: "Looking for a better team: N%", N going up. The cards don't flicker or jump while it does, and a scroll down stays put.
   - At the end: "Clear pick ..." or "Too close to call ...". Upright, the title may add "still looking", "clear pick" or "close call"; never as a second line, and never sideways.
   - More has "Stop looking" while it looks, and "Think harder" after a stop.
   - Set up while it's looking: the plan stays. If a better team turns up, the bar has "Use the better team" and "Carry on". Take it once, leave it once.
6. **Set-up buttons on the cards** use the new set-up: the count of changes on the button goes down as it works, Stop then Carry on finishes, and "All six are ready" only when the game matches.

## Pictures, upright and sideways

- `MENU=1 PLANTABS=1 SAVES=1 STATES=1 RR_ROM=<game> node tools/phone_check.js <out> <save>`, then `TABS=1 STATES=1`.
- New states: `sixsure` and `sixbetter`, with `six`, `sixlong`, `sixready`, `sixleft`, `sixwork`, `sixmore`, `sixfoe`.
- Bad signs: OF THE CARDS CUT OFF, ROWS RUN ... PAST THE RIGHT EDGE, RUNS OUT SIDEWAYS, page errors.
- By eye: **all six in view in every one of them, both ways up** (the player asked for that first); in `sixbetter` the three buttons fit the bar and cover no card.
- The long plan (Back to the tabs, or More, Show the long plan): the "Hold ..." line uses the card's full width, both ways up. None of this was seen in a browser here.

## One pass of the whole thing

7. One long set-up (20 changes or more) with a PC swap, natures, a berry, a TM and a relearned move, from the cards, sideways, kept open: ends ready, and the game shows the same.
8. A wild battle while it's looking: it waits, turn picks come as fast as usual, it goes on after. The boss fight: it stops, the plan stays, and neither a note nor the bar covers a card.
9. Reload while it's looking: the plan is still there, nothing starts by itself, and Think harder is offered.
10. A fight at 97% or more, and a double: no search. The double says it's an estimate.
11. A hard fight: the plan is never swapped for one where nobody faints less often.
12. Walk around at 1x and 3x while it looks: no stutter, no stuck buttons.
13. More, then their team, another fight, mark as beaten and back, the long plan and back. Keep open holds through those.

Seconds to note: the quick plan, and the whole search (log lines `plan` and `deepDone`). The whole search is about 3.2 to 4.1 times the quick plan, counted in battles.

## Passed before, no need to repeat

- Set-ups of 25 changes or more end right; natures changed late; Eevee at Lv 17, all four ways; no "(0 of 0 changes done)"; a berry that ran out said once.
- The cards alone (89ab37a): boxes, under the plan's level, More's rows, Keep open, their team.
- The move fixes, live as v146.

## Tests and the gate, on this commit

- All 500 tests pass here (without the game file).
- **Saved boss fights against the live v146, two tries each (five where the first two came out lower):** none worse out of 12 (8 singles, 4 doubles); where the plans differ, they are better or the same within the noise. The held-back quarter wasn't run.
- **Plan time, the quick plan only:** 1.18 times the live one over all 12, which passes (limit 1.3). On the 8 singles alone it is 1.31, on the 4 doubles 1.01. So time a few singles on the real page.
- **Saved odd picks and logged turns:** nothing changed. All 12 saved cases come out as on the live version (7 right, 5 known bad ones still open), and all 118 logged turns get the same pick.

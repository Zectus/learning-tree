# Opus 5.6's Review: Learning Tree

_Review date: 2026-12-23 · Reviewed commit: `83139c9` · **Status: findings 1–12 are fixed.** Line numbers below refer to the reviewed commit._

Two parts: the bug review, then [what the project's owner would criticize](#part-2-what-the-owner-would-criticize), based on the pushback in earlier threads.

# Part 1: bugs

Every bug below was reproduced, not just read. "Chrome" means a real headless Chrome run. "Harness" means the repo's own jsdom harness with localStorage carried across simulated reloads and, for sync cases, an in-memory stand-in for Firebase. Nothing was run against the live database.

## Summary

The UI, lesson renderer and catalog were in good shape. The save layer wasn't: several normal sequences (open, close, reopen) destroyed work without the user editing anything. The two worst arrived on 2026-12-13 with instant session restore (`9a8c311`).

| # | Severity | Finding | Proof |
|---|---|---|---|
| 1 | **Critical** | Large guest trees lose every lesson after a reload | Chrome: 30 saved lessons → 0 |
| 2 | **Critical** | Reading one built-in lesson, then reloading, breaks that built-in tree | Chrome: 12 lessons → 1 |
| 3 | **Critical** | Opening and closing a stale device overwrites newer trees in the cloud | Harness: 3 topics → 1 |
| 4 | **High** | Scrolling a lesson on a stale device erases progress made elsewhere | Harness: 3 done → 0, notes gone |
| 5 | **High** | On phones, a new unsaved tree is lost if the browser discards the tab | Harness: nothing restored |
| 6 | **High** | A shared study-track file can run third-party script in the app | Chrome: script ran and read app storage |
| 7 | **High** | One failed progress load means nothing is saved for the whole session | Harness: 0 saved, cloud or local |
| 8 | Medium | Quiz answers are only saved if you scroll afterwards or finish | Harness: 2 answers and 1 bonus lost |
| 9 | Medium | CI is red, doesn't block deploys, and the site deploys twice per push | GitHub API, local run |
| 10 | Medium | Two of 43 sampled quiz questions have a second correct option | Checked by hand |
| 11 | Medium | No password reset; guest trees silently vanish from view on sign-in | Code, harness |
| 12 | Low | README describes removed features | Code |

### How each was fixed

| # | Fix | Guarded by |
|---|---|---|
| 1, 2, 3, 5 | Each open tree remembers which stored version it matches (`state.savedTree`); only real edits are saved. Conflicting edits keep both versions. Built-in lesson text is never copied into saved trees. Broken copies heal on open. | `test/saving.test.js` |
| 4, 7, 8 | Progress is saved per topic and per field, merged with other devices, kept locally until the server confirms, and saved on every answer | `test/saving.test.js` |
| 6 | IDs escaped, length-capped, and the CSP lists exact library paths | `test/tracks.test.js` |
| 9 | `firebase-tools` pinned to 15; deploys wait for all tests | the workflows |
| 10 | 14 defective questions fixed in English and Spanish ([follow-up](#follow-up-the-rest-of-the-questions)); the lesson prompt now checks every wrong option | — |
| 11 | Password reset, account deletion, and guest trees brought along on sign-in | `test/account.test.js`, `test/saving.test.js` |
| 12 | README rewritten where it was stale | — |

**Needs the owner:** set **Settings → Pages → Source** to **GitHub Actions**, and deploy the database rules (`npx firebase-tools@15 deploy --only database`) so a deleted account's username becomes free again.

## Data loss

### 1. Large guest trees lose every lesson

When a tree is over 1.2M characters, the session cache stores it without lessons (`partial`, [library.js:1104-1108](js/persistence/library.js#L1104-L1108)). `hydratePartialCachedTree()` puts them back, but it is only called on the signed-in path ([library.js:711](js/persistence/library.js#L711)), never for guests ([library.js:731-738](js/persistence/library.js#L731-L738)). The canvas then has no lessons, autosave sees a difference from the saved copy, and saves the empty version.

Signed-in users have a smaller version of this: closing the page before hydration finishes, or if it fails (its `catch` is empty), saves the lesson-less tree.

### 2. Built-in trees turn into broken copies

On restore, only the lesson that was open gets its `loadedTxt` back; every other lesson read earlier gets `null` ([library.js:1221](js/persistence/library.js#L1221)). `isUnmodifiedBuiltinTree()` ([catalog.js:166](js/persistence/catalog.js#L166)) then reports the tree as edited, and autosave replaces the lightweight pointer with a full copy holding only the lessons already read.

Explore's **Open tree** prefers that saved copy, so the other lessons can't be reached: clicking a topic shows the "generate a prompt" modal. Language switching stops working for that tree too.

Trigger: read one lesson, close it, reload, leave.

### 3. A stale device overwrites newer cloud trees

There are two independent paths:

- **Autosave without edits.** The restored tree comes from the local cache. The cloud list loads as summaries, and [library.js:961](js/persistence/library.js#L961) skips the "did anything change?" check for summaries. So closing the laptop writes its old copy over what the phone saved.
- **Outbox replay.** Exit saves are queued and removed only once the server confirms, which usually can't happen because the page is closing. The next visit replays the queue without comparing dates ([library.js:928-934](js/persistence/library.js#L928-L934)). Just opening the laptop is enough, and it can also bring back trees deleted elsewhere.

### 4. A stale device erases progress

Cloud progress is read once at sign-in, then each save writes the **whole tree's** progress ([progress.js:390-408](js/persistence/progress.js#L390-L408), [progress.js:320-327](js/persistence/progress.js#L320-L327)). Scrolling counts as a change. This is what remains of Opus 5.5's H3: that fix narrowed the overwrite from "all progress" to "all progress in this tree". The rules already accept an `updatedAt` per topic, but no code writes it.

### 5. New trees are lost on phones

Autosave runs only on `pagehide`. When a phone browser discards a background tab, `pagehide` doesn't fire. `saveLastSession()` does run when the tab is hidden, but gives up if the tree was never saved ([library.js:1123](js/persistence/library.js#L1123)). The core workflow is "copy the prompt, switch to the AI app, come back", which is exactly when tabs get discarded.

### 7. One failed progress load disables saving

After a failed load, `progressReady` stays false and nothing retries ([progress.js:265-273](js/persistence/progress.js#L265-L273)). The message says changes "won't sync until it reconnects", but there is no reconnect, and nothing is kept locally either.

### 8. Answers aren't saved when given

`handleOptionClick` saves only when the last question is answered, and `handleBonusClick` never saves ([viewer.js:338-365](js/learn/viewer.js#L338-L365)). Notes and scroll position also wait 500 ms on timers that aren't flushed when the page closes.

### Suggested fix for 1–5, 7 and 8

These share one cause: the app saves because the canvas *differs from the stored copy*, not because *the user changed something*.

1. **Record a baseline whenever a tree is loaded or restored, and autosave only if the tree differs from that baseline.** This alone stops 1, 2 and the first half of 3.
2. **Restore correctly.** Hydrate partial trees for guests, and leave built-in lesson text out of the cache since it can be refetched.
3. **Compare `savedAt` before any cloud write.** If the cloud is newer and this device has real edits, save them as a second copy instead of overwriting.
4. **Save progress per topic with `updatedAt`**, merge newest-wins, and refresh when the tab becomes visible.
5. **On hide, stage never-saved trees in the session cache.** This keeps the existing "don't autosave to My Trees on focus loss" decision.
6. **Retry a failed progress load** on `online` and on tab focus, keeping unsaved changes locally until then.
7. **Save on every answer**, and flush the note and scroll timers on hide.
8. **Repair broken built-in copies** by relinking saved trees whose structure still matches the catalog.

## Security

### 6. Script injection through study-track files

Custom tree IDs from an imported track are placed in HTML attributes unescaped (`data-math-id`, `data-from`, `data-to`; [explorer.js:610](js/collection/explorer.js#L610), 841, 890, 969, 974, 1080, 1405). An ID containing `">` adds arbitrary HTML.

The CSP blocks inline script, but it allows all of `cdn.jsdelivr.net`, which serves any npm package. An injected `<iframe srcdoc>` loaded a jsDelivr script that ran with the app's origin and could read its storage, which is also where Firebase keeps the sign-in session. The victim has to import a malicious track file.

**Fix:** escape those IDs with `svEsc`, reject IDs outside `[A-Za-z0-9_-]` in `validateAndNormalizeTrack`, and narrow the CSP to the exact CDN package paths in use.

## Project flow

### 9. CI and deployment

- **Why it's red:** `test.yml` installs the latest `firebase-tools`. Version 16.0.0 (2026-12-16) requires Java 25; the workflow provides 21. The database rules are unchanged. Pin `firebase-tools@15`, or move to Java 25.
- **Red doesn't stop a deploy.** `deploy-pages.yml` runs only `npm test`, so it published this commit anyway.
- **Two deployments race.** GitHub's old branch deployment still runs beside the new Actions one. They finished three seconds apart; the bundle happened to win. Set **Settings → Pages → Source** to **GitHub Actions**.
- `actions/*@v4` and `setup-java@v4` now show deprecation warnings.

### Why the tests missed all this

The restore tests check what is *on screen* after reopening, never what is *stored* after leaving again. Add one reusable test: **open → leave → reopen → leave, and storage must be unchanged.** Run it for a small tree, a tree over 1.2M characters, a built-in tree, and a signed-in tree changed on another device.

`TODO.md` also records the Opus 5.5 hardening as complete, while H3 was only partly fixed. Closing a finding should require a test that fails without the fix.

### Structure

`library.js` is 1,849 lines and coordinates IndexedDB, a pending buffer, an exit outbox, a metadata cache, two session records and the cloud. Most findings here are disagreements between those copies. Give it one "is this dirty, and which version is newer?" module before adding features to it. The rest of the codebase doesn't need restructuring.

## Catalog

All 430 lessons were rendered in Chrome: **0** KaTeX errors, **0** structural errors, and no broken expressions across 635 graphs. The correct option is the longest one 17.9% of the time (20% would be chance), so length doesn't give answers away.

### 10. Questions with two correct options

I worked through 43 English questions. The marked answer was right every time, but two have a second correct option, so a learner can be marked wrong for a right answer. Both exist in English and Spanish.

- `cayley_hamilton_and_minimal_polynomial`, Question 4 (line 251): **C** is also true. If a real \(A\) with \(A^3 = I\) is diagonalizable over \(\mathbb{R}\), its only possible eigenvalue is 1, so \(A = I\).
- `proof_by_contraposition`, Bonus 1 (line 188): **E** is also valid. If \(3 \nmid n\), then \(n^2 + 1 \equiv 2 \pmod 3\), which is a clean proof by contraposition.

Both are "which statement…" questions, so that group was checked next.

#### Follow-up: the rest of the questions

I then worked through 594 of the 1,448 English questions, testing every option: all 526 that ask "which…" or "what must be true", and all 68 in *Elementary Vectors*. Twelve more were defective, in both languages:

- **Marked answer wrong:** `absolute_value_graph_transformations` Bonus 3 (\(f(x) = x\) was a counterexample).
- **Impossible premise:** `inverse_trig_with_compound_angles` Q4 (\(u, v < 1\) with \(uv > 1\)).
- **Two correct options:** `eigenvalues_eigenvectors_and_eigenspaces` Q1, `ramsey_numbers_and_pigeonhole` Q1, `composition_and_inverse_functions` Bonus 1, `lines_in_space` Q1, `existence_uniqueness_and_counterexamples` Q3, `rigid_transformations_shifts_and_reflections` Bonus 3, `triangle_area_and_law_of_sines` Q3, `sum_and_difference_identities` Q1.
- **Ambiguous:** `eigenvalues_eigenvectors_and_eigenspaces` Bonus 1, `proof_by_cases_and_wlog` Q3.

The other 854 ask for a single computed value and were **not** solved again. A script compared the options it could read as numbers (about 29% of all options) and found no other duplicates.

**Drafting notes were published.** About a dozen passages showed the author changing its mind ("wait, check both (D) and (E)… Let us replace (E)"), one of them inside an answer option. All are rewritten, and `test/catalog.test.js` now fails if that kind of text comes back.

Coverage: 15 trees are complete in both languages. Banach Spaces has 2 of 20 lessons and no Spanish.

## Smaller items

- **11a. No password reset.** Email users who forget their password are locked out for good. There is no account deletion either.
- **11b. Guest trees on sign-in.** They upload only if the account is empty. Otherwise they stay in the browser with no message. Offer "Add N trees from this browser".
- **12. README.** It still documents the first-visit tutorial, in-app batch generation, "no build step", and English-only catalog names.
- **Leftovers removed:** the `lt_handoff` checks in `library.js`, and the unreachable `fixed` build mode in `explorer.js`.

## What's working well

- Lesson text, labels and names are escaped consistently; finding 6 is the exception.
- Failed saves roll back the UI, and a failed library load blocks writes, as Opus 5.5 asked.
- Libraries are pinned with integrity hashes and loaded only when needed.
- The tests run the real page in script order, which made these bugs quick to reproduce.
- The lesson prompt is precise, and catalog quality shows it.

# Part 2: what the owner would criticize

## What past pushback was about

Most frequent first, across this project and the video toolkit:

1. **It looks like generic AI output** instead of following the site's own design: tints, blue buttons, browser-default dialogs, emojis.
2. **Too much of it.** Long menus, crowded screens, extra features. The usual instruction was to keep the simplest version.
3. **Nobody walked through it as a user.** Instructions pointing at things you can't find, buttons that do nothing, views that open too small to read.
4. **The teaching.** Results stated before their reason, leaps, breathless prose, answers without an explanation.
5. **Speed.** Slow loads, slow renders.
6. **Process.** Finished work not pushed, jargon, claims stronger than the evidence, fixing one example instead of every case like it.

## Applied to the current state

Ranked by how much it would bother someone using the site.

| Criticism | Status |
|---|---|
| A wrong answer says "incorrect" and never why | The app and the lesson prompt support explanations. *Elementary Vectors* is the sample; **15 trees still have none** |
| A finished lesson is a dead end | Fixed: score, next topic, and "try the ones I missed" |
| Lessons shout: about 5,500 all-caps words and 3,200 exclamation marks | Fixed in all 430 files, and the prompt asks for a calm voice |
| Explore opens on subjects with nothing ready to study | Fixed: opens on the ready-made trees and says so where there are none |
| Trees open too small to read, and locked topics are nearly invisible | Fixed |
| The first screen's buttons look disabled | Fixed |
| "Browse" and "Explore" sound the same, and are the same word in Spanish | Fixed: the mode is now "Study" |
| Explore repeats titles, dots and "+4" badges | Removed |
| My Trees doesn't list the tree you're studying | Fixed |
| The determinants tree is far above the first-semester syllabus | **Open:** mark the advanced topics optional |
| Banach Spaces has 2 of 20 lessons | **Open:** finish it or hide it |
| Lessons contain the AI's own drafting notes, and some questions punish a right answer | Fixed where found; 854 single-value questions not re-solved |
| Logic and induction lessons have almost no visuals | **Open** |
| Lessons average 1,830 words, and 263 paragraphs open with "Notice how/that" | **Open** |

# Incident notes

All of these happened in tests on 24 and 25 December 2026, before any rider used the app.

## 1. A new server copy spread wrong answers
- **Effect:** 21,620 of 40,000 requests were told "no such stop".
- **Cause:** a copy that had not loaded its data yet answered 404. The cache kept the 404 and gave it to everyone.
- **Fix:** it answers 503 until it has data, so the edge tries the other copy. The clean repeat had 0 failures in 125,000.
- **Lesson:** "I don't know yet" and "it doesn't exist" are different answers. Caches make the wrong one permanent.

## 2. Junk requests walked past the cache
- **Effect:** 105,964 of 200,000 junk requests reached the API.
- **Cause:** one address per stop. Every made-up stop number was a new address the cache had never seen.
- **Fix:** 512 fixed groups. Junk that reached the API fell to 1,000.
- **Lesson:** if strangers can invent addresses, the cache protects nothing.

## 3. Riders got the same warning twice
- **Effect:** 1,135 repeats in 10,000 warnings, with no crash.
- **Cause:** a sender's claim on a warning ran out while a slow push service was still replying, so another sender took it.
- **Fix:** a send must start by 50% of the claim and give up by 90%. Repeats fell to 0.
- **Lesson:** a claim must outlast the slowest thing done under it.

## 4. "Go now" for a 1 in 20 chance (25 December, phone page)
- **Effect:** riders with almost no chance were told to rush, 20 minutes before their train.
- **Cause:** the amber answer covered everything from 5% up, and always said "now".
- **Fix:** below 50% the page names a time you can keep. Above it, it gives the latest useful moment to leave. A test holds this.
- **Lesson:** automated checks all passed. Looking at the picture found it.

## 5. Everything was down and nothing paged (25 December, first run on real Prometheus)
- **Effect:** both API copies were dead for almost 3 minutes. The only sign was a low-priority "city data" ticket on its way.
- **Cause:** the alerts compared numbers the API reports. A dead API reports none, and "nothing is above 120" is never true.
- **Fix:** a separate alert for "is it up at all". It fired 73 seconds after the same failure. The rules now have timing tests in CI.
- **Lesson:** an alert that has never fired is a guess.

## 6. Planned updates dropped a few requests (25 December, Kubernetes)
- **Effect:** 6 of 175,000 requests failed while the edge was updated.
- **Cause:** the old copy hung up on idle connections at the moment clients reused them.
- **Fix:** it now keeps them open for 10 more seconds while stopping. Three more updates: 0 of 600,000 failed.

## 7. The 95% promise was kept 91% of the time (25 December, first unseen morning)
- **Effect:** of 2,083 rides promised at 95%, 91.2% would have been on time.
- **Cause:** one average error for all buses. A bus waiting to start its trip, or running ahead, behaves differently from one that is late, and Christmas morning differed from the day before.
- **Fix:** separate errors for each situation, and a correction from the last two hours of the same day. The method was then frozen and judged only on later rides.
- **Lesson:** a promise checked only on the day it was learned from is not checked.

## 8. Quiet stops showed times up to 198 seconds old (25 December, pretend hosting)
- **Effect:** nothing failed, so no alert fired. The first rider to look at a quiet stop got whatever the cache last had.
- **Cause:** the cache was allowed to hand out an old copy of any age while it fetched a new one.
- **Fix:** that is now limited. In the repeats, the oldest answer was 75 seconds old, with both servers off. An hour-long test then showed one more path: 122 seconds, because the cache waited too long on an unplugged server. It now gives up after 2 seconds, and the repeat showed 39.
- **Lesson:** measure how old answers are, not only whether they arrive.

## 9. On a very weak signal the page never finished (25 December, bad-signal test)
- **Effect:** at 200 kbit/s with 5% loss, no answer after 90 seconds.
- **Cause:** the page gave up on slow downloads after 6 seconds and started them again from zero, for ever.
- **Fix:** downloads are never cancelled, buses that go straight there are fetched first, and saved copies are shown at once. First answer in about 14 seconds, later visits in 2.3.
- **Lesson:** a time limit that restarts the work can be worse than no limit.

## 10. Halfway to the stop, it said you had missed your bus (25 December, walking through the page)
- **Effect:** the page kept planning from your front door after you had left.
- **Fix:** "I'm leaving now". It then follows your bus, tells you when a better one exists, and follows the bus you are on.
- **Lesson:** every test passed because every test stopped at the first answer.

## 11. Delivered warnings were recorded as too late (25 December, scaling test)
- **Effect:** none for riders. 176 of 250,000 warnings reached the phone in time but were written down as "too late", so our own record was wrong.
- **Cause:** one sender closed every expired warning, including those another sender was sending at that moment.
- **Fix:** a warning in someone's hands is left to them. A test now fails without this.
- **Lesson:** compare your records with what the other side received. Ours looked perfectly consistent on their own.

## 12. The page was too wide on a computer with other letters (25 December, first run on GitHub)
- **Effect:** where letters are wider than on a Mac, a time like "10:08 am" ran 23 pixels off the side of a phone screen.
- **Cause:** the big time was told never to break onto a second line, and every test here ran with the Mac's own letters.
- **Fix:** "am" moves to its own line when it doesn't fit. Every screen is now also measured with wide letters.
- **Lesson:** the first run on someone else's computer found what every run on mine missed: I had never varied the letters.

## 13. A "safe" time was up to a minute too early (25 December, while filming the demo)
- **Effect:** "Not certain. 18 in 20 chance you're there by 6:06 pm. Tell them 6:06 pm to be safe." The safe time was really somewhere between 6:06 and 6:07.
- **Cause:** every time on the page was rounded down to the minute. That is right for "leave by" and wrong for a time you promise someone.
- **Fix:** times you promise are now rounded up. The page test compares the safe time with the one you asked for.
- **Lesson:** rounding has a safe direction, and it depends on what the reader will do with the number.

## 14. In the evening, buses that were running showed as "no bus" (25 December, found while taking screenshots)
- **Effect:** from about 5 pm, buses due after 6 pm disappeared from the page. By 6:45 pm riders could see 833 arrivals out of about 21,000. The page said "you probably won't make it" for trips that were fine. Only I was using it. In a real launch this would have been the worst one here.
- **Cause:** from 6 pm, midnight UTC, the city stamps tonight's buses with tomorrow's date. We trusted the date, so they looked a day away. The timetable didn't fill the gap, because those buses *were* in the live data.
- **Why nobody noticed:** every check was green. The answers were fresh, complete and quick. They were also empty.
- **Fix:** a time about a day away is moved back when that puts it on this same bus's timetable. Riders see 98.5% of expected arrivals again. The learning step uses the same correction.
- **New alarm:** the timetable says how many buses riders should see. Under 70% for 5 minutes now wakes someone.
- **Lesson:** "is it up?" and "is it fresh?" don't ask "is it true?". Compare what you serve with a second source.
- **A second trap:** checking the fix, trips with a change scored 88.2% instead of 95%. The cause was our own three-hour recording gap that afternoon, which the judge counted as missed buses. Trips that touch a gap are now left out by the clock, not by how they ended: 96.1%.

# The ordinary-weekday test

**Written on 26 December 2026, before any of the test days happened.** The first results came from a holiday with light traffic. This test asks whether the promise holds on normal working days. The rules are fixed here first, so nobody can pick the good days later.

## The claim being tested

> When the page says "95% sure", at least 95% of those bus rides are on time, on ordinary weekdays.

It holds if all test days together reach 95%. If they don't, the README will say so.

## The rules

| | |
|---|---|
| **Test days** | The ten weekdays from Monday 4 to Friday 15 January 2027 |
| **Why those** | The city's own timetable runs a reduced weekday service on 28 to 30 December and a special one on the 31st. Its ordinary weekday service starts on 4 January |
| **Learning days** | Recorded days before the one being judged. The first test day learns from 28 to 31 December |
| **When a day is left out** | Only if more than 60 minutes between 6 am and 10 pm weren't recorded. That is checked before anything is scored. The next ordinary weekday replaces it, up to 29 January |
| **When a day is not left out** | Snow, cold, road closures, strikes, bad city data. Those are the point |
| **Method** | Frozen. The files and their fingerprints are in [`weekday-test-frozen-2026-12-26.txt`](../load/results/weekday-test-frozen-2026-12-26.txt). Any change means a new test on new days |

## What will be published, whatever it says

- All test days together, with the range from re-drawing whole days. Buses on one day share its weather and traffic, so a day is the real unit of evidence.
- Each day on its own, the morning rush (6:30 to 9:00) and the evening rush (3:30 to 6:30).
- Trips with one change of bus, and trains.
- The same rides with two simple habits: trusting the city's time, and always being 4 minutes early.
- Days that were left out, and why.

## How it's recorded

A [small job](../.github/workflows/record.yml) on GitHub's machines saves the city's live feed each time it changes, about every 30 seconds, from 3:43 am to midnight on weekdays. The files go to this repo's [bus-recordings release](https://github.com/saadz-khan/will-i-make-my-bus/releases/tag/bus-recordings), so anyone can repeat the test. It stops by itself after 29 January. A run that misses more than 15 minutes fails, and GitHub emails me.

My laptop did this first. It slept, and lost most of 26 December.

## Repeat it

```bash
scripts/weekdays.sh 2026-12-28 2026-12-29 2026-12-30 2026-12-31 -- 2027-01-04 2027-01-05 2027-01-06 2027-01-07 2027-01-08 2027-01-11 2027-01-12 2027-01-13 2027-01-14 2027-01-15
```

## What it still can't show

- Ten days in January say nothing about summer, a big snowfall that didn't happen, or the next timetable in March.
- Weekends aren't recorded.
- It replays what riders would have been told. Nobody was standing at the stop.

# What other apps leave out

Checked on 25 December 2026 by reading each app's own help pages, not by testing every screen. "We found nothing" means exactly that. If you know better, open an issue.

## What each one shows

| App | What its own pages say | A chance of being on time? |
|---|---|---|
| Google Maps | Departures are [coloured](https://support.google.com/maps/answer/6142130): on schedule, early, delayed, or not live. You can [set a reminder to leave](https://support.google.com/maps/answer/7565193?hl=en&co=GENIE.Platform%3DiOS) | We found nothing |
| Transit, the app [Calgary Transit points riders to](https://www.calgarytransit.com/rider-information/how-to-ride.html) | One countdown, [marked live or greyed out](https://help.transitapp.com/article/445-how-to-track-departures-on-your-transit-line). [GO](https://help.transitapp.com/article/93-how-to-use-transit) tells you when to leave, change and get off | We found nothing |
| Apple Maps | ["Leave at" or "Arrive by"](https://support.apple.com/en-ca/guide/iphone/ipha44f57caa/ios), with schedules and delays. We could read only part of this page | We found nothing |
| Citymapper, Moovit | We couldn't read their help pages, so we claim nothing about them | Not checked |

Better predictions don't close this gap. Transit [makes its own](https://blog.transitapp.com/better-predictions/) and says they are up to 80% more accurate than the agency's. The rider still sees one time, with no hint of how far off it might be.

## The gaps, and how this fills them

**1. One time, with no idea how sure it is.**
We replayed 112,980 rides on real, recorded Calgary buses. A rider who reached the stop exactly when the city's live time said would have made it 51.8% of the time.
*Here:* `model/learn.py` compares past predictions with when buses really came, by minutes ahead and by whether the bus is waiting, on time, late or ahead. The phone turns that into "19 in 20" and twenty dots, one for each likely arrival.

**2. "Leave at 9:44" doesn't say how much room it leaves you.**
A reminder built on a single time inherits that time's mistakes.
*Here:* you choose how sure you want to be. `shared/plan.ts` finds the latest time you can leave and still reach that chance, including your walk and the minutes you need to get ready.

**3. Nothing says "this one is a gamble".**
For 31.4% of the bus rides we replayed, no leaving time gave a 95% chance on that bus.
*Here:* the screen turns yellow, says "Not certain", gives the real odds, and names a later time you can keep.

**4. Changing buses hides the biggest risk.**
Two times that fit on paper don't tell you how often the first bus makes the second.
*Here:* for 40 likely arrivals of the first bus, it checks which second bus you'd still catch. The chance you see covers the whole trip. On 1,450 replayed trips with a change, the 95% promise held 96.1% of the time.

**5. No app we read shows how often its own advice was right.**
Transit does publish [rider-reported on-time figures](https://transitapp.com/en/region/calgary/calgary-transit/bus-3) for each line. That rates the bus, not the advice.
*Here:* `model/judge.ts` replays recorded days using only what was known at the time, and the "Are we right?" page shows the result.

## Popular open-source projects

Star counts and pages read on 25 December 2026. We read each project's main page, not all of its code or documentation, and found no chance of being on time on any of them.

| Project | Stars | What it's for |
|---|---|---|
| [OpenTripPlanner](https://github.com/opentripplanner/OpenTripPlanner) | 2,800 | Planning trips by transit, bike and foot across whole regions |
| [Transitous](https://github.com/public-transport/transitous) | 794 | A free routing service run by volunteers, built on MOTIS |
| [MOTIS](https://github.com/motis-project/motis) | 664 | The engine: fast routing, addresses and maps |
| [OneBusAway for Android](https://github.com/OneBusAway/onebusaway-android) | 587 | Live arrivals and reminders at your stop |
| [TheTransitClock](https://github.com/TheTransitClock/transitime) | 87 | Turns bus positions into arrival predictions |

This project doesn't replace any of them. Its error curves could sit on top of times from any of them.

## Where they are better

- They cover hundreds of cities. This covers Calgary.
- They plan trips with several changes. This allows one, and 31% of weekday trips between random corners need two.
- They have maps and years of testing by real riders. Transit also has live crowd data and tells you when to get off.
- Transit also [plans trips offline](https://help.transitapp.com/article/90-does-transit-work-offline), from the timetable.

Use them to find your way. Use this when being late matters.

## Who had the idea before

- Kay and others showed bus riders dots instead of one time in 2016: [When(ish) is My Bus?](https://doi.org/10.1145/2858036.2858558)
- Fernandes and others tested it in 2018. With 50 dots, people's choices earned [97% of the best possible result](https://mucollective.northwestern.edu/project/uncertainty-bus), about 5 points more than without. [Paper](https://doi.org/10.1145/3173574.3173718)
- Keyhani, Schnee, Weihe and Zorn worked out the [chance of making a train connection](https://drops.dagstuhl.de/entities/document/10.4230/OASIcs.ATMOS.2012.35) in 2012, on top of an earlier MOTIS, and checked it against real German delays.
- For German trains, [Bahnvorhersage](https://en.reset.org/missed-connection-bahnvohersage-uses-ai-open-data-to-predict-train-delays/) and [BayesianBahn](https://f-droid.org/en/packages/io.github.derweh.bayesianbahn/) show the chance of making a connection.
- In Calgary, [yyc-transit-reliability](https://github.com/RizamGoyal/yyc-transit-reliability) is collecting the same city data and plans leave-by advice.

So the idea isn't new. What this adds is a working version for city buses: live data, on a phone, with its promise checked against rides it never saw.

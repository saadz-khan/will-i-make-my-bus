# Design walkthrough

**The whole design in one line: work out every answer once, let a cache hand out copies, and do the personal part on the phone.** A ten-minute read. Every number was measured on simulated servers on one laptop, on 25 December 2026.

## 1. What it has to do

| Need | Target |
|---|---|
| Answer everyone at rush hour | More riders must not mean more work |
| Keep answering when something breaks | 99.5% of answers over 30 days |
| Never lose a warning someone asked for | None, once we've said "saved" |
| Never give false confidence | "95% sure" must be right at least 95% of the time |
| Know as little as possible about riders | No accounts. One bus and one stop, only for a warning |

## 2. Two problems that look like one

| | Bus times | Warnings |
|---|---|---|
| Who asks | Everyone, all the time | One rider, once |
| Can the answer be shared? | Yes, fully | No |
| So the tool is | A cache | A queue |
| If the database dies | Nobody notices | New warnings pause |

Keeping them apart is the most important choice here. Most requests never go near the part that is hard to scale.

## 3. How a bus time reaches a phone

```mermaid
sequenceDiagram
  participant C as City feed
  participant K as Collector
  participant A as API (2 copies)
  participant E as Cache
  participant P as Phone
  loop every 30 seconds
    K->>C: anything new?
    C-->>K: file (sometimes cut off)
    K->>K: refuse damage, fix wrong dates, add the timetable
    K->>A: one file, 512 groups, swapped in whole
  end
  P->>E: groups near my start and my stop
  alt under 10 seconds old
    E-->>P: a copy
  else older
    E->>A: one request, however many phones are waiting
    A-->>E: from memory
    E-->>P: a copy
  end
  P->>P: work out when to leave
```

**Why 512 groups and not one address per stop?** The first version had one address per stop. Made-up stop numbers skipped the cache: 105,964 of 200,000 junk requests reached the API. With fixed groups there is nothing useful to make up, and it became 1,000.

**The arithmetic.** 512 groups ÷ 10 seconds = 51 requests a second. Timetables add at most 7 days × 512 ÷ 600 seconds ≈ 6. So the servers see about 57 a second at most, for ten riders or a million. One API copy can answer about 20,000.

**How many people is 60,000 a second?** An open page reads 7.7 groups every 20 seconds, which is 0.385 requests a second. 60,000 ÷ 0.385 ≈ 156,000 people.

## 4. How a warning survives a crash

```mermaid
sequenceDiagram
  participant P as Phone
  participant A as API
  participant D as PostgreSQL (2 copies)
  participant L as Planner
  participant S as Sender (2 to 6)
  P->>A: warn me about this bus (with an id the phone made up)
  A->>D: save
  D-->>A: both copies have it
  A-->>P: saved
  L->>D: this bus is 90 s earlier: queue a warning, once
  S->>D: claim the most urgent, for 15 s
  S->>P: wake up (through Apple or Google)
  S->>D: sent
  Note over S,D: if the sender dies, the claim runs out and another takes it
```

- **Asking twice is safe.** The phone makes the id, so a repeat after a lost connection is the same warning.
- **Many senders, no clashes.** Each claims different rows with `for update skip locked`, most urgent first.
- **At least once, not exactly once.** A sender that dies after sending and before writing it down causes a repeat. I chose that over losing one. Repeats carry the same label, so the phone service can replace the first with the second.
- **Too late means dropped.** A warning after the bus has gone only annoys.
- **Nothing private is sent.** The message only wakes the phone, which then reads the public answers itself.

## 5. How the odds are worked out

The collector compares each prediction with when the bus really came. That gives a curve of errors for each case: how many minutes ahead the prediction was made, and whether the bus was waiting to start, on time, late or ahead. The phone then asks three questions:

> chance = (1 − chance you miss the bus − chance it gets you there late) × (1 − chance it never comes)

For example, 2% missed, 2% late and 1% never comes: (1 − 0.02 − 0.02) × 0.99 = **95%**. The phone searches for the latest leaving time that still reaches the chance you picked.

Adding the first two instead of multiplying is slightly pessimistic on purpose. If they are linked, it never flatters us. With a change of bus, it tries 40 likely arrivals of the first bus and checks which second bus you'd catch from each.

**How I know it works.** I froze the method, then judged it only on buses that ran afterwards. My first version failed: it kept a 95% promise 91.2% of the time. The frozen one kept it **97.5%** of the time over 112,980 rides.

## 6. When things break

| What I broke, at 5,000 requests a second | Failed answers |
|---|---|
| One of two API copies | 0 of 75,000 |
| **Both** API copies, for 15 seconds | 0 of 150,000 |
| Both copies replaced one at a time, a normal release | 0 of 125,000 |
| The collector | 0 of 50,000 |
| A half-written answer file | 0 of 40,000 |
| The database | 0 of 40,000. Saving a warning fails politely in 1 second |

**One rule does most of this:** old data never makes a server "unhealthy". If it did, one bad hour at the city would switch off every copy at once. Instead, every answer shows its age, and after 5 minutes without good data the page uses the printed timetable and says so.

**Two servers can't tell "the other one died" from "the cable is out".** A small third machine decides. The database that loses contact with everyone stops accepting warnings, so there are never two in charge.

## 7. What the server keeps

| Kept | For how long |
|---|---|
| Each warning: a random id, the bus, the stop, the push address | Until an hour after the bus |
| What happened to it | 7 days. The push address is erased at once |

There are no names, emails, home addresses or destinations. Riders hand us an address to call, so only the real push services are accepted. Otherwise strangers could aim our servers at anyone.

| Request | Cached for |
|---|---|
| `GET /v1/calgary/groups/0..511` | 10 seconds |
| `GET /v1/calgary/days/0..6/groups/0..511` | 10 minutes |
| `GET /v1/calgary/network`, `/model`, `/score` | 10 minutes |
| `PUT` or `DELETE /v1/calgary/watches/{id}` | Never. 20 warnings a phone, 4 KB each |

## 8. What I got wrong

The [incident notes](incidents/README.md) have all 14. These changed the design:

1. **Healthy and wrong.** At 6 pm the city stamped evening buses with tomorrow's date. Every check was green while the page said "no bus". Now the timetable is used as a second opinion: if riders see under 70% of the buses it expects, someone is woken.
2. **A new API copy poisoned the cache.** Before loading any data it said "no such stop", and the cache told everyone. Now it says "not ready", which isn't cached.
3. **A slow phone service caused repeats.** Claims ran out while a send was still going. Now a send must finish inside its claim.
4. **My load tester was wrong.** It showed 50 ms where the truth was under 1 ms. Test the tester.

## 9. What I'd change at ten times the size

- **Ten cities:** one collector and one set of 512 groups each. Nothing is shared, so it's ten small copies of the same thing.
- **Over 5,000 warnings a second for long:** a dedicated queue instead of PostgreSQL. Google's own limit of 600,000 a minute per project is close behind.
- **Real riders:** a managed database instead of my own switch-over. Mine is tested, but for one day by one person. [Costs](deploy.md).

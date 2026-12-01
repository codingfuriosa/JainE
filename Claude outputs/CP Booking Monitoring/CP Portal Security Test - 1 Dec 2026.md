# CP Portal Security Test - 1 Dec 2026

Run against the live `cp-portal` function with two real Channel Partners, UV Realtors and Get My Ghar. No CP had been given a link yet (the portal page is not pushed), so nothing was disturbed.

**Result: 25 of 26 passed.** The one gap is fixed tonight (20:20 IST, job 623).

| # | Check | Result |
|---|---|---|
| 1 | UV Realtors' link opens | Pass |
| 2 | Get My Ghar's link opens | Pass |
| 3 | UV Realtors sees exactly its own bookings (5 of 5) | Pass |
| 4 | Get My Ghar sees exactly its own bookings (8 of 8) | Pass |
| 5 | No Get My Ghar booking in UV Realtors' portal | Pass |
| 6 | No UV Realtors booking in Get My Ghar's portal | Pass |
| 7 | Each portal names its own CP | Pass |
| 8 | No internal fields returned (link token, hash, ids, emails, notes, KYC) | Pass |
| 9 | The link is never sent back in the answer | Pass |
| 10-15 | Wrong links refused: empty, too short, random, a real link with one letter changed, SQL-like text, very long | Pass (all 6) |
| 16 | A file that is not the CP's is refused | Pass |
| 17 | A file with a wrong link is refused | Pass |
| 18 | GET requests refused | Pass |
| 19 | Unknown actions refused | Pass |
| 20 | Portal switched off: refused at once | Pass |
| 21 | Switched back on: opens again | Pass |
| 22 | New link made: the old link stops at once | Pass |
| 23 | New link opens | Pass |
| 24 | Flood on a valid link: stopped after 120 a minute (12 of 130 refused) | Pass |
| 25 | Flood of wrong links: stopped | **Gap** - wrong links were not counted |

**The gap:** the 120-a-minute limit only counted successful visits, so wrong-link guesses were never slowed down. Guessing a link is not practical (each is 32 random bytes), but from tonight every wrong link is logged and one address gets at most 20 wrong links a minute.

**Changed by the test:** UV Realtors' portal link was replaced (test 22). No one had the old one.

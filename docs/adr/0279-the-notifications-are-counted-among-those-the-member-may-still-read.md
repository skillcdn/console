# ADR-0279: The notifications are counted among those the member may still read

- Status: Accepted
- Date: 2026-12-14
- Amends [ADR-0275](0275-a-list-a-press-grows-says-how-many-a-press-shows-of-how-many-are-left-and-the-listing-counts-them.md), point 3.

## Context

[ADR-0275](0275-a-list-a-press-grows-says-how-many-a-press-shows-of-how-many-are-left-and-the-listing-counts-them.md), point 3, counted the notifications among the member's newest five hundred and one, each held to what the member may still read, and said five hundred where there were more than that, whatever the member may read of them. A notification the member may no longer read (of a project made private to them or archived, of a decision out of their reach) is not listed, so the count and the listing disagreed: a member sent six hundred notifications who may read thirty of them was offered "Show 20 more of 480+" over ten.

Counting among those the member may read asks of every notification of theirs whether they may, until five hundred and one are found. The most it costs is where they may read fewer than that: every notification of theirs is asked. Measured on an invented workspace of 260,000 notifications, one member holding 50,000 of them and allowed to read none, with the sessions as the console runs them ([ADR-0277](0277-the-consoles-sessions-run-without-jit-compilation.md)): 17 to 21 ms. How many they have not read, which every answer of who is signed in counts over the same rows, took 11 to 17 ms.

## Decision

1. **The notifications are counted among those the member may still read**, held as the listing holds them: the newest five hundred and one of those, and `total` says how many, five hundred where there were more. A member who may read twelve is told twelve, however many they were sent; "Show 20 more of 480+" is said only where at least five hundred can be read.
2. **The rest of ADR-0275, point 3, stands**: `COUNT_LIMIT`, five hundred, and a `total` of that many reads as that many or more.

## Consequences

- A notifications page's press and its list agree: what the press says is left is what a press reads.
- The count reads every notification of a member who may read fewer than five hundred and one of them, as the count of the unread does already; a member who may read more stops at the five hundred and first.
- **Rejected:**
  - counting the newest five hundred and one and holding them to what the member may read afterwards, as ADR-0275 did: where the member was sent more than five hundred, it says more than they may read;
  - counting every notification the member may read: past five hundred the count grows with the rows and nobody reads it more closely than "500+";
  - keeping whether a member may read a notification in its row: it is a question of the project, the decision and the reporting line as they are when it is asked, never of the moment the notification was written.

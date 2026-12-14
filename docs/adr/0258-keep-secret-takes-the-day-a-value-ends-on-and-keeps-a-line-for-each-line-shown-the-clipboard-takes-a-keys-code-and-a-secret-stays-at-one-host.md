# ADR-0258: `keep_secret` takes the day a value ends on and keeps a line for each line shown, the clipboard takes a key's code, and a secret stays at one host

- Status: Accepted
- Date: 2026-12-14
- Amends [ADR-0207](0207-a-secret-goes-between-an-agent-accounts-store-and-a-page-through-a-relay-before-its-browser-and-is-in-nothing-the-agent-reads.md), points 2, 3 and 6: what `keep_secret` takes and keeps, what is taken out of an answer of a value of several lines, and what the clipboard copies. Adds to [ADR-0208](0208-a-secret-belongs-to-the-host-it-was-first-used-at-kept-with-it-at-the-console-and-is-typed-at-no-other.md), what an account does where a service uses two hosts, and to [ADR-0235](0235-the-relay-takes-no-picture-of-a-page-that-shows-a-secret-that-went-through-it.md), what is looked for before a picture. It takes back nothing those decisions guard. The contract is in [specs/runner.md](../specs/runner.md#the-relay-before-the-browser) and [specs/cli.md](../specs/cli.md#commands-for-agent-accounts).

## Context

A pack's page on an agent account's own sign-in was fitted to the relay, and it had to fill nine places in where the console gave no way:

1. A one-time code in the `chrome` browser. The clipboard's form copies a value, and a key is no value for a field: the page had the agent write a command that reads the key and works its code out.
2. A code a page takes in boxes of a digit each.
3. Recovery codes, which a service shows once.
4. The day a kept value ends on. `keep_secret` took none, so the day was said by reading the value out of the store and setting it again.
5. A key kept from a settings page, whose code the sign-in asks for at another host of the service.
6. One secret asked for at two hosts of one service, a password at the sign-in and before a change of it.
7. A session whose browser has no relay.
8. The first password of an account's identity, typed by the session that sets the account up.
9. A code a service mails to a mailbox the account holds.

Read against the code, the third hid a fault. `keep_secret` kept an element's text as its source holds it, and a list's items stand there with nothing between them: ten codes were kept as one word nobody can take apart, and since a page shows them an element each, none of them was taken out of the next snapshot, nor found before a picture.

## Decision

Few ways, each general, and a sentence where a way would be a special case.

1. **`console secret <name> --copy --code` puts an authenticator key's one-time code on the clipboard, never the key.** It reads the key as `fill_secret` does with `code`, in base32 or as an `otpauth://totp/` address, and copies the code of the moment, the next one where under fifteen seconds of this one are left, or under half the time a code of that key is good for where that is less: more than the eight seconds the relay leaves a code it types at once, since a turn of the agent's passes between the copy and the paste. The code is marked, taken off and answered for as any copied value. **`--copy` without `--code` copies no key kept as an `otpauth://` address,** as `fill_secret` types none without `code`: a key goes into no page. One kept bare cannot be told from a password, and is copied as it is.
2. **`keep_secret` takes `expires`, the day the value ends on,** as `2027-03-01`, and sends it to the console with the value, in the one request. What is no day of the calendar is refused before the page is read. A value kept anew without it has no day, as one set anew by the command has none.
3. **`keep_secret` keeps a line for each line an element shows.** The script that reads the element takes its text as the page lays it out where that is the same characters as its source holds, the space between them aside, and the source's otherwise, as before: a style that writes the words in capitals, or a part that does not show, changes nothing of what is kept. The answer says how many lines a value of several has, which is how many codes were kept.
4. **What a page shows apart of a value of several lines is a value too.** Each line of it, and each cell of a row, is taken out of what the program answers afterwards and looked for before a picture as the whole is, where it is six characters or more ([ADR-0229](0229-a-value-too-short-to-be-taken-out-of-an-answer-is-typed-and-kept-by-the-relay-held-to-its-host-and-said-to-be-shown.md)); where one is shorter, the tool's answer says so.
5. **The answer to a kept key says where its code is asked for.** A value of one line that is shown as a service shows an authenticator key, an `otpauth://totp/` address or sixteen base32 letters or more in one case, is answered with one sentence more: where the sign-in asks for its code at another host than the page's, the host `console secrets` shows for the password, the account says that host once the page took the code it asks for. The account reads the host off its own store, and off no page.
6. **A secret stays at one host.** Where a second host of its service asks for it, the host it belongs to confirms the second as it confirms a moved sign-in (ADR-0208): opened by its address, it sends the account on to that host or names it on its own pages. Then the account says the second host for the step and the first again after it, or keeps the value under a second name for the second host, by a pipe of two forms of the command that prints nothing. `console help secret host` says both.
7. **A sentence each, and no way, for the rest:**
   - **A code in boxes of a digit each** is filled into the first box: the program types by keys, which go where the page moves the focus. Such a code is not found in what the program answers (ADR-0235), and is spent once the form is sent.
   - **A browser with no relay takes no secret.** Where `headless` or `window` lists no `fill_secret`, the agent puts no secret into its pages by any other tool, tells its manager and waits with that sign-in. A runner built from the package names the relay by handing its driver the command to start.
   - **A passing value is typed as any text** ([ADR-0198](0198-the-desk-names-the-way-a-secret-changes-hands-a-passing-value-goes-the-way-its-person-chose-and-a-token-is-one-for-a-service.md)): a code a service mails to a mailbox the account holds, a code or a first password a person hands over. It is in no store and goes through no relay. The sign-in a machine's setup asks for is made by whoever holds the identity's first password, a person or the session that made the identity; a password that lasts is typed by a person alone, or by the account from its store.

## Consequences

- A second step is answered in `chrome` without a command of the agent's own that reads a key. A code stands on the clipboard for thirty seconds at most, as a password does, and is good for about as long.
- An account that copied a key kept as an address into a field, which no sign-in asks for, is refused and told the form that copies its code. This changes what existed, and the changeset says so first.
- Recovery codes are kept so that one of them can be used: a line each. One is typed by keeping that line under a name of its own, by a pipe that prints nothing; the tool types no single line of a value.
- A value of several lines kept from an element that holds other words too, a heading above the codes, has those words taken out of later answers as well, and a page that shows them is not pictured: the agent names the element that holds the value alone, as before, and the count of lines says when it did not.
- A table's cells and a list's items are found. A value a page shows apart in another way, in pieces of one line, is still not found (ADR-0235).
- The sentence on a key adds some forty words to an answer that is read once an account. A token of base32 letters alone, in one case and that long, gets it too: it says "reads as", and asks nothing where the sign-in is at the page's host. A word, and a token in both cases, do not.
- Seen run against a program and a clipboard that are played. Not seen run: a code pasted at a service from the clipboard, recovery codes kept from a service's own page, a code filled into boxes of a digit each.
- **Rejected:**
  - several hosts a secret, or a secret for a domain and every host under it: one page of any host on the list, or under the domain, would be typed into, and which hosts are one service's is no rule a console knows. One host a secret stands, and the second host costs two lines once in a while;
  - a route that sets a secret's day alone: the day is known when the value is kept, and one request carries both;
  - words for a day, `tomorrow` or `+90`, in the tool's argument: the day is the service's own, read off its page as a date;
  - an argument of `fill_secret` that names the boxes, or types a digit a box: which box takes which key is the page's to say, and it says it by moving the focus;
  - an argument of `fill_secret` that types one line of a value: a second way to say a secret's name, for a case a pipe covers;
  - a form of `secret --set` that copies from another name: the pipe of two forms that are there does it, and prints nothing;
  - the clipboard for a browser of `headless` or `window` that has no relay: whether it pastes from the system's clipboard was not seen, and a value that does not arrive stays on a clipboard for nothing;
  - keeping an element's text as the page lays it out wherever the two differ: a style is the page's to change, and the characters of a secret are not.

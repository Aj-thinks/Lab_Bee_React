# Dashboards, Enquiries menu and Ask Lab Bee: plan for review

**Status, 2026-12-29:** suggestions 1 to 5 agreed; 6 (a "late" limit) left out for now. Menu, notification and login fixes and Ask Lab Bee are built and tested on dev, not committed. The dashboards are not started.
**Your part:** look at `DASHBOARD_DESIGN_PREVIEW.png` (made-up figures) and say whether the design is right.

## 1. What I found

Checked in the code and, read-only, in the dev database.

| Finding | What it means |
|---|---|
| TS1 Job Cards and TS1 Reports each have a dashboard. TS2 has none, only its job card list. | The TS2 dashboard is new work. |
| The TS1 Reports dashboard was redesigned and you tested it. The TS1 Job Cards one still has the old layout, with 23 number boxes. | The Reports layout becomes the pattern for all three. |
| **TS1 hours differ between two pages.** For the same 44 dev tests, the job card dashboard's rule gives 160 hours and the Chamber Run Hours rule gives 206. One uses start to end, the other the actual duration typed in. | Both must use one rule (section 2.4). |
| **Status and dates disagree.** In dev, 4 of the 8 TS2 job cards that are not closed have a closed date. So do 2 TS1 cards marked Test Completed. | The dashboard works out progress from the tests and lists these cards for correction. |
| TS2 "actual duration" is typed in hours on some tests and minutes on others. | Use the rule TS2 Machine Utilization already has for this. |
| The TS2 chamber is filled in on 1 of 32 dev tests (the column is new). | TS2 chamber hours stay incomplete until staff fill it. The page will say how many tests are missing. |
| TS2 has no dates for "draft sent" and "final sent", only a status. | Report turnaround can't be shown for TS2 yet (section 2.3). |
| The TS1 Excel export leaves out open job cards that were opened earlier and had no test in the period. | The file doesn't match the page. To be fixed. |
| Ask Lab Bee saves nothing, and tells users so. | Admin can only see chats made **after** this change, and that text must change. |

Dev holds only 15 TS2 job cards, many with typed test data such as "sdf". The layout can be tested there, but the figures need a check on live.

## 2. Dashboards

### 2.1 One page, three tabs

One new menu item, **Lab Dashboards**, with the tabs **TS1 Job Cards**, **TS1 Reports** and **TS2 Job Cards**. The chosen period stays when you change tab. The Dashboard buttons on the list pages stay, and TS2 gets one too.

Every tab has the same five parts in the same order:

```
 Lab Dashboards                                       [Search]  [Export]  [Reload]
 [ TS1 Job Cards ]  [ TS1 Reports ]  [ TS2 Job Cards ]
 ---------------------------------------------------------------------------------
 1  WHERE THE WORK IS NOW        (one sentence: open, late, no owner)
    [Not started] -> [Testing now] -> [More tests to do] -> [Tests done, close it]
      count           count              count                 count
      oldest          ending today       oldest                oldest
 2  NEEDS ATTENTION              oldest first, click a row to open the job card
 3  LAST 24 HOURS                a few numbers
 4  HOW A PERIOD WENT            [month / year / date range]
    numbers compared with the period before, and one opened / closed chart
 5  DETAILS                      owners, chambers, customers, tests
```

Clicking a box shows the job cards behind its number.

### 2.2 What the job card tabs show (TS1 and TS2 alike)

| Part | Items | Decision it helps |
|---|---|---|
| Now | Not started, Testing now, More tests to do, Tests done but not closed | Where work is stuck |
| Now | No owner, open over 30 days | Who to assign, what to chase |
| Needs attention | Job card, customer, owner, step, days open, reason | What to act on today |
| Last 24 hours | Job cards opened and closed today, tests started, ended, ending in the next 24 hours | Daily check |
| Period | Job cards opened and closed, tests, test hours, customers, each against the period before | Is the workload growing |
| Period | Usual days: received to first test, last test to closed, opened to closed | Where time is lost |
| Details | Owners (open, late, closed), chamber hours, top customers, top tests | Load and capacity |

Every open job card is in exactly one of the four boxes, so the boxes always add up to the open total.

**Taken off the TS1 page:** the status boxes (Open, Running, Test Completed), "owners with open job cards", request type, report type and test category. They repeat other figures or don't lead to an action. Request type, report type and test category stay in the Excel file.

**TS1 Reports** keeps its content. It only gets the tabs, the comparison with the period before and the new export.

### 2.3 Extra on the TS2 tab

- **Slots:** booked in the next 7 days, and past bookings with no job card.
- **Chambers:** run hours beside booked hours for Main Chamber, CS Lab 1 and CS Lab 2.
- **Observation forms:** tests that ended with the form not added.
- **Reports:** no status yet, on hold, draft sent, final sent.

I also suggest that Lab Bee saves the date by itself when a TS2 report is marked "Draft Report Sent" or "Final Report Sent". Turnaround can then be shown from that day on, with no extra typing.

### 2.4 Making the figures correct

1. **One rule for each figure.** Chamber hours come from the same code as Chamber Run Hours and TS2 Machine Utilization, so the pages agree.
2. **Progress comes from the tests**, not from the typed status.
3. **"Check these" list:** closed date but not closed, closed without a date, end before start, test without a chamber. Each opens its job card. Records left out of a figure are counted there, never dropped silently.
4. **Each figure explains itself:** hover to see what it counts.
5. **Tested against the database:** every number is compared with a separate query, for a month, a year and a date range.

### 2.5 Export

One **Export** button, the same on every tab, for the period and search on the page:

| Sheet | Content |
|---|---|
| Summary | Every figure on the page, with the period, search, who exported and when |
| Open now | All open job cards with step, owner and days open |
| Job cards | Those opened, closed or tested in the period |
| Tests | Tests in the period with chamber and hours |
| Check these | Records to correct |

Columns get readable names. Customer email and phone are left out here; the job card list's own Export still has them. The Reports tab gets the same Summary sheet, with its reports and events.

### 2.6 The two job card list pages

- **TS2 list:** same header and buttons as TS1. The test name and standard tables below it move to their own tab.
- **TS1 list:** the pie chart goes, as the status chips above the table show the same counts.

## 3. Menu changes

**Claude vs Local AI:** remove the menu item, the page and its server routes. Old comparison results stay in the database. The "Claude AI usage" card also links to that page. As Claude is no longer used, I suggest taking the card off the Enquiry Dashboard and keeping it only in Quotation Settings as cost history.

**Enquiries (`rfq_inbox`):** show it in the menu again. In dev, Accounts, Marketing, TS1 Testing, TS2 Testing and Administration will see it. Live may differ, so check Users & Access there. Its Dashboard button will show only to people who may open that page; in dev, TS1 Testing may not.

**Before Enquiries is used on live:**

| Item | State today | Suggestion |
|---|---|---|
| Live notifications | The server trusts the name the browser sends, so someone could receive another person's enquiry alerts | Fix with this work |
| Login guesses | No limit on wrong passwords | Fix with this work |
| `.env` files with passwords are in git | Still open | Separate job, as passwords must be changed |
| AI PC | Not connected to live | New emails wait unread by the AI until it is. It also needs its **fixed address** from whoever manages the router |

## 4. Ask Lab Bee

### 4.1 Admin sees the chats

- Chats are saved in the database: person, time, question, answer, seconds taken, and whether it failed or was stopped.
- New **Chat history** tab on the Ask Lab Bee page, for Administration only and checked on the server. It has a list of chats, filters for person, date, text and "not helpful", the full conversation (read only), and an Excel export.
- A few numbers on top: chats, people, failed answers, not helpful.
- **Users are told.** "Nothing is saved" becomes "Chats are saved and Administration can read them", always visible on the page.
- Chats are deleted after 12 months. If a user deletes a chat, it leaves their list, but Administration still sees it until then. The page says this too.
- Pasted customer text will now be in the database and its backups. It still never leaves the lab.

### 4.2 New look and use

```
 +----------------+----------------------------------------------+
 | + New chat     |  Ask Lab Bee                      * Online   |
 | Search chats   |                                              |
 | Today          |              How can I help?                 |
 |  IP65 meaning  |   [Write an email]     [Explain a test]      |
 |  Reply to...   |   [Improve my text]    [Summarise text]      |
 | Yesterday      |                                              |
 |  ...           |  +----------------------------------------+  |
 |                |  | Type your question...           [Send]  |  |
 +----------------+----------------------------------------------+
```

- **Own chat history:** open an earlier chat and continue it, rename it or delete it. On a phone the list is a slide-in panel.
- **Better answers on screen:** tables are shown properly, wider reading area, copy button.
- **On each answer:** Try again, Helpful, Not helpful. On your last question: Edit.
- **While waiting:** it says whether it is starting the model, waiting for others or writing.
- **Longer chats:** today's limits were set for the old small model. They will follow what the present model can take.
- **Offline message:** it still names a service that was removed. It will say in plain words that the AI PC is not reachable.

It still **can't see Lab Bee records**, such as "which job cards are open for customer X". That needs access rules for each kind of record, so it should be a separate step after this.

In dev, only Administration has the Ask Lab Bee menu. Others need it ticked in Users & Access. On live it stays offline until the AI PC is connected.

## 5. Order of work

You test each step on dev before the next one starts.

1. **First, merge and deploy the tested work** (`5a97853`), so it doesn't wait for this.
2. **Menu:** remove Claude vs Local AI, show Enquiries, fix the notification and login items.
3. **Dashboards:** shared rules and layout, then TS2, then TS1 Job Cards, then the changes to TS1 Reports.
4. **Export**, the two list pages and the check against the database.
5. **Ask Lab Bee:** saving and Chat history first, then the new look.
6. **Live:** a read-only check of the live figures with you before others use the dashboards.

Database changes only add: two chat tables and two TS2 report date columns. No existing data is changed.

## 6. Your decisions

Answered 2026-12-29: 1 to 5 as suggested, 6 not now.

| # | Question | My suggestion |
|---|---|---|
| 1 | Who sees Lab Dashboards? | Administration only, with one tick in Users & Access to give all three tabs to someone else |
| 2 | Show the **Enquiry Dashboard** menu item too? You named only Enquiries. | Not yet. Start with Enquiries |
| 3 | Save the TS2 draft and final sent dates automatically? | Yes |
| 4 | How long to keep chats, and does Administration still see chats a user deleted? | 12 months, and yes |
| 5 | Fix the notification and login items in this work? | Yes, before Enquiries is on live |
| 6 | Is 30 days the right limit for a "late" job card in both labs? | 30 for TS1. TS2 tests take hours, so perhaps 15 there |

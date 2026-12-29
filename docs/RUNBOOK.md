# Running a semester

For Ian, on a bad evening. Find what is going on, do the steps, and compare with what you should see.

| What is going on | |
|---|---|
| A new semester is coming | [Before the semester](#before-the-semester) |
| This week's questions have to go out | [Every week](#every-week) |
| Class is tomorrow | [The evening before class](#the-evening-before-class) |
| A test is coming, or was yesterday | [Each test](#each-test) |
| "My progress is gone" | [When a student's work is gone](#when-a-students-work-is-gone) |
| The site doesn't open, or looks wrong | [When the site is down](#when-the-site-is-down) |
| A question is wrong | [When a question is wrong](#when-a-question-is-wrong) |
| You want a copy of what the site stores, or have to put one back | [Backups](#backups) |
| The site gets another address | [Changing the address](#changing-the-address) |
| The final is over | [After the semester](#after-the-semester) |

**(untried)** marks what needs the host, Brightspace, a phone or the admin token. Nobody could try that while this was
written, in December 2026. Correct it here after the first time.

## First, every time

```sh
cd ~/Projects/pal9000
git switch main && git pull
```

- **Nothing reaches the students until you say so.** The site is built again only when the last commit on `main` has
  `[deploy]` in its first line. Any other push just saves your work.
- **This repository is public.** Nothing with a student's name or id goes into it: no zip, no report, no gradebook.
- A path in `<…>` is yours to fill in: drag the file from the Finder into the terminal window.
- If a command can't find a package: `npm ci --ignore-scripts`.
- `digest` and `pal` need the site's admin token, once in each terminal window **(untried)**. This prints nothing:

  ```sh
  export PAL_ADMIN_TOKEN="$(security find-generic-password -s pal9000-admin-token -w)"
  ```

  If a command then says "The site did not accept the token", the Keychain and the host have different ones. Make a new
  one, as in step 4 below.

The texts for Brightspace, called "the announcements" here, are in the planning folder:
`pal9000/announcements-spring-2027.md`. They say what the practice is worth, and that must not be in this repository or
on the site. For another semester, fill in a new copy.

## Before the semester

**1. Set up the files.** (Spring 2027 is set up already: start with step 2.) Finish the old semester first, as in
[After the semester](#after-the-semester).

```sh
npm run new-term -- FA2027 --forget-after 2028-02-03 --dry-run
```

This only shows what would change. The same without `--dry-run` does it. The date is the last day that students'
progress is kept online, and the privacy page promises it to them. A good one is about a month after grades are due, and
before the next semester goes online.

You should see "The files are set up for Fall 2027: no test dates, no week published. Nothing is committed." and a list
of what to do next. If it stops instead, it says what has to be done first. `git restore .` takes everything back.

**2. Fill in the dates** in `src/assets/js/term.js`, from the syllabus and the registrar's calendar.

| | |
|---|---|
| `weeks`, `test` | The weeks that a test covers, and its name as it reads in the middle of a sentence. Count the weeks on the syllabus: in Fall 2026 the site had a week 12 that was never taught |
| `testDate`, `testTime` | `'2027-03-09'`, `'18:00'`. As long as it is `null`, the site says "Date to be announced" |
| `due` | Only if the last day to submit is another day than the test |
| `forgetAfter` | The last day that students' progress is kept online, as in step 1. No week can be published without it |
| `OPENS` | Only for weeks that should open by themselves ([Every week](#every-week)) |
| `handInUrl` | Comes in step 8 |

```sh
npm test
npm run dev -- --drafts
```

The first has to end without "failed". A date that can't be right, such as one in another year, is named there, and the
site isn't built with it: `forgetAfter` too early would delete everybody's work. The second shows the site on
http://localhost:8080 until you press Ctrl+C. You should see "Submit by Tuesday, March 9" (your date) for each test on
Progress, and your last day under "How long is it kept?" on Privacy.

Then let your phone remind you. Put a line with a 📅 into `pal9000/TODO.md` in the planning folder for each of these: 14,
7 and 1 day before each test, the day after it, and the day after `forgetAfter`, when you have to delete your copies.

**3. Leave the marked questions for their week.** Some wait for a fact that somebody has to look up, and stay off the site
until then. Some are tied to the time they were written. You settle them when you review their week: [Every
week](#every-week), step 1. To see them all:

```sh
grep -h -B4 -A4 -E "^ +(check|dated):" content/questions/week-*.yaml
```

**4. Set up the host** (Netlify) **(untried)**, at the latest before the `[deploy]` that opens week 1. The site can be
online without it, as it was from December 29, 2026 on, and saves students' work. But their messages wait unread, and
`digest` and all of `pal` except `health` stay locked out.

- *The plan.* When its credits are used up, every site of the account stops until the next month. In December 2026 each
  `[deploy]` cost 15 of them, and the free plan had 300 a month. Look under the team's billing page, and keep enough for
  the week of a test.
- *The admin token*, the first time, or when somebody else may have seen it. This makes one in the clipboard and puts it
  into the Keychain, which asks for it twice (paste):

  ```sh
  openssl rand -hex 32 | tr -d '\n' | pbcopy
  security add-generic-password -U -a pal9000 -s pal9000-admin-token -w
  ```

  Then, in Netlify: Project configuration → Environment variables → Add a variable, `PAL_ADMIN_TOKEN`, "Contains secret
  values", only for functions, with a different value for each deploy context. Paste it for production. It works from the
  next deploy on. Previews get a token of their own, so that the real one is never there: make a second one in the same
  way, with `pal9000-preview-token` for its name in the Keychain, and paste that for deploy previews. Then empty the
  clipboard: `pbcopy < /dev/null`.
- *Pull requests from strangers.* This repository is public, so anybody can open one. Under Build & deploy → Deploy
  previews, let those from forks wait for your approval.
- *A folder for your copies* that Time Machine leaves out, because students are promised that the copies get deleted:

  ```sh
  mkdir -p ~/Backups/pal9000 && tmutil addexclusion ~/Backups/pal9000 && tmutil isexcluded ~/Backups/pal9000
  ```

  You should see `[Excluded]`. If this Mac gets another backup too, leave the folder out of that as well.

**5. If the address is going to change**, change it now: [Changing the address](#changing-the-address).

**6. Try it on a preview.** A pull request gets a site of its own. It shows every week, and what is done there never
mixes with what students do.

```sh
git switch -c start-fall-2027
git commit -am "Fall 2027: the dates, and no week open yet"
git push -u origin start-fall-2027
gh pr create --fill
```

The last line of the answer ends with the number of the pull request. A minute later, with 12 for that number, in a
terminal window of its own, because it gets the token of the previews **(untried)**:

```sh
export PAL_ADMIN_TOKEN="$(security find-generic-password -s pal9000-preview-token -w)"
npm run pal -- health --url https://deploy-preview-12--pal9000.netlify.app
npm run pal -- check --url https://deploy-preview-12--pal9000.netlify.app
```

You should see `… is fine: FA2027, and its storage answers.` and
`… kept all of 50 changes that were made five at a time to the same row.` If `check` says that changes are gone, don't
rely on the copy online: set `SERVER_COPY` to `false` in `term.js`. The site then keeps everything on the students'
devices, and its pages say so.

Now be a student **(untried on a real phone)**:

1. On your phone, finish week 1. At the end it says "Saved online".
2. On the phone, Settings → "Show code". On the laptop, open `/connect/` and enter it. Both show week 1 as done.
3. On the phone, Settings → "Show my recovery key", and send it to yourself. Clear the browser, open the preview again,
   and connect with the key. Week 1 is back.
4. On the laptop, Progress → "Submit what I have now". It asks for a name, because a name never leaves its device.
   Invent one, and "Copy completion record". Paste it into a text file, and check that:
   `npm run -s verify -- <the file>`. You should see the name with 1 point, for week 1.
5. On the phone, Progress → "Add the dates to your calendar". The phone should offer to add the tests.

This does much more by itself (the browsers come with `npx playwright install`):

```sh
npm run e2e -- connect --browser webkit --url https://deploy-preview-12--pal9000.netlify.app
```

`week`, `review`, `settings` and the other files in `tests/e2e/` work in the same way, and so do `chromium` and
`firefox`. Take them one after the other: everything at once can look like an attack to the host, and then it shuts this
network out of all its sites for some minutes.

Something to correct? Commit and push it, and the preview follows.

**7. Put it online**, with no week open. Not before the `forgetAfter` of the old semester is over: in the night after
this, what students saved in the old semester is deleted from the server.

```sh
gh pr merge --squash --delete-branch --subject "Fall 2027 is online, with no week open yet [deploy]"
```

Everything is on `main` already? `git commit --allow-empty -m "Fall 2027 is online, with no week open yet [deploy]" && git push`

It can stay like that for weeks: it says "No week is open yet" and "Date to be announced", and has no question in it.

A minute later, `npm run pal -- health` says FA2027, and `npm run pal -- check` that all changes were kept. (In December
2026 it was online 21 seconds after the push.) If it still has the old semester after five minutes, go on as in
[Every week](#every-week), step 3.

**The next day**, `npm run pal -- summary` has to show last night at "Last nightly clean-up". If it says "none yet",
nothing will be deleted on the day that you promised. In Netlify, Functions → `tidy` has its log, and "Run now" starts
it.

**8. Make the two assignments in Brightspace** **(untried in spring)**. Their text is with the announcements.

| Setting | |
|---|---|
| Submission type | Text submission. All submissions are kept |
| Due date | The last day to submit, at **11:59 PM**. The site shows only the day |
| End date | None, or the last day on which you still take one |
| Visible to students | **Yes.** In the fall both were hidden for three weeks |
| Anonymous marking, Turnitin | Off. The checker needs the names, and all records look alike |
| Grade item | One for each test, numeric, out of 5 (`max` in `scripts/grading.config.js`), with "PAL 9000" in its name |

Copy the address of each assignment into `handInUrl` and into the announcements. After the next deploy, Progress has a
button "Open the assignment".

**9. Rehearse the checker** with an invented class. This writes what Brightspace would give you to your desktop:

```sh
mkdir -p ~/Desktop/rehearsal && node --input-type=module -e "
import { writeFileSync } from 'node:fs';
import { classZip, gradebook, typedRecords } from './tests/unit/class-kit.js';
const to = process.argv[1];
writeFileSync(to + '/submissions.zip', classZip());
writeFileSync(to + '/typed.txt', typedRecords);
writeFileSync(to + '/export.csv', gradebook());
" ~/Desktop/rehearsal
npm run -s verify -- ~/Desktop/rehearsal/submissions.zip
```

You should see "23 students, 24 submissions." and "10 NEED YOUR DECISION". Then go through
[Checking the records](#checking-the-records) with `submissions.zip`, `typed.txt` and `export.csv`. The column is
`PAL 9000 Test 1`.

When the real grade items exist, give the command a real, empty gradebook export too **(untried)**. It has to find the
column, and none of the invented students. Don't import that file.

At the end, delete the folder and `scripts/grading.local.json`.

**10. Open week 1**, as in [Every week](#every-week), and tell the class: the announcement for the first week.

## Every week

After class.

**1. Review its questions**, before the week is open. Read them as a student does: `npm run dev -- --drafts`, then
http://localhost:8080/week-4/. Then settle the marked ones. Those with a `check` aren't on that page:

```sh
grep -h -B4 -A4 -E "^ +(check|dated):" content/questions/week-04.yaml
```

- `check` says which fact somebody has to look up. The question stays off the site until you delete that line.
- `dated` says what ties the question to its time. Does it still make sense? The line stays.
- To retire a question, write `status: rejected` and a `note:` that says why. Don't delete it: its id would be used
  again.

Claude can look things up for you: "Let's review week 4." What depends on your class is still yours to decide.

New questions from this class? Put the readings or the transcript into `content/sources/week-04/`, and ask Claude for
them (the `question-pipeline` skill). You decide about each one on the review page.

**2. Open it.**

```sh
sed -i '' 's/^published: false/published: true/' content/questions/week-04.yaml
npm test
```

If that ends with "failed", don't go on: the lines above say what is wrong. If that has nothing to do with the week, run
it once more. Otherwise:

```sh
git commit -m "Week 4 is open [deploy]" content/questions/week-04.yaml && git push
```

**3. See that it is there**, a minute later:

```sh
curl -s -o /dev/null -w '%{http_code}\n' https://pal9000.app/week-4/
```

`200` is yes, `404` is not yet. If it is still `404` after five minutes:

- `git log -1 --format=%s origin/main` has to show `[deploy]`. If something else was pushed after it:
  `git commit --allow-empty -m "Week 4 is open [deploy]" && git push`
- In Netlify, look under Deploys. Failed **(untried)**: the end of its log says why, and the version before stays
  online. Nothing new at all: look for a notice that the account is paused. Each push without `[deploy]` is in that list
  too, as "Canceled build due to no content change". That is how it should be.

**4. Tell the class**: the weekly announcement. Whoever has the site on the home screen gets the new week the next time
they open it with a connection.

**5. Save a copy**: `npm run pal -- export`

**When you know that you won't get to it**, publish several weeks at once and let them open by themselves. Each gets its
moment in `term.js`:

```js
export const OPENS = {
  5: '2027-03-02T21:00',
  6: '2027-03-16T21:00',
};
```

Until then the site shows such a week with "Opens March 2".

## The evening before class

```sh
npm run digest -- 4 --html ~/Desktop/week-4.html
```

You should see how many have finished the week, the three questions they missed most, questions that may be wrong, and
what students wrote.

- "Fewer than 10 students have finished it, so there are no numbers yet.": then there is no page for the projector
  either. Take two minutes in class to open the site together.
- The page on your desktop: → shows the answer and goes on, ← goes back. It works without a connection.
- "Check these questions": [When a question is wrong](#when-a-question-is-wrong).
- When a message is dealt with: `npm run pal -- feedback done <the 8 characters in front of it>`. You can't answer one,
  because it has no name. Say it in class.

`npm run pal -- stats` lists for which weeks there are numbers.

## Each test

| When | |
|---|---|
| The date is known | Into `term.js` and into Brightspace on the same evening, then deploy |
| 14 days before | Is [the date the same in three places](#the-date-in-three-places)? The practice test opens by itself at the beginning of this day. Announce it |
| 8 days before | The last week for this test is open. A missed question comes back after 1, 3 and 7 days |
| 7 days before | Announce it. From the next day on, the site asks everyone for the record. Run the checker on what has been submitted so far |
| 1 day before | Announce it. `npm run pal -- export` |
| The last day | Nothing. Students can submit until 11:59 PM |
| The day after | [Checking the records](#checking-the-records) |

### The date in three places

1. **The site**, on Progress: "Submit by Tuesday, March 9".
2. **Brightspace**, the due date of the assignment: the same day, 11:59 PM.
3. **What the class was told**: the syllabus and your last announcement.

If the date moves: `term.js` and deploy, then Brightspace, then the announcement "A date has moved". In the fall it
moved in Brightspace alone.

### Checking the records

**1. Download them.** Brightspace: the assignment → its submissions → 200 per page → select all → Download. Leave the
zip as it is, and take every one if there are several.

**2. Run the checker.** Type this, with a space at the end, and drag the zip into the window:

```sh
npm run -s verify -- <the zip>
```

First it says which test this is, how many students, and how many need your decision. Then, from the top:

| Heading | |
|---|---|
| NOTHING TO READ | A picture, or a message without a record. Ask for the text (the reply "A question about your record"), or type it yourself (below) |
| LEFT OVER | It belongs to nobody: a typed record with a name that isn't in the class, or that fits two students. Or something the checker can't place, such as a decision for an id that has submitted nothing. Each line says why |
| YOUR DECISION | A record for another name, two students with the same weeks at the same minutes, a line that lost its code. Nobody here has points until you decide |
| WORTH A LOOK | Odd, and counted. You don't have to do anything |
| EVERYONE | A line for each student. `?` waits for you |

"There is no record here that can be read" or "… has no submissions in it": it is the wrong zip, or Brightspace has
changed how it names the folders. What always works is a text file with the records in it, one after the other.

**3. Type what is only in a picture** into a text file. The name and the codes are enough:

```
Name: Tomasz Lukasik
Week 1: code 0WMBWV-NSZD2G
Week 2: code 0WMQY0-V5N55N
```

Run the checker again with that file after the zip. Do this before you decide anything, because a decision counts more
than a record.

**4. Decide.** Not sure? Ask the student first, with the reply "A question about your record". At HOW TO DECIDE there
are lines for `scripts/grading.local.json`. Copy them into that file. Take out the weeks that you don't accept, and
write a `"why"`: the weeks in a line count, and no others. Then run the same command again, until it says "Nothing needs
your decision."

**5. Fill in the gradebook** **(untried with a real one)**. Brightspace: Grades → Enter Grades → Export, with key field
Both, the points grade, last name and first name, and only the grade item for PAL 9000. Don't open the file. Then:

```sh
npm run -s verify -- <the zip> --grades <the export> --column "PAL 9000 Test 1"
```

(And your text file after the zip, if you have one.) It writes a copy next to the export, with `-filled` in its name,
and lists whom it couldn't find: type those in by hand. Import the copy under Enter Grades → Import, and look at the
preview before you confirm.

**6. Tell the class**: the announcement after a test.

**Somebody submits late, or again?** Download everything once more, take a new export, and add `--overwrite`. The
checker doesn't look at dates.

**Exceptions.** Whatever you grant goes into `scripts/grading.local.json` too, by the student's id in the report:

```json
{ "1": { "20417": { "weeks": [1, 2, 4], "why": "lost the phone, showed me weeks 1 and 2 in class" } } }
```

If a student has submitted nothing at all, there is no line in the report to decide about: type the points into the
gradebook.

What a week is worth, and when two records are too much alike, is in `scripts/grading.config.js`. Change it before the
first test, together with the text of the assignment.

## When a student's work is gone

Send the reply "My progress is gone" from the announcements. It has these steps in the student's words, and mostly that
is all.

**What you can't do.** Nothing on the server says whose it is: no name, no email address, no student id. You can't look
a student up, and you couldn't open the progress if you found it. Only the student's own devices and recovery key can.
Never ask for a key or a code: whoever has it can open their progress.

Start at the top. Each step costs more than the one before.

| | Ask | |
|---|---|---|
| 1 | What does the page say, at the top and below it? | "Offline", "Not saved online yet" or "If you have been here before …": nothing is lost. Open it again with a connection. "Out of date": reload. "Not connected": tap it, and it says why |
| 2 | Is it the same device, the same browser, opened the same way? | Each browser has its own storage, and so do the app on the home screen, a private window, and a link opened inside the Brightspace or email app. Opened the old way, it is there |
| 3 | Does another device or browser still show it? | There: Settings → "Show code". Here: `/connect/`, within 15 minutes. What both have is added together |
| 4 | Does somebody else use this browser too? | Their progress may be set aside: Settings, "Shared device" |
| 5 | Did they save their recovery key, or a passkey? | `/connect/` |
| 6 | Did they submit a completion record, or keep one? | Settings → "Restore a copy": paste its text. The finished weeks come back, the review questions don't. If it is on Brightspace, send it to them |
| 7 | Is only a part gone? | Settings → "Earlier copies": one for each day they practiced, for 30 days |
| 8 | Did they tap "Delete all my data"? | Then it is deleted online too, and your copies don't bring it back. Step 6 is what is left |
| 9 | None of this? | Nobody can bring it back. They take the weeks again, or you accept what they tell you, as an [exception](#checking-the-records) |

Some browsers clear a site that hasn't been used for a while. That repairs itself: the progress comes back when the
student opens the site in that browser with a connection.

**If several students write on the same day**, it is the site and not them. `npm run pal -- health`, then
`npm run pal -- summary`. Are there far fewer records than last week? Then go to [Backups](#backups).

## When the site is down

```sh
npm run pal -- health
```

This one needs no token.

| It says | |
|---|---|
| "… is fine: SP2027, and its storage answers." | The site works. Open the page yourself in a private window. If it is broken since your last deploy, go back to the version before |
| "… answers, but its storage does not. Nothing is lost …" | Students can go on. Their devices keep the work and send it later. Look again tomorrow, and if it isn't back then, ask the host |
| "Could not reach …" | Does another site open? Then look at [netlifystatus.com](https://www.netlifystatus.com) |
| "Could not reach …", but the site opens on a phone without Wi-Fi | Too many requests came from your address, and the host has shut it out. That passes by itself: after seven minutes when it happened here. In class, use mobile data until then |
| "… has no PAL 9000 API: health answered HTTP 404 …" | The pages are there without the part that saves. Go back to the version before |
| the same with another number | Look in Netlify for a notice that the account is paused because its credits are used up **(untried)** |

Whoever has opened the site before can go on without it: the open weeks are on their device, and their answers are kept
there until the site is back. If it takes longer than an evening, or a test is near, send the announcement "PAL 9000
can't be reached". If it is the last day to submit, give them another day in Brightspace and say so.

**Going back to the version before** **(untried)**: Netlify → Deploys → the last one that was good → "Publish deploy".
It works at once, and what students have saved isn't touched. The next `[deploy]` replaces it, so correct the cause
first.

**Never publish a version from an earlier semester.** The next night it would delete this semester's progress.

## When a question is wrong

A student says so, or the digest does. `npm run pal -- stats 4` shows how the class answered.

**Take it off the site tonight.** Add a line to the question in `content/questions/week-04.yaml`:

```yaml
  - id: w04-q07
    check: "Two of the answers can be right"
```

Then:

```sh
npm test
git commit -m "A question comes off the site [deploy]" content/questions/week-04.yaml && git push
```

The week has one question less. Whoever has finished it keeps their result.

**Or correct it.** Keep its `id`, and don't move answers to other letters while the week is open: the class totals are
kept by letter. Delete the `check:` line. Test, commit and push as above.

If the site had marked a right answer as wrong, results from before stay as they were: send the announcement "A question
was wrong", so that whoever it cost the week takes it again. The class totals are right from then on, also for those who
answered before.

At the end: `npm run pal -- feedback done <the 8 characters>`

## Backups

The site itself keeps a copy of each student's progress for each day they practiced, for 30 days. Those are for a
student's own mistakes. Yours are for the day the host loses everything.

```sh
npm run pal -- export
```

You should see "Saved … rows … in" and a new file in `~/Backups/pal9000/`. Do this every week, the day before a test,
and before you change anything at the host. If it says that the copy is not complete, run it again.

Nobody can open the progress in these files, you included. But the messages from students can be read, so keep the
folder to yourself, and delete it on the day that you promised ([After the semester](#after-the-semester)).

**To put one back**, first save what is there now. Then compare, with the last file from before the loss:

```sh
npm run pal -- export
npm run pal -- import <the file from before>
```

This changes nothing. It says how much of the copy is missing on the site. The same with `--yes` at the end puts that
back. What is there stays, because it is newer, and what a student has deleted stays deleted. You should see "Put back:
…". If it stops halfway, run it again.

Students don't have to do anything. Their devices send what they have the next time they open the site. Only the class
totals are in no copy: they begin again.

## Changing the address

Only between two semesters. What a browser has stored belongs to an address, so at a new one every device starts empty,
and passkeys from the old address don't work. Only a code from a device, or the recovery key typed in, brings the
progress along.

1. The DNS: the nameservers at the registrar and the records, as in the launch order in the planning folder's
   `INFRA.md`. If the address doesn't end in `.app`, make sure that it opens only with https. The privacy page relies
   on that.
2. Netlify, once the DNS answers: the site → Domain management → "Add domain" → "Add a domain you already own". The
   certificate comes by itself. Until it is there, a browser warns, and `npm run pal -- health` says "Could not reach …"
   with `CERT` in it.
3. `src/_data/site.js`: `origin`. The pages, the commands and the counting of visits take the address from there.
   Nothing else in the code has it. `README.md` and `homepage` in `package.json` link to the site.
4. The two rules for the old address (below), and deploy. `npm run pal -- health` then asks the new address, and any page
   at the old one leads to the same page at the new one.
5. The links in Brightspace and in the announcements.

**The old address sends everybody on**, since what a student did there would look lost at the new one. That is two rules
at the end of `netlify.toml`, and another old address needs the same two:

- `/sw.js` is answered with `src/sw-gone.js`, which removes the pages that a browser has stored for that address, and
  then itself. Without this rule they would stay for good and open whenever the connection is slow, because a browser
  takes no service worker from a redirect. (On December 29, 2026 the fall's version went away like this in three
  browsers, and what a student had done stayed.)
- Everything else is redirected, with `force = true` and the status 302. (Browsers remember a 301 for good, and then
  there is no way back.)

Previews have addresses of their own and stay as they are. To undo it, remove both rules and deploy.

That file also needs a change if the visit counter moves: its address is in the security policy.

If it has to be in the middle of a semester, leave the old address working next to the new one, and don't send anybody
on. Both show the same site and the same storage. Each student then connects the new one once: Settings → "Show code" at
the old address, `/connect/` at the new one **(untried)**.

## After the semester

- [ ] **The last records**: late ones, exceptions, grades published.
- [ ] **What you learned**, while it is still there: `npm run pal -- feedback --all`, and `npm run pal -- stats 1` for
  each week. Correct the questions now, or mark them with `check:`. If you keep notes, write down what you conclude, not
  the messages.
- [ ] **The archive**, after the last change of the semester:

  ```sh
  git tag -a spring-2027 -m "Spring 2027 as it ran"
  git push origin tag spring-2027
  ```

- [ ] **One last copy**, if you want one for the weeks until the promised date: `npm run pal -- export`
- [ ] **The checker's files**, when no grade can be disputed any more: the zips, the gradebook files, the reports, and
  `rm scripts/grading.local.json`
- [ ] **The day after the promised date**, before the next semester goes online. The date is `forgetAfter` in
  `src/assets/js/term.js`, and it is on the privacy page. In the night, everything online was deleted by itself:
  `npm run pal -- summary` says 0 records. Now delete your copies, because the messages in them can be read:
  `rm -r ~/Backups/pal9000`

What stays: what is on students' own devices, what they submitted on Brightspace, and the counts of visits.

The site stays online as it is until the next semester: [Before the semester](#before-the-semester).

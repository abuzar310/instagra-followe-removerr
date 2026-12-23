<div align="center">

# 📸 Instagram Follower Remover

**Load your followers, see who looks fake, and remove only the people you choose.**

Runs on your own computer, in your own browser.

[![Next.js](https://img.shields.io/badge/Next.js_16-000000?logo=next.js&logoColor=white)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript_5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS_4-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Playwright](https://img.shields.io/badge/Playwright_1.61-45ba4b?logo=playwright&logoColor=white)](https://playwright.dev/)

</div>

> **Before you start:** Instagram's terms don't allow automated tools, and it can limit or suspend accounts that use them. This app works slowly and stops at the first warning, which lowers the risk but doesn't remove it. Only use it on your own account, and start with 3 people.

## First, try Instagram's own button

In the Instagram app, open your profile and tap **Followers**. If you see **Flagged for review**, tap it, look through the list, then tap **Remove all**. That removes everyone Instagram itself thinks is spam at once, with no automation. It's for public accounts, and not everyone has it yet ([Instagram's help page](https://help.instagram.com/1542122179895279)).

Use this app for the fakes it missed.

## Quick start

You need [Node.js](https://nodejs.org/) 20.9 or newer, and Brave, Chrome or Edge.

```bash
git clone https://github.com/abuzar310/instagra-followe-removerr.git
cd instagra-followe-removerr
npm install
npm run dev
```

Open **<http://localhost:3000>**. If you have none of those browsers, run `npx playwright install chromium` once.

## How it works

### 1. Load followers

Press **Load my followers**. A separate browser window opens, and the first time you log in to Instagram there. Your normal browser stays open and untouched. The app never sees your password, and two-factor codes work as usual.

It loads your followers and who you follow, so friends can be protected. If Instagram stops it part-way, you keep what was loaded. Load again within a day and it continues from there.

Two other ways, if you prefer:

- **Instagram's own export.** Ask Instagram for your data as JSON or HTML, unzip it, and import `followers_1.json` (plus `followers_2.json` and so on) on the **Import a file** page. This involves no automation, but it only has usernames.
- **Console script.** Copy it from the Load page, paste it in the console on instagram.com, and import the file it saves.

### 2. Pick who should go

- **Scan** loads posts, follower counts and bios for the most suspicious people first. Without a scan, people are judged on username, name and photo only.
- **Pick by score** chooses everyone from a score you set. People you follow, verified accounts and anyone you kept are never picked.
- **Let Claude check them** asks Claude who looks fake, if you add a key. See [below](#let-claude-check-them-optional).
- **Review one by one** shows why someone scored high. Press `X` to remove or `K` to keep.

Nothing is removed from Instagram in this step.

### 3. Remove

Choose a speed, start, and confirm. **For your first run, set "Only this many now" to 3 and check your account afterwards.**

| Speed | Removals | Most per day |
|---|---|---|
| Safe (default) | about 60 an hour | 200 |
| Normal | about 120 an hour | 400 |
| Fast | about 390 an hour | 1,000 |
| Furious | no waiting | 1,000 |

Instagram doesn't publish its limits, so these are cautious guesses. Fast and Furious are likely to get you blocked for a while.

- Each person is looked up by exact username, removed, and then **looked up again** to be sure it worked.
- Progress is saved after every person. Stop, reload or close the app, then press Start to continue.
- If Instagram shows a limit, the run stops and the app advises waiting 24 hours.
- If there are more people than fit in a day, tick **Continue every day by itself**. Keep the app running and open in a browser tab. After a limit from Instagram it waits a day and does half as many. After a second limit in a row it stops.
- You can't undo a removal. The person would have to follow you again.

## Scoring

Each matching rule adds points, up to 100. A score of **30+** is suspicious, **60+** very suspicious. Something the app doesn't know about a person never adds points. Change the rules on the **Scoring rules** page.

| Rule | Points | Needs a scan |
|---|:---:|:---:|
| Follows 10× more than followers | 25 | yes |
| Username is only numbers | 25 | |
| No profile picture | 20 | |
| Zero posts | 20 | yes |
| Many numbers in username (5+) | 15 | |
| Gibberish username (no vowels) | 15 | |
| Few followers (<20) | 15 | yes |
| High following (>1000) | 15 | yes |
| No full name | 10 | |
| Empty bio | 5 | yes |

If you used an older version, you still have its rules. The Scoring rules page offers the new ones.

The score is a hint, not proof. Real people can score high, so look through the list before removing.

### Let Claude check them (optional)

Make a key at [platform.claude.com](https://platform.claude.com/), put it in **AI settings**, and press **Save and test**. It needs API credit, which is separate from a Claude subscription. Then press **Check** on **Pick by score**. You see the reason for each person, and you choose who goes. Claude never removes anyone.

| Model | Rough cost per 1,000 people |
|---|---|
| Haiku (default) | $0.08 |
| Sonnet | $1.60 |
| Opus | $3.20 |

- Checking doesn't use Instagram, so it can't get you limited. Scan first for better answers: Claude can only judge what has been loaded.
- People Claude is at least 70% sure are real are left out of Pick by score.
- The public details of the people you check (username, name, bio, counts) are sent to Anthropic. People you follow, verified accounts and people you kept are not sent in a bulk check.
- If the chosen model declines to answer, another Claude model may answer instead.
- Services that work like OpenAI's API can be used too: choose **Another service**.

## Keyboard shortcuts in Review

| Key | Does |
|:---:|---|
| `X` | Choose for removal, go to the next person |
| `K` | Keep, go to the next person |
| `Z` | Undo the last choice |
| `←` `→` | Previous or next person (or page) |
| `S` or `/` | Search |
| `Esc` | Close |

## Where your data is

| What | Where |
|---|---|
| Followers, scores, choices, rules, AI key | This browser (localStorage of `http://localhost:3000`) |
| Your Instagram login | A separate browser profile: `.instagram-follower-remover` in your home folder |
| Downloaded lists and removal history | `.ifr-data/` in this folder (not committed to git) |

Use **Save backup** on the Dashboard before clearing browser data. Restore it on the **Import a file** page. The app only accepts requests from its own pages on this computer.

## If something goes wrong

| Problem | What to do |
|---|---|
| "No browser found" | Install Brave or Chrome, or run `npx playwright install chromium` |
| It keeps waiting for a login | Log in inside the window the app opened, not your normal browser |
| Instagram asks "Confirm it's you" | Do it in that window. The app waits and then continues |
| "Instagram put a temporary limit on your account" | Leave the account alone for 24 hours, then continue on Safe |
| "Instagram's page may have changed" | The app stopped to be safe. Open Details on the Remove page and report what it says |
| Can't paste in the console | Type `allow pasting` first |
| Your old data is missing | Open exactly `http://localhost:3000`, not `127.0.0.1` |

Loading and removing need a real browser, so they don't work on a host like Vercel. Run the app on your computer.

## For developers

```bash
npm test            # scoring, storage, AI check, scripts and extension
npm run test:app    # the whole app in a browser (stop "npm run dev" first)
npm run lint
```

Tests need Node 22.18 or newer. They run against small imitations of Instagram and Anthropic (`tests/mock-*.mjs`), never the real ones. To click through the app without touching your account:

```bash
PORT=4010 node tests/mock-instagram.mjs
IFR_BASE_URL=http://127.0.0.1:4010 IFR_SPEED=0 IFR_DATA_DIR=/tmp/ifr IFR_PROFILE_DIR=/tmp/ifr-profile npm run dev
```

| Folder | What's in it |
|---|---|
| `src/app` | Pages and API routes |
| `src/lib/store.ts`, `scoring.ts`, `import-data.ts` | Saved data, scores and file reading |
| `src/lib/jobs.ts`, `src/hooks/useJob.ts` | Runs one script at a time and shows it live |
| `src/lib/ai-check.ts`, `src/lib/daily.ts` | The AI check, and when a daily clean-up continues |
| `scripts/lib` | Everything that talks to Instagram |
| `scripts/*.mjs` | The same tools for the terminal, see [scripts/README.md](scripts/README.md) |
| `extension` | Browser extension that does the same inside your own tab |

<div align="center"><sub>Not affiliated with Instagram or Meta Platforms, Inc.</sub></div>

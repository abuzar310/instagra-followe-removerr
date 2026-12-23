# Terminal scripts

The app runs these for you. You can also use them on their own.

They open Brave, Chrome or Edge with a separate profile, so your normal browser stays open and untouched. The first time, log in to Instagram in that window.

| Script | Does |
|---|---|
| `node scripts/login.mjs` | Log in once |
| `node scripts/collect-followers.mjs` | Save your followers to `.ifr-data/followers.json` |
| `node scripts/scan-profiles.mjs list.json --limit 150` | Load posts, counts and bios for a list |
| `node scripts/check-followers.mjs followers.json` | See who still follows you. Removes no one |
| `node scripts/unfollow-brave.mjs to-unfollow.json` | Remove the followers in the list |

Get `to-unfollow.json` from the Remove page, under **Other ways to run it**, or write it yourself:

```json
[{ "username": "botaccount1" }, { "username": "botaccount2" }]
```

## Removing

```bash
node scripts/unfollow-brave.mjs to-unfollow.json --limit 3            # try three first
node scripts/unfollow-brave.mjs to-unfollow.json                      # run it again to continue
node scripts/unfollow-brave.mjs to-unfollow.json --pace normal --daily-limit 300
```

| Option | Meaning |
|---|---|
| `--pace safe\|normal\|fast\|furious` | 60, 120 or 390 an hour, or no waiting. Default: safe |
| `--daily-limit N` | Most removals per day |
| `--limit N` | Most removals in this run |
| `--engine auto\|request\|click` | How to remove. `auto` sends Instagram's own request, checks that it worked, and clicks through the Followers window if it didn't |
| `--force` | Run even if Instagram limited you in the last 24 hours |

Press Ctrl+C to stop. Finished people are remembered by name.

Automation is against Instagram's terms and can get an account limited. See the [main README](../README.md).

## Older scripts

`fetch-instagram.mjs`, `unfollow-instagram.mjs` and `unfollow-ui.mjs` are from the first version, and the app no longer uses them. Don't use `unfollow-instagram.mjs`: it unfollows people **you** follow instead of removing followers.

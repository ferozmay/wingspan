# Wingspan Turn Timer

An unofficial, single-device turn timer for a Wingspan table. Open [index.html](index.html) in a modern browser. All illustrations, typefaces and scripts ship with the app. There is no build step, login or server-side component.

## At the table

1. Open **Players** to rename a seat or remove Has. Use **Add player** to bring a seat back. A player with an active or completed turn stays in the game.
2. Choose **Start turn** on the player's card. Only that clock runs. **Stop turn** records it and waits for you to pick the next player. The check mark identifies the last completed turn on each card.
3. Choose **Pause game** before a break or closing the tab overnight. **Resume game** picks up the same turn. With nobody active, resuming leaves every timer stopped. A running turn keeps counting through sleep, reloads and closed tabs.
4. The turn count opens a history table, newest turn numbers first. Undo removes the most recent completed turn while nobody is running. Game time is the sum of played time, including the current turn, excluding pauses and gaps.
5. **End game** freezes a running turn while you confirm. Cancelling resumes it. Check totals and averages, then export or start another game. **Reopen** is available until the next game starts. Finished games remain under **Past games**.

On phones the five cards stack. Each player's total shows units, such as **5 min 23 sec** or **1 hr 02 min 05 sec**. Narrow cards use **1h 02m 05s**. The turn clock and game clock keep their digital format. The display shows whole elapsed seconds. The recorded values retain milliseconds.

## Using Excel

| Download | Best use |
| --- | --- |
| Excel workbook | **Summary** includes totals, averages, shortest and longest turns. **By player** has a column per player. **Turn log** lists completed turns chronologically. |
| CSV file | Append turns to a tracker. Each row includes game date, game ID, order, player, turn number, duration in seconds, local start and stop times, and a unique turn ID. |
| Game backup | Move a game to another device or browser with a JSON file. Load it from **Past games → Load game backup**. |

Use **Export** during or after the game. Only completed turns go into Excel or CSV. A JSON backup includes the active turn and opens paused if it was running. Creating a backup leaves the original timer alone.

For an existing workbook, copy the **By player** cells as values and format them as `[h]:mm:ss`. To track many games, append CSV rows to the same Excel table and deduplicate on **Turn ID** if you export twice. For a duration cell from CSV, divide **Duration (seconds)** by 86400 and use the same time format. Use the recorded duration, since the difference between the start and stop timestamps includes breaks.

## Where games live

**Saved in this browser** means the browser stores game changes as JSON text in `localStorage` under `wingspan.turn-timer.v1`. Autosaves create no separate file and send no game data to a server. The same browser profile and site address reopen the game. Private browsing, clearing site data or browser storage limits can remove saves. When storage is unavailable the timer still works and shows a warning.

**For a next-day game**, pause, download a backup and keep the same browser and address. This is especially helpful when opening a local HTML file, since [local file storage varies across browsers](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage). A move from a local file to GitHub Pages changes the storage location. Use the backup to transfer the game.

### Storage options

- **Simple and free** — Use browser saves during play and keep one dated CSV or workbook per game. Save backups to a folder synced between your devices if you want to move a game.
- **Git archive** — Manually commit dated CSV or JSON files to a separate private repository. Public repositories expose names, timestamps and results. Keep repository write credentials out of the browser. The app repository ignores CSV and Excel downloads by default.
- **Shared live clocks later** — A service with authenticated writes would let different phones operate one shared game. The static site can stay on GitHub Pages. This version works from a single device.

## Run locally or publish later

For a consistent local address, run this in the repository folder with Python 3, then visit [localhost](http://127.0.0.1:8080/).

```sh
python3 -m http.server 8080 --bind 127.0.0.1
```

To publish at `https://ferozmay.github.io/wingspan/`, create a GitHub repository named `wingspan` under `ferozmay`, push this directory as its root, and select **Settings → Pages → Deploy from a branch → main → / (root)**. Relative asset paths work at the project subpath. GitHub Free includes Pages for public repositories. See [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) and [publishing from a branch](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

## Development

- `clock.js` implements the turn state machine and validates saved games.
- `app.js` handles controls, dialogs, browser saves, backups and history.
- `export.js` generates Excel and CSV downloads locally.
- `index.html` and `style.css` contain the layout, icons and responsive styles.

Run the tests with Node 22 or later. No packages are needed.

```sh
node --test tests/*.test.js
```

To package an optional single-file copy with embedded artwork and fonts, run `node tools/standalone.js`. Open the resulting `Wingspan-Timer.html` directly in your browser.

## Credits

Wingspan was designed by Elizabeth Hargrave and published by [Stonemaier Games](https://store.stonemaiergames.com/products/wingspan). This fan-made companion has no affiliation with the publisher. Artwork was created for this project. See [artwork and typography](assets/credits.md) for generation prompts, font credits and licenses.

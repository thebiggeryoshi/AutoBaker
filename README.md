# AutoBaker

A userscript that plays Cookie Clicker through normal game actions.

## Install and switch versions

1. Install a userscript manager such as Tampermonkey or Violentmonkey in your browser.
2. Choose [AutoBaker stable](https://raw.githubusercontent.com/thebiggeryoshi/AutoBaker/main/autobaker.user.js) or [AutoBaker Beta](https://raw.githubusercontent.com/thebiggeryoshi/AutoBaker/main/autobaker-beta.user.js) and confirm the installation in your userscript manager. The beta is a separate userscript with an osu-trainer-inspired settings panel; stable keeps its existing interface.
3. **Enable only one version at a time.** To switch, disable the running version in your userscript manager, enable the other, then reload [Cookie Clicker](https://orteil.dashnet.org/cookieclicker/). The two scripts have different identities and may both be installed; leaving both enabled risks duplicate automation. A startup guard helps when both versions include it, but older installed copies may not have the guard.
4. In beta, press **Right Shift** to open or close the settings window (the window is visible on first load); drag its title bar to move it. Right Shift does not toggle the window while typing in a text field. Use **Alt+A** or the panel button to pause/resume. Open **More!** for additional controls. The four profile buttons load settings, with Save and Rename underneath each. Settings and profiles are saved in this browser’s site storage; Reset restores unlocked beta settings without deleting profiles; the padlocks beside the four sliders preserve those values when resetting or loading a profile. Pause state and window position are not saved. Stable uses **Alt+A** or its button to pause/resume.

Beta controls include click interval, individual building and upgrade purchases, Lucky reserves, wrinklers, shimmers, minigames, stock-price thresholds, lump spending, dragon actions, challenge runs, ascension, and heavenly automation. The later prestige ratio is a fraction (for example, `0.2` means 20%); the configurable minimum and the other ascension timing conditions still apply. Disabling automatic ascension does not disable automatic heavenly purchases/reincarnation after a manual ascension: turn off **Automatic heaven** separately if desired. Once an ascension is already underway, turning off the setting cannot cancel it.

The beta's local settings do not change stable's settings. If site storage is unavailable, beta changes apply only until reload. Neither script's settings are stored in your Cookie Clicker save. The two versions are standalone: gameplay changes to stable must also be incorporated into beta when appropriate.

Keep automatic updates enabled in your userscript manager. It checks the script's update URL periodically, so updates are not necessarily immediate and may require a page reload. The install link and update URL point to `main` and will work once this change is merged there.

## Updates for maintainers

The `Update userscript version` GitHub Actions workflow runs on pushes to `main` and increments the final numeric component of `@version` in both scripts, then commits the results to `main`. This makes userscript managers detect even changes that do not manually bump the version. The workflow may coalesce closely spaced pushes, but always bumps the latest `main`. The bot's push does not trigger another workflow run. Do not lower the version when editing or merging the script; userscript managers only update to a higher version.

Actions must be enabled with permission to write repository contents, and `main` must allow the GitHub Actions bot to push. Branch protection or rulesets requiring pull requests, signed commits, or checks may block this workflow; configure a suitable bypass if needed. Check the Actions tab for failures. The workflow can also be run manually to retry a failed bump.

Run the local checks with `node --check autobaker.user.js`, `node --check autobaker-beta.user.js`, `node --test tests/*.test.js`, and `python3 -m unittest discover -s tests`.

## Automation notes

The script is now named **AutoBaker**. Because userscript managers identify scripts by name and namespace, check your manager after updating: if both the old “Cookie Clicker Autoplayer” and AutoBaker are installed, disable or remove the old one to avoid running two bots.

After unlocking the four lump minigames, the bot keeps 100 lumps in reserve. It harvests only ripe lumps. Surplus lumps may be spent on Sugar frenzy during click buffs, spell/swap refills during a click combo, garden breeding ticks when mature parents and an empty tile are present, and building levels. These policies and shiny-wrinkler hunting can be changed in the `CFG` object at the top of the script. Lump spending and hunting can be costly; shiny hunting cycles ordinary wrinklers when all slots are occupied. The best prestige-per-hour observed for the current run is stored in browser local storage; clearing site data removes it.

The remaining requested strategies are **not yet implemented**: advanced garden buff/combo layouts and freezing, additional spells and adaptive gods, loans, additional situational dragon auras, Golden switch/veil management, lucky-7 ascension timing, and deliberate 100/1,000-ascension farming. Cookie-dunker and Stifling the press still require manually resizing the game window. Garden breeding and challenge runs have not been validated through long live-game runs; back up your save before unattended play.

The unit tests use mocked game objects and do not replace live-game testing.

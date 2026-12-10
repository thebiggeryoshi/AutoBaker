# AutoBaker

A userscript that plays Cookie Clicker through normal game actions.

## Install

1. Install a userscript manager such as Tampermonkey or Violentmonkey in your browser.
2. [Install AutoBaker](https://raw.githubusercontent.com/thebiggeryoshi/AutoBaker/main/autobaker.user.js) and confirm the installation in your userscript manager.
3. Open [Cookie Clicker](https://orteil.dashnet.org/cookieclicker/). Toggle the autoplayer with **Alt+A** or its button in the bottom-left corner.

Keep automatic updates enabled in your userscript manager. It checks the script's update URL periodically, so updates are not necessarily immediate and may require a page reload. The install link and update URL point to `main` and will work once this change is merged there.

## Updates for maintainers

The `Update userscript version` GitHub Actions workflow runs on pushes to `main` and increments the final numeric component of `@version`, then commits the result to `main`. This makes userscript managers detect even changes that do not manually bump the version. The workflow may coalesce closely spaced pushes, but always bumps the latest `main`. The bot's push does not trigger another workflow run. Do not lower the version when editing or merging the script; userscript managers only update to a higher version.

Actions must be enabled with permission to write repository contents, and `main` must allow the GitHub Actions bot to push. Branch protection or rulesets requiring pull requests, signed commits, or checks may block this workflow; configure a suitable bypass if needed. Check the Actions tab for failures. The workflow can also be run manually to retry a failed bump.

Run the local checks with `node --check autobaker.user.js` and `python3 -m unittest discover -s tests`.

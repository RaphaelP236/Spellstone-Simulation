# Family Sim Tool — Local

Choose the download for your operating system. No Python or Node.js installation
is required by the packaged applications:

In **Mass Sim**, run **Find Weakest Card**, then **Find Replacement** beside a
removed slot. The comparison uses your owned champions and Mythics at every owned
level, and quad-fused legendary/epic copies (including unfinished upgrades), with
their equipped runes. It preserves copy limits and the three-Mythic limit.
Results compare the restored full deck against all selected player decks and show
a configurable number of difficult, compositionally distinct matchups. Use
**Show Hardest Distinct**, **Show All Enemy Decks**, or the searchable individual
enemy checkboxes to choose result columns without rerunning simulations. Click an
enemy name in the selector or a matchup heading to open that exact deck in the
existing simulator deck viewer in a separate tab/window; the results stay open. The
overall average and replacement shortlist still use the original simulation pool.
Click the **Average Win Rate** heading or the space/arrow around an enemy name
in a matchup heading to sort highest first; click again for lowest first. The
enemy name itself still opens its deck preview. Enter/Space also sorts a focused
heading. Hiding the active sort column returns to average sorting. The original stays pinned; the scores and shortlist do not
change, and the choice carries over to the next search against the same enemies. **Use This Deck** loads
the hash locally; run Find Weakest Card again to continue. No in-game deck changes
or battles are sent. Subsequent searches reuse a conservative shortlist; use
**Reset Replacement Pool** to test the full pool again. Account refresh and changes
to opponents or battle settings start a fresh pool. Map/dungeon optimization is
unchanged.

- Windows: extract the ZIP and start **FamilySimTool-Local.exe**.
- macOS: choose **Universal** for either Intel or M-series Macs (architecture-specific
  builds, when offered, are smaller),
  extract the ZIP, and open **FamilySimTool-Local.app**. Mac builds are unsigned
  and not notarized; macOS may block first launch pending your explicit approval.
- Linux: extract the `.tar.gz` and run **FamilySimTool-Local** (double-click,
  or run `./FamilySimTool-Local` from the extracted directory). The initial
  Linux build targets x86_64 desktop distributions with glibc 2.35 or newer,
  such as Ubuntu 22.04+. It is not an Android or Alpine/musl build.

1. Click **Paste API Response from Clipboard** after copying a complete game API
   response. Only the required fields are extracted in the background. The full
   response is never rendered in the window or sent to Cloudflare. Alternatively,
   enter your Spellstone player ID and API credential manually.
2. Choose **Verify & Open Tool**. The browser opens after the service has verified
   the account and its alliance guild.
3. Keep the launcher running while using the browser tool.

The browser interface and simulations run on your computer. The simulator checks
the official SIMSpellstone data when loading, with bundled data as a fallback.
Mass Sim, Deck Sim, tier lists, Map & Dungeon optimisation and rune optimisation
use the same browser engine and settings as the web tool.

Verification and private account loading contact Spellstone directly from the
native process. Game credentials never go to Cloudflare or the browser. Cloudflare
receives only player ID and name for its own alliance roster check, then issues
a separate tool key. It rechecks guild membership on connection and hourly during
use. DF/Inc visibility follows that server-side roster. This membership-only
enrollment is deliberately not cryptographic proof of game-account ownership:
someone knowing another member's ID and name could claim that identity.

The browser receives the verified account's deck and inventory data locally.
Your decks stay local on login and refresh. **Publish Selected Deck** explicitly
uploads a selected deck hash to Cloudflare. Shared library, publishing, guild
reloads and captured enemy decks still use the existing Cloudflare database.
Captured enemy decks sync automatically while collection is running. Cloudflare
is needed for sharing, but a sharing failure no longer prevents local simulations.
Local tool keys cannot access administrator-only tracking or bulk deletion.

**Remember Account on This Computer** uses Windows user encryption, macOS Keychain,
or the Linux desktop Secret Service keyring. If the keyring is locked or unavailable,
you can connect without saving. There is no plaintext credential fallback. Separate
tool keys use the same native storage. Each launch still requires verification.
Browser reloads reuse the current verified session, which expires after eight hours.

On Windows, use **Open Deck Collector** in the launcher or browser account section. It links
to the verified account automatically. Certificate installation requires your
approval. Start collection and reload Spellstone in your game browser. Captured
SS Tidal Ashes, The Skids and SS Dire Phoenix decks sync automatically to
Cloudflare. Stop collection before closing. The certificate can be removed in
the collector window.

The proxy-based deck collector is currently Windows only and is hidden in Mac/Linux
versions. Mac/Linux users can load their own accounts, simulate, publish decks and
use the shared library, including enemy decks captured by Windows collectors.
Automatic application updates are not included.

Developers can start with `python launcher.py` from this directory. Build on the
target OS with `pip install -r requirements-build.txt` then `python build.py`.
For one Mac app supporting both processors, install the official universal2 Python
  on the Mac build host and use `python build.py --mac-arch universal2`.
The manual GitHub Actions workflow builds and smoke-tests Mac and Linux downloads. It uploads build artifacts only; it does not publish a release.
No account files or developer credentials are included in builds.

Pruning removes tested cards when average delta < -5 pp OR average delta plus
best single-enemy delta < -1 pp. Both compare with the full deck before removing
the current slot, across all simulated enemies. Boundaries are retained; there
is no uncertainty exception.

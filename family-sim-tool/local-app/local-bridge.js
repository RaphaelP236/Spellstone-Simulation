
// Local launcher integration. Credentials stay in the native process.
for (const id of ['auth-json', 'user-id', 'api-password']) $(id).value = '';
const launcherNote = document.createElement('div');
launcherNote.id = 'local-launcher-note';
launcherNote.className = 'actions';
for (const [label, path] of [
  ['Account & Launcher', 'local-launcher'],
  ['Refresh My Decks', 'connect'],
  ['Open Deck Collector', 'local-collector'],
]) {
  const button = document.createElement('button');
  button.dataset.localAction = path;
  button.textContent = label;
  button.onclick = guarded(async () => {
    if (path === 'connect') {
      if (state.busy) throw Error('Stop the simulation before refreshing decks.');
      note('Refreshing your saved decks…');
      await connected(await api(path, {}));
    } else {
      await api(path, {});
      note('The launcher is handling your request.');
    }
  });
  launcherNote.append(button);
}
$('connect').querySelector('.section-title').after(launcherNote);
$('login').hidden = true;
const collectorButton = $('download-desktop-collector');
collectorButton.textContent = 'Open Deck Collector';
collectorButton.onclick = guarded(async () => {
  await api('local-collector', {});
  $('desktop-download-status').textContent = 'Opening the collector in the launcher…';
});
$('desktop-download-status').textContent = 'Included with the local application.';
const collectorDetails = collectorButton.closest('details');
collectorDetails.querySelector('h3').textContent = 'Integrated Windows Collector';
const collectorParagraphs = collectorDetails.querySelectorAll('p:not([id])');
collectorParagraphs[0].textContent = 'Collect enemy decks while playing in your normal game browser. Captures sync to the shared Cloudflare library.';
collectorParagraphs[1].textContent = 'Open the collector, set up its certificate once, then start collection and reload Spellstone. It links to the account verified in your launcher.';
guarded(async () => {
  note('Loading your verified account and local simulator…');
  const account = await api('local-account');
  if (!account.collector_available) {
    for (const button of document.querySelectorAll('[data-local-action="local-collector"]')) button.hidden = true;
    collectorDetails.hidden = true;
  }
  await connected(account);
  if (!account.shared_connected) {
    note('Local simulator ready. Cloudflare sharing is disconnected: ' + (account.sharing_error || 'Verify again in the launcher.'), true);
  } else {
    note('Your verified account and local simulator are ready. Shared decks upload only when you publish.');
  }
})();
for (const id of ['guild-clear', 'enemy-clear', 'decks-reset', 'refresh-connections']) {
  $(id).hidden = true;
}

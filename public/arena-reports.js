// Take a copy at the time the player opens the dialog. Never serialize the game,
// practice state, connection details, or the contents of private zones.
const clean = value => String(value ?? '').replace(/\b[a-f0-9]{32,}\b/gi,'[redacted]').trim();
const count = cards => Array.isArray(cards) ? cards.length : cards.count;

export function arenaReportSnapshot({game, seat, mode}, lastError) {
  return {
    matchId:game.matchId || '', mode, seat, format:game.format || 'legacy',
    status:game.status, phase:game.phase, turnNumber:game.turnNumber, version:game.version,
    players:game.players.map(p => ({
      name:p.name, personality:p.personalities[p.level - 1]?.name || '',
      level:p.level, anger:p.anger, stages:p.stages,
      handCount:count(p.zones.hand), deckCount:count(p.zones.deck)
    })),
    // Chat is stored as "player : message" in the shared log.
    log:game.log.filter(e => !e.text.includes(' : ') && !e.text.startsWith(': '))
      .slice(-80).map(({at,text}) => ({at, text:clean(text).slice(0,500)})),
    lastError:clean(lastError).slice(0,500)
  };
}

export function setupArenaReports(currentGame) {
  const get = id => document.getElementById('arena-report-' + id);
  const dialog = get('dialog'), form = get('form'), comment = get('comment');
  const status = get('status'), send = get('send'), close = get('close');
  const share=get('public'), title=get('issue-title');
  let snapshot, lastError = '';
  function updateAudience() {
    get('public-fields').hidden = !share.checked;
    get('audience').textContent = share.checked
      ? 'Your title and comment will be public. Leave out personal details.'
      : 'An anonymous summary may appear in Game Bugs and Issues. Your comment stays private.';
  }
  share.onchange = updateAudience;

  document.getElementById('report-error').onclick = () => {
    const current = currentGame();
    if (!current.game || dialog.open) return;
    snapshot = arenaReportSnapshot(current, lastError);
    get('share').hidden = !window.DragonSession?.profile;
    share.checked = false;
    updateAudience();
    get('context').textContent = 'Turn ' + snapshot.turnNumber + ' · ' + snapshot.phase;
    const entries = snapshot.log.map(entry => entry.text);
    if (snapshot.lastError) entries.push('Last error: ' + snapshot.lastError);
    if (!entries.length) entries.push('No battle events yet.');
    get('log').replaceChildren(...entries.map(text => {
      const item = document.createElement('li');
      item.textContent = text;
      return item;
    }));
    form.querySelector('details').open = false;
    get('fields').hidden = send.hidden = false;
    status.textContent = '';
    close.textContent = 'Cancel';
    title.disabled = share.disabled = comment.disabled = send.disabled = false;
    dialog.showModal();
  };

  close.onclick = () => dialog.close();
  dialog.onclose = () => {
    snapshot = null;
    form.reset();
    get('log').replaceChildren();
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (!snapshot || send.disabled || send.hidden) return;
    const report = snapshot;
    const publish = !get('share').hidden && share.checked;
    title.disabled = share.disabled = send.disabled = comment.disabled = true;
    status.textContent = 'Sending…';
    try {
      const response = await fetch('/api/arena-reports', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({...report, comment:clean(comment.value),
          ...(publish ? {publicReport:true, issueTitle:clean(title.value)} : {})}),
        signal:AbortSignal.timeout(15000)
      });
      const result = await response.json();
      if (report !== snapshot) return;
      if (!response.ok || !result.id) {
        status.textContent = result.error || 'Could not send the report. Please try again.';
        return;
      }
      get('fields').hidden = send.hidden = true;
      status.textContent = 'Report #' + result.id + ' sent to the admins. ' + (result.linked
        ? 'You’ll get a notification when an admin replies.'
        : 'Thank you!');
      if (Number.isSafeInteger(result.topicId) && result.topicId>0) {
        const link = document.createElement('a');
        link.href = '/forums/topic/' + result.topicId;
        link.target = '_blank';
        link.rel = 'noopener';
        link.textContent = result.publicReport ? 'View your public bug report' : 'View anonymous issue in the forum';
        status.append(link);
      } else if (publish) status.append(' No public topic was created.');
      close.textContent = 'Done';
      close.focus();
    } catch {
      if (report === snapshot) status.textContent = 'Could not confirm delivery. Check your connection and try again.';
    } finally {
      if (report === snapshot) title.disabled = share.disabled = comment.disabled = send.disabled = false;
    }
  };
  return {
    recordError(message) { lastError = message; },
    reset() { lastError = ''; snapshot = null; dialog.close(); }
  };
}

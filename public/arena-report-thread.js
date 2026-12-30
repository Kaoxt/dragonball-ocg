// Only the comment thread is shared between the two views. Match details
// stay in the admin dialog and out of the conversation and its notifications.
const date = new Intl.DateTimeFormat(undefined, {dateStyle:'medium', timeStyle:'short'});
function node(tag, text) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  return element;
}
function issueLabel(report) {
  const label={open:'Open',in_progress:'In progress',fixed:'Fixed',closed:'Closed'}[report.issueStatus];
  return report.topicId && label ? ' · '+label : '';
}
function timestamp(ms) {
  const time = node('time', date.format(ms));
  time.dateTime = new Date(ms).toISOString();
  return time;
}
function commentRow(comment) {
  const row = node('li'), byline = node('div'), body = node('p', comment.body);
  byline.className = 'report-byline';
  byline.append(node('strong', comment.author));
  if (comment.isAdmin) byline.append(node('b', 'Administrator'));
  byline.append(timestamp(comment.createdAt));
  body.dir = 'auto';
  row.append(byline, body);
  return row;
}

export function showThread(host, id, thread, request, admin = false) {
  const section = node('section');
  section.className = 'report-thread';
  section.innerHTML = `<h3>Private conversation</h3>
    <button type="button" hidden>Load earlier comments</button>
    <ol></ol><p class="thread-audience" id="thread-audience"></p>
    <form hidden>
      <label for="report-reply">Your reply</label>
      <textarea id="report-reply" dir="auto" maxlength="2000" rows="3" aria-describedby="thread-audience" required></textarea>
      <button type="submit" class="primary" disabled>Send reply</button>
    </form>
    <p role="status"></p>`;
  host.replaceChildren(section);
  const more = section.querySelector('button'), list = section.querySelector('ol');
  const audience = section.querySelector('.thread-audience'), status = section.querySelector('[role=status]');
  const form = section.querySelector('form'), input = form.querySelector('textarea'), send = form.querySelector('button');
  const candidate = admin && thread.candidate;
  let verification;
  function render(page) {
    list.replaceChildren(...page.comments.map(commentRow));
    more.hidden = !page.nextBefore;
    form.hidden = !page.canReply;
    audience.textContent = !page.canReply
      ? admin ? 'Replies are unavailable because this report has no verified player account.' : 'Replies are unavailable for this report.'
      : admin ? 'Your reply will notify ' + (page.recipient || page.candidate.name) + '.' : 'Your reply will notify the Arena admins.';
  }
  render(thread);
  if (candidate && thread.canReply) {
    const label = node('label'), explanation = node('span'), profile = node('a', candidate.name);
    label.className = 'confirm-reporter';
    profile.href = '/forums/#member/' + encodeURIComponent(candidate.memberId);
    profile.target = '_blank';
    profile.rel = 'noopener noreferrer';
    verification = node('input');
    verification.type = 'checkbox';
    verification.required = true;
    explanation.append('I verified that ', profile, ' submitted this older report. Sending will share the report comment and replies with this account.');
    label.append(verification, explanation);
    form.prepend(label);
  }
  function update() {
    send.disabled = more.disabled || !input.value.trim() || verification?.checked === false;
  }
  form.oninput = update;
  more.onclick = async () => {
    more.disabled = true;
    update();
    status.textContent = 'Loading earlier comments…';
    try {
      const {thread:older} = await request({id, before:thread.nextBefore});
      list.prepend(...older.comments.map(commentRow));
      thread.nextBefore = older.nextBefore;
      more.hidden = !thread.nextBefore;
      status.textContent = '';
    } catch (error) { status.textContent = error.message; }
    finally { more.disabled = false; update(); }
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (send.disabled || !section.isConnected) return;
    const data = {body:input.value.trim()};
    if (verification) data.confirmMemberId = candidate.memberId;
    more.disabled = input.disabled = send.disabled = true;
    if (verification) verification.disabled = true;
    status.textContent = 'Sending…';
    try {
      const result = await request({id}, {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data), signal:AbortSignal.timeout(15000)
      });
      if (!section.isConnected) return;
      thread = result.thread;
      render(thread);
      verification?.parentElement.remove();
      verification = null;
      input.value = '';
      status.textContent = 'Reply sent.';
    } catch (error) {
      status.textContent = error.name === 'TimeoutError' ? 'Could not confirm delivery. Reload the report before sending again.' : error.message;
    } finally {
      more.disabled = input.disabled = false;
      if (verification) verification.disabled = false;
      update();
    }
  };
}

async function myReports(query, options) {
  const request = window.DragonNetwork?.fetch || fetch;
  const response = await request('/api/arena-reports' + (query ? '?' + new URLSearchParams(query) : ''), {
    credentials:'same-origin', cache:'no-store', ...options
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(result.error || 'Could not load your Arena reports.');
  return result;
}

export async function showMyReports(host, id) {
  const status = node('p','Loading…');
  status.setAttribute('role','status');
  host.replaceChildren(status);
  if (id) {
    const back = node('a','All Arena reports');
    back.href = '#arena-reports';
    host.prepend(back);
    let detail;
    try { detail = await myReports({id}); }
    catch (error) { status.textContent = error.message; return; }
    const {report, thread} = detail;
    const comment = node('p', report.comment || 'No comment provided');
    comment.dir = 'auto';
    comment.className = 'report-original';
    const conversation = node('div');
    status.replaceWith(node('h3','Report #' + report.id + issueLabel(report)), timestamp(report.createdAt), comment, conversation);
    if (report.topicId) {
      const link=node('a','View public issue in Game Bugs and Issues');
      link.href='/forums/topic/'+report.topicId;
      conversation.before(link);
    }
    showThread(conversation, id, thread, myReports);
    return;
  }
  const list = node('ul'), more = node('button','Load older reports');
  more.type = 'button';
  more.hidden = true;
  host.prepend(list);
  host.append(more);
  let before;
  async function loadPage() {
    more.disabled = true;
    status.textContent = 'Loading reports…';
    try {
      const {reports, nextBefore} = await myReports(before ? {before} : null);
      for (const report of reports) {
        const row = node('li'), link = node('a');
        link.href = '#arena-reports/' + report.id;
        link.append(node('b', 'Report #' + report.id + issueLabel(report)), timestamp(report.createdAt),
          node('strong', report.comment || 'No comment provided'));
        row.append(link);
        list.append(row);
      }
      before = nextBefore;
      more.textContent = 'Load older reports';
      more.hidden = !before;
      status.textContent = list.childElementCount ? '' : 'Reports you send while signed in will appear here.';
    } catch (error) {
      status.textContent = error.message;
      more.hidden = false;
      more.textContent = 'Try again';
    } finally { more.disabled = false; }
  }
  more.onclick = loadPage;
  await loadPage();
}

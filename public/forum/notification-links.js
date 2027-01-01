// The forum inbox and account settings show the same notifications.
export function notificationLink(notification, esc) {
  const {id, actor, url, topicTitle, followedForum} = notification;
  const title = `<strong>${esc(topicTitle)}</strong>`;
  const anchor = message => `<a data-notification="${id}" href="${esc(url)}">${message}</a>`;
  if (notification.digest === 'daily' || notification.digest === 'weekly') {
    const count = Number(notification.digestCount) || 1;
    const label = notification.digest === 'daily' ? 'Daily digest' : 'Weekly digest';
    const summary = followedForum
      ? `${count} new ${count===1?'topic':'topics'} in <strong>${esc(followedForum)}</strong>`
      : `${count} ${count===1?'reply':'replies'} in ${title}`;
    return anchor(`${label} · ${summary}`);
  }
  if (notification.reason === 'rank') return anchor(`You reached the rank of ${title}!`);
  if (notification.reason === 'reaction') return anchor(`${esc(actor.author)} reacted to your post in ${title}`);
  let message = `mentioned or quoted you in ${title}`; // Older notifications did not record the reason.
  if (notification.reason === 'quote') message = `quoted you in ${title}`;
  else if (notification.reason === 'report-update' || notification.reason === 'report-reply') message = `replied to ${title}`;
  else if (notification.reason === 'topic-follow') message = `replied in ${title}`;
  else if (notification.reason === 'mention') message = `tagged you in ${title}`;
  else if (followedForum) message = `started a new topic in ${esc(followedForum)} · ${title}`;
  return anchor(`${esc(actor.author)} ${message}`);
}

export function bindNotificationLinks(root, markRead, onError) {
  root.querySelectorAll('[data-notification]').forEach(link => {
    link.onclick = async event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      try {
        await markRead(Number(link.dataset.notification));
        window.dispatchEvent(new Event('dragon:alerts'));
        location.href = link.href;
      } catch (error) { onError(error); }
    };
  });
}

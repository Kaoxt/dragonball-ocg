import { ranks, rankProgress } from './ranks.js?v=20270101-ranks';
import { badge } from './rank-badges.js?v=20270101-flat-badges';

function meter({index, current, next, remaining, percent}) {
  const hint = next
    ? `${remaining} ${remaining === 1 ? 'post' : 'posts'} until ${next.name}`
    : 'Highest rank reached';
  return `<span class="rank-heading">
    <span><strong>${current.name}</strong><span>Current rank (${index+1}/${ranks.length})</span></span>
    ${badge(index)}
  </span>
  <span class="rank-track" role="progressbar" aria-label="Rank progress" aria-valuenow="${Math.round(percent)}" aria-valuetext="${hint}">
    <svg aria-hidden="true" width="100%" height="8"><rect width="${percent}%" height="8" rx="4"/></svg>
  </span>
  <span class="rank-hint">${hint}</span>`;
}

export function overview(posts, href) {
  return `<a class="profile-panel profile-rank" href="${href}" title="View rank progress">
    ${meter(rankProgress(posts))}
  </a>`;
}

export function progress(posts, dates, name, timestamp) {
  const progress = rankProgress(posts);
  const earned = ranks.slice(0,progress.index+1);
  const steps = ranks.map(({name,posts:threshold}, index) => {
    const reached = index <= progress.index;
    const date = dates[index];
    const status = reached ? (date ? 'Earned '+timestamp(date,true) : 'Earned') : 'Not yet earned';
    return `<li class="${reached?'earned':'locked'}"${index===progress.index?' aria-current="step"':''}>
      ${badge(index)}
      <span><strong>${name}</strong><span>${status}</span></span>
      <small>${threshold.toLocaleString()} posts</small>
    </li>`;
  }).join('');
  return `<div class="profile-body profile-ranks">
    <section class="profile-panel rank-progress" aria-labelledby="rank-title">
      <h2 id="rank-title" tabindex="-1">Rank Progress</h2>
      <p>${name} has earned ${earned.length} of ${ranks.length} ranks.</p>
      <ol>${steps}</ol>
    </section>
    <div class="rank-summary">
      <div class="profile-panel profile-rank">${meter(progress)}<span class="rank-total">${posts.toLocaleString()} ${posts===1?'post':'posts'}</span></div>
      <section class="profile-panel rank-collection">
        <h2>${earned.length} ${earned.length===1?'Badge':'Badges'} Earned</h2>
        <ul>${earned.map(({name},i)=>`<li>${badge(i)}<span>${name}</span></li>`).join('')}</ul>
      </section>
    </div>
  </div>`;
}

import {allowsTableB, bandsFor, powerBand, tableDamage} from './physical-attack-table.js';

const letters = 'ABCDEFGHIZ';
const decimal = value => value.toLocaleString('en-US');
const formatLabels = {z:'Focused Z', expanded:'Expanded', gt:'Focused GT'};

function powerRanges(bands) {
  const ranges = bands.map((min,i) => i === 0 ? '0' : i === bands.length - 1 ? decimal(min) + '+'
    : decimal(min) + '–' + decimal(bands[i+1] - 1));
  return [...ranges,'Special rating'];
}

const swords = `<svg aria-hidden="true" viewBox="0 0 32 32" fill="currentColor">
  <path d="M2 2l6 1 15 16-4 4L3 8zm15 21 7-7 2 2-2 3 4 4 2-1 1 3-4 4-3-1 1-2-4-4-3 2z"/>
  <path transform="translate(32 0) scale(-1 1)" d="M2 2l6 1 6 7-4 4-7-6zm15 21 7-7 2 2-2 3 4 4 2-1 1 3-4 4-3-1 1-2-4-4-3 2zM17 21l4-4 2 2-4 4z"/>
</svg>`;

function picker(role) {
  return `<label class="at-player at-${role}">
    <span class="at-label">${role}</span>
    <span class="at-value" aria-hidden="true"><b></b><span></span></span>
    <select id="pat-${role}" aria-label="${role} power rating"><option value="" disabled>Unknown rating</option></select>
  </label>`;
}

// The Arena and chapter 6 use the same component. Only the Arena supplies a
// live matchup. Changing the reference never sends a command to the table.
export function setupAttackReference(root, {arena = false} = {}) {
  const bands = [...letters.slice(0,9)];
  const heading = arena ? 'h2' : 'h3';
  root.className = 'attack-lookup';
  root.innerHTML = `
    <div class="at-heading">
      <${heading} id="at-title">${swords}Physical Attack Table</${heading}>
      ${arena ? '<button type="button" class="site-close" aria-label="Close attack table" autofocus></button>' : ''}
    </div>
    <div id="at-formats" role="group" aria-label="Match format">
      ${Object.entries(formatLabels).map(([key,name]) =>
        `<button type="button" data-format="${key}">${name}</button>`).join('')}
    </div>
    <div class="at-main">
      <div id="at-switch" role="group" aria-label="Physical attack table">
        <button type="button" data-table="A">Table A <span>Standard</span></button>
        <button type="button" data-table="B">Table B <span>Majin Buu’s House</span></button>
      </div>
      ${arena ? '<div class="at-match"><span role="status"></span><button type="button" hidden>Use live ratings</button></div>' : ''}
      <div class="at-summary">
        ${picker('attacker')}
        <button id="at-swap" type="button" title="Swap attacker and defender" aria-label="Swap attacker and defender">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h17l-4-4M21 17H4l4 4"/></svg>
        </button>
        ${picker('defender')}
        <div class="at-score" aria-hidden="true"><b></b><span>Base damage<small></small></span></div>
        <output id="pat-result" for="pat-attacker pat-defender" aria-live="polite"></output>
      </div>
      <table class="at-grid">
        <thead><tr><th scope="col" rowspan="2" class="at-rows">Attacker <span>↓</span></th>
          <th class="at-cols" scope="colgroup" colspan="9">Defender <span>→</span></th></tr>
          <tr>${bands.map(letter=>`<th scope="col">${letter}</th>`).join('')}</tr></thead>
        <tbody>${bands.map((letter,a)=>`<tr>
          <th scope="row"><b>${letter}</b><span></span></th>
          ${bands.map((_,d)=>`<td data-atk="${a}" data-def="${d}"></td>`).join('')}
        </tr>`).join('')}</tbody>
      </table>
      <div class="at-special"><b>Z</b><span>If either fighter has a Z rating, base damage is <strong><span class="at-two">2</span> power stages</strong>.</span></div>
    </div>`;

  const find = selector => root.querySelector(selector);
  const attacker = find('#pat-attacker'), defender = find('#pat-defender');
  const toggles = [...root.querySelectorAll('[data-table]')];
  const grid = find('.at-grid');
  const back = find('.at-match button');
  const formats = [...root.querySelectorAll('[data-format]')];
  let format = 'z', table = 'A', live = null, currentBands, ranges;

  function syncChart() {
    find('#at-switch').hidden = !allowsTableB(format);
    for (const button of formats) button.setAttribute('aria-pressed', String(button.dataset.format === format));
    for (const button of toggles) button.setAttribute('aria-pressed', String(button.dataset.table === table));
    const bands = bandsFor(table,format);
    if (bands === currentBands) return;
    currentBands = bands;
    ranges = powerRanges(bands);
    for (const select of [attacker,defender]) {
      select.length = 1;
      ranges.forEach((range,i) => select.add(new Option(letters[i] + ' · ' + range, i)));
    }
    for (const row of grid.tBodies[0].rows) {
      row.querySelector('th span').textContent = ranges[row.sectionRowIndex];
    }
  }

  function showRating(role, index, power) {
    const element = find('.at-' + role);
    element.querySelector('select').value = index ?? '';
    element.querySelector('b').textContent = letters[index] ?? '–';
    element.querySelector('.at-value span').classList.toggle('is-text', index === null || index === 9);
    element.querySelector('.at-value span').textContent =
      Number.isFinite(power) ? decimal(power) : ranges[index] ?? 'Choose rating';
  }

  const matchesLive = (a,d) => live && powerBand(live.attackPower,table,format) === a &&
    powerBand(live.defensePower,table,format) === d;

  function update(a,d) {
    syncChart();
    const usingPowers = matchesLive(a,d);
    if (live) {
      const matchFormat = live.format ?? 'z';
      const preview = matchFormat !== format || live.table !== table || !usingPowers;
      back.hidden = !preview;
      find('.at-match span').textContent = preview
        ? `Preview · Match uses ${formatLabels[matchFormat]}, Table ${live.table}`
        : `${formatLabels[matchFormat]} · Table ${live.table} in play`;
    }
    showRating('attacker', a, usingPowers && live.attackPower);
    showRating('defender', d, usingPowers && live.defensePower);
    const damage = tableDamage(a,d,table,format);
    const special = a === 9 || d === 9;
    const unit = damage === 1 ? 'power stage' : 'power stages';
    find('.at-score b').textContent = damage ?? '–';
    find('.at-score small').textContent = damage == null ? 'Choose ratings' : unit;
    find('#pat-result').textContent = damage == null ? 'Choose both power ratings' :
      `Base damage: ${damage} ${unit}${special ? ' (Z rating)' : ''}`;
    find('.at-special').classList.toggle('is-active',special);
    grid.setAttribute('aria-label', formatLabels[format] + ' · Table ' + table + ' base damage in power stages');
    const highlight = !special && damage != null;
    for (const th of grid.tHead.rows[1].cells) th.classList.toggle('is-column',highlight && th.cellIndex === d);
    for (const row of grid.tBodies[0].rows) {
      const i = row.sectionRowIndex;
      row.classList.toggle('is-row',highlight && i === a);
      for (let j=0; j<9; j++) {
        const cell = row.cells[j+1], selected = highlight && i === a && j === d;
        const value = String(tableDamage(i,j,table,format));
        if (cell.textContent !== value) cell.textContent = value;
        cell.classList.toggle('is-column',highlight && j === d);
        cell.classList.toggle('selected-damage',selected);
        if (selected) cell.setAttribute('aria-current','true');
        else cell.removeAttribute('aria-current');
      }
    }
  }

  const index = select => select.value === '' ? null : Number(select.value);
  const readSelection = () => update(index(attacker),index(defender));
  for (const button of formats) button.addEventListener('click', () => {
    if (live) return showMatch(button.dataset.format);
    format = button.dataset.format;
    if (!allowsTableB(format)) table = 'A';
    readSelection();
  });
  for (const button of toggles) button.addEventListener('click', () => {
    // Reclassify exact live powers. Keep manual lookups on the selected letters.
    const usingPowers = matchesLive(index(attacker),index(defender));
    table = button.dataset.table;
    if (usingPowers) update(powerBand(live.attackPower,table,format),powerBand(live.defensePower,table,format));
    else readSelection();
  });
  for (const select of [attacker,defender]) select.addEventListener('change',readSelection);
  find('#at-swap').addEventListener('click', () => update(index(defender),index(attacker)));
  // The selects give keyboard users the same lookup without 81 extra tab stops.
  grid.addEventListener('click',event=>{
    const cell = event.target.closest('td');
    if (cell) update(Number(cell.dataset.atk),Number(cell.dataset.def));
  });

  function showMatch(selectedFormat) {
    format = selectedFormat;
    table = allowsTableB(format) ? live.table : 'A';
    update(powerBand(live.attackPower,table,format), powerBand(live.defensePower,table,format));
  }
  function follow(match) {
    live = match;
    showMatch(match.format ?? 'z');
  }
  // Start chapter 6 with the Buu Saga rulebook example (E attacking C).
  if (!arena) update(4,2);
  else back.addEventListener('click', () => follow(live));
  return {follow};
}

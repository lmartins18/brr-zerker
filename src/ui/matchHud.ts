// [match] The match on screen: the round clock and target (top centre), the round banner with "3, 2, 1, Fight!",
// and the winner screen with a podium and the full table.
import './match.css';
import { createOverlay } from './overlay';
import { MATCH, clockMs, countdownMs, formatClock, type MatchState, type Standing } from '../sim/match';

const FLAKES = 36;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export class MatchHud {
  /** A new countdown second (3, 2, 1, then 0 for Fight!) or one of the clock's last seconds (negative). */
  onBeep?: (n: number) => void;

  private readonly timer = el('div');
  private readonly round = el('span', 'mt-round');
  private readonly clock = el('span', 'mt-clock');
  private readonly sub = el('span', 'mt-sub');
  private readonly banner = el('div');
  private readonly bannerTitle = el('div', 'mb-title');
  private readonly bannerCount = el('div', 'mb-count');
  private readonly end = createOverlay('match-end', '', false);
  private readonly next = el('div', 'me-next');
  private shownCount = -1;
  private shownClock = -1;
  private bannerTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(parent: HTMLElement) {
    this.timer.id = 'match-timer';
    this.timer.append(this.round, this.clock, this.sub);
    this.banner.id = 'match-banner';
    this.banner.hidden = true;
    this.banner.append(this.bannerTitle, this.bannerCount);
    parent.append(this.timer, this.banner);
    this.end.el.setAttribute('aria-live', 'polite');
  }

  /** Every ~100 ms. `players` is how many are around (for the warmup line). */
  update(state: MatchState, players: number) {
    const live = state.phase === 'live';
    this.timer.dataset.phase = state.phase;
    if (state.phase === 'warmup') {
      this.round.textContent = 'Warmup';
      this.clock.textContent = '';
      this.sub.textContent = players >= MATCH.minPlayers ? 'Get ready…' : 'waiting for players';
    } else {
      this.round.textContent = `Round ${state.round}`;
      this.clock.textContent = formatClock(live ? clockMs(state) : 0);
      this.sub.textContent = `First to ${state.target}`;
    }
    const clock = clockMs(state);
    this.timer.classList.toggle('hurry', live && countdownMs(state) === 0 && clock <= MATCH.hurrySeconds * 1000);

    // "3, 2, 1, Fight!"
    const count = live ? Math.ceil(countdownMs(state) / 1000) : -1;
    if (count !== this.shownCount) {
      if (count > 0) this.showCount(String(count), state);
      else if (count === 0 && this.shownCount > 0) this.showCount('Fight!', state, 900);
      if (count >= 0 && (count > 0 || this.shownCount > 0)) this.onBeep?.(count);
      this.shownCount = count;
    }
    // The last five seconds tick
    const seconds = live && count === 0 ? Math.ceil(clock / 1000) : -1;
    if (seconds !== this.shownClock) {
      if (seconds > 0 && seconds <= 5) this.onBeep?.(-seconds);
      this.shownClock = seconds;
    }
    if (state.phase === 'ended') this.next.textContent = `Next round in ${Math.max(0, Math.ceil(state.remainingMs / 1000))}…`;
  }

  /** The round banner, e.g. for a late joiner landing mid-round. */
  showRound(state: MatchState) {
    this.showCount('', state, 2200);
  }

  private showCount(text: string, state: MatchState, hideAfter = 0) {
    clearTimeout(this.bannerTimer);
    this.banner.hidden = false;
    this.bannerTitle.textContent = `Round ${state.round} · First to ${state.target}`;
    this.bannerCount.textContent = text;
    this.bannerCount.classList.toggle('fight', text === 'Fight!');
    // Restart the pop animation
    this.bannerCount.classList.remove('pop');
    void this.bannerCount.offsetWidth;
    if (text) this.bannerCount.classList.add('pop');
    if (hideAfter) this.bannerTimer = setTimeout(() => (this.banner.hidden = true), hideAfter);
  }

  hideBanner() {
    clearTimeout(this.bannerTimer);
    this.banner.hidden = true;
  }

  /** The winner screen. `rows` are ranked; `selfId` highlights the local player. */
  showEnd(state: MatchState, rows: Standing[], selfId: string) {
    this.hideBanner();
    const winner = rows.find((r) => r.id === state.winner) ?? rows[0];
    const card = el('div', 'ui-panel me-card');
    const reason = state.endsBy === 'time' ? "Time's up!" : `First to ${state.target}!`;
    card.append(el('div', 'ui-label me-reason', `Round ${state.round} · ${reason}`));
    const title = el('h1', 'me-winner', winner ? (winner.id === selfId ? 'You win!' : `${winner.name} wins!`) : 'Match over!');
    card.append(title);

    // Podium: 2nd, 1st, 3rd
    const podium = el('div', 'me-podium');
    for (const place of [1, 0, 2]) {
      const row = rows[place];
      if (!row) continue;
      const step = el('div', `me-step me-step-${place + 1}${row.id === selfId ? ' me' : ''}`);
      step.append(el('div', 'me-step-name', row.name), el('div', 'me-step-score', `${row.freezes} ❄`), el('div', 'me-step-place', String(place + 1)));
      podium.append(step);
    }
    card.append(podium);

    const table = el('table', 'me-table');
    const head = el('tr');
    for (const h of ['', 'Player', 'Freezes', 'Frozen']) head.append(el('th', '', h));
    table.append(head);
    rows.forEach((row, i) => {
      const tr = el('tr', row.id === selfId ? 'me' : '');
      tr.append(el('td', '', String(i + 1)), el('td', '', row.id === selfId ? `${row.name} (you)` : row.name));
      tr.append(el('td', '', String(row.freezes)), el('td', '', String(row.frozen)));
      table.append(tr);
    });
    card.append(table, this.next);
    this.next.textContent = `Next round in ${Math.ceil(state.remainingMs / 1000)}…`;

    const burst = el('div', 'me-burst');
    for (let i = 0; i < FLAKES; i++) {
      const flake = el('span', i % 3 ? 'me-flake' : 'me-flake me-confetti', i % 3 ? '❄' : '');
      const angle = (i / FLAKES) * Math.PI * 2 + Math.random() * 0.4;
      const dist = 30 + Math.random() * 45;
      flake.style.setProperty('--dx', `${Math.cos(angle) * dist}vmin`);
      flake.style.setProperty('--dy', `${Math.sin(angle) * dist * 0.8 - 10}vmin`);
      flake.style.setProperty('--r', `${Math.round(Math.random() * 720 - 360)}deg`);
      flake.style.setProperty('--d', `${(Math.random() * 0.25).toFixed(2)}s`);
      flake.style.setProperty('--h', String(Math.round(Math.random() * 360)));
      burst.append(flake);
    }
    this.end.el.replaceChildren(burst, card);
    this.end.show();
  }

  hideEnd() {
    if (this.end.visible) this.end.hide();
  }
}

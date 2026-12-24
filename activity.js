// Keep only per-page totals. No pointer paths, selections, or clipboard data.
(() => {
  const canvas = document.getElementById('heatmap');
  const ctx = canvas.getContext('2d');
  const columns = 32;
  const rows = 16;
  const cells = new Uint16Array(columns * rows);
  const palette = ['#20313f', '#256477', '#2b9baa', '#4dd0e1', '#9ce7be', '#ffda80', '#ff985e'];
  let lit = 0;

  function drawCell(index) {
    const level = Math.ceil(Math.log2(cells[index] + 1));
    ctx.fillStyle = palette[Math.min(level, palette.length - 1)];
    ctx.fillRect((index % columns) * 12, Math.floor(index / columns) * 12, 10, 10);
  }

  function recordMovement({ clientX, clientY }) {
    const col = Math.floor(clientX / innerWidth * columns);
    const row = Math.floor(clientY / innerHeight * rows);
    if (col < 0 || col >= columns || row < 0 || row >= rows || document.hidden) return;
    const index = row * columns + col;
    if (!cells[index]) {
      lit++;
      setValue('heatmap-note', `${lit} of ${cells.length} areas visited. Warmer colors show more movement.`);
    }
    if (cells[index] < 32) {
      cells[index]++;
      drawCell(index);
    }
  }

  if (ctx) {
    document.addEventListener('pointermove', event => {
      if (event.pointerType !== 'touch') recordMovement(event);
    });
    document.addEventListener('touchmove', event => {
      if (event.touches.length) recordMovement(event.touches[0]);
    }, { passive: true });
  } else {
    setValue('heatmap-note', 'This browser does not support the heatmap.');
  }

  const visible = new Set();
  const durations = new Map();
  let started, lastTick, clicks, copies, hidden, depth;

  function reset() {
    started = performance.now();
    lastTick = document.hidden ? null : started;
    clicks = copies = hidden = depth = lit = 0;
    durations.clear();
    setValue('click-count', 0);
    setValue('copy-count', 0);
    setValue('hidden-count', 0);
    setValue('scroll-depth', '0%');
    setValue('elapsed', '0:00');
    if (ctx) {
      cells.fill(0);
      cells.forEach((_, index) => drawCell(index));
      setValue('heatmap-note', 'Move your pointer or swipe to light up areas of the window.');
    }
    if ('IntersectionObserver' in window) setValue('longest-section', 'Measuring…');
  }

  // Multiple sections can be on screen at once. Pause their clocks together.
  function accrue() {
    const now = performance.now();
    if (lastTick !== null) {
      for (const section of visible) {
        durations.set(section, (durations.get(section) || 0) + now - lastTick);
      }
    }
    lastTick = document.hidden ? null : now;
  }

  function time(ms) {
    const seconds = Math.floor(ms / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }

  function updateTime() {
    if (document.hidden) return;
    accrue();
    setValue('elapsed', time(performance.now() - started));
    let longest = 0;
    let leader;
    for (const [section, duration] of durations) {
      if (duration > longest) {
        leader = section;
        longest = duration;
      }
    }
    if (leader) setValue('longest-section', `${leader.querySelector('h2').textContent} · ${time(longest)}`);
  }

  function updateScroll() {
    const range = document.documentElement.scrollHeight - innerHeight;
    if (range <= 0 || document.hidden) return;
    const percent = Math.min(100, Math.round(scrollY / range * 100));
    if (percent > depth) {
      depth = percent;
      setValue('scroll-depth', `${depth}%`);
    }
  }

  reset();
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      accrue();
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
      }
    });
    document.querySelectorAll('main section').forEach(section => observer.observe(section));
  } else {
    setValue('longest-section', 'Unavailable');
  }

  document.addEventListener('click', () => setValue('click-count', ++clicks), true);
  document.addEventListener('copy', () => setValue('copy-count', ++copies), true);
  document.addEventListener('visibilitychange', () => {
    accrue();
    if (document.hidden) setValue('hidden-count', ++hidden);
    else updateTime();
  });
  window.addEventListener('scroll', updateScroll, { passive: true });
  window.addEventListener('pageshow', event => {
    if (event.persisted) reset();
    updateScroll();
  });
  setInterval(updateTime, 1000);
})();

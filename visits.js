// The cookie and local storage are deliberately independent.
const loadVisitData = () => {
  const countLabel = n => `${n} visit${n === 1 ? '' : 's'}`;
  try {
    const previous = Number(localStorage.getItem('whoami:visits'));
    const count = Number.isSafeInteger(previous) && previous > 0 ? previous + 1 : 1;
    localStorage.setItem('whoami:visits', String(count));
    setValue('local-count', countLabel(count));
  } catch {
    setValue('local-count', 'Local storage unavailable');
  }

  const reset = document.getElementById('reset-cookie');
  const read = () => document.cookie.split('; ').find(pair => pair.startsWith('whoami_visit='));
  const write = (value, seconds) => {
    document.cookie = `whoami_visit=${value}; path=/; max-age=${seconds}; samesite=Lax`;
  };
  try {
    const cookie = read();
    let previous;
    if (cookie) {
      try {
        previous = JSON.parse(decodeURIComponent(cookie.split('=')[1]));
      } catch { /* Replace a malformed cookie on this visit. */ }
    }
    const count = Number.isSafeInteger(previous?.count) ? previous.count + 1 : 1;
    const value = encodeURIComponent(JSON.stringify({ count, last: new Date().toISOString() }));
    write(value, 365 * 24 * 60 * 60);
    if (read() !== `whoami_visit=${value}`) throw new Error('Cookie blocked');
    setValue('visit-count', countLabel(count));
    setValue('last-visit', previous?.last
      ? `Previous visit: ${new Date(previous.last).toLocaleString()}`
      : 'No previous visit cookie found.');
    reset.disabled = false;
  } catch {
    setValue('visit-count', 'Cookie unavailable');
  }
  reset.addEventListener('click', () => {
    try {
      write('', 0);
      if (read()) throw new Error('Cookie still present');
      location.reload();
    } catch {
      setValue('last-visit', 'Could not clear the visit cookie.');
    }
  });
};

const setupTabs = () => {
  const showHistory = () => setValue('history-length',
    `${history.length} ${history.length === 1 ? 'entry' : 'entries'}`);
  showHistory();
  for (const event of ['pageshow', 'popstate', 'hashchange']) {
    window.addEventListener(event, showHistory);
  }

  // Only announce the presence of this document. No activity or visit data travels between tabs.
  const id = Math.random().toString(36).slice(2);
  const peers = new Map();
  let channel, timer;
  const announce = type => channel.postMessage({ id, type });
  const render = () => {
    const text = `${peers.size} responding`;
    if (document.getElementById('other-tabs').textContent !== text) setValue('other-tabs', text);
  };
  const connect = () => {
    try {
      channel = new BroadcastChannel('whoami:tabs');
    } catch {
      setValue('other-tabs', 'Tab discovery unavailable');
      return;
    }
    channel.onmessage = ({ data }) => {
      if (typeof data?.id !== 'string' || data.id === id) return;
      if (data.type === 'bye') peers.delete(data.id);
      else if (data.type === 'hello' || data.type === 'present') {
        peers.set(data.id, Date.now());
        if (data.type === 'hello') announce('present');
      }
      render();
    };
    render();
    announce('hello');
    timer = setInterval(() => {
      // A closed tab can disappear without pagehide. Ask for replies from the
      // visible tab so background timer throttling doesn't skew the count.
      if (document.hidden || !peers.size) return;
      for (const [peer, time] of peers) {
        if (Date.now() - time > 3500) peers.delete(peer);
      }
      announce('hello');
      render();
    }, 1500);
  };

  connect();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && channel) announce('hello');
  });
  window.addEventListener('pagehide', () => {
    if (!channel) return;
    clearInterval(timer);
    announce('bye');
    channel.close();
    channel = null;
    peers.clear();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) connect();
  });
};

const signalAvailable = value => value && !['blocked', 'unsupported', 'none', 'timeout'].includes(value);

const compareVisits = async (inputs, combined, extras) => {
  const labels = {
    combined: 'Combined fingerprint', canvas: 'Canvas', webgl: 'WebGL', audio: 'Audio',
    fonts: 'Fonts', voices: 'Voices', plugins: 'Plugins', screen: 'Screen', ua: 'User agent',
    ip: 'IP address', viewport: 'Window size', ratio: 'Pixel ratio', scheme: 'Color scheme',
  };
  const current = { combined };
  // Most fingerprint inputs are already hashes. Never persist raw lists or addresses.
  for (const [key, value] of Object.entries(inputs)) {
    if (!signalAvailable(value)) continue;
    current[key] = key === 'voices' || key === 'plugins' ? await sha256(value) : value;
  }
  for (const [key, value] of Object.entries(extras)) {
    if (value) current[key] = await sha256(String(value));
  }

  let previous;
  try {
    const saved = localStorage.getItem('whoami:comparison');
    if (saved) {
      try {
        previous = JSON.parse(saved);
      } catch { /* A damaged snapshot can be replaced. */ }
    } else {
      // Upgrade the original three-signal comparison.
      const legacy = {};
      for (const key of ['canvas', 'webgl', 'audio']) {
        const value = localStorage.getItem(`whoami:prev:${key}`);
        if (value) legacy[key] = value;
      }
      if (Object.keys(legacy).length) previous = legacy;
    }
    localStorage.setItem('whoami:comparison', JSON.stringify(current));
    if (!saved && previous) {
      for (const key of Object.keys(previous)) localStorage.removeItem(`whoami:prev:${key}`);
    }
  } catch {
    setValue('fp-stability', 'Local storage unavailable. Cannot compare visits.');
    setValue('changes', 'No comparison saved. This page needs local storage to check for changes.');
    return;
  }

  if (!previous || typeof previous !== 'object') {
    setValue('fp-stability', 'First visit. Reload to compare signals.');
    setValue('changes', 'Saved this visit as your starting point.');
    return;
  }

  const groups = { changed: [], unchanged: [], added: [], lost: [], unavailable: [] };
  for (const key of Object.keys(labels)) {
    if (previous[key] && current[key]) {
      groups[current[key] === previous[key] ? 'unchanged' : 'changed'].push(key);
    } else if (current[key]) groups.added.push(key);
    else if (previous[key]) groups.lost.push(key);
    else groups.unavailable.push(key);
  }

  const inputCount = keys => keys.filter(key => key in inputs).length;
  const same = inputCount(groups.unchanged);
  const comparable = same + inputCount(groups.changed);
  setValue('fp-stability', comparable
    ? `${same} of ${comparable} comparable fingerprint signals match the stored previous values.`
    : 'No comparable fingerprint signals.');

  const titles = {
    changed: 'Changed', unchanged: 'Unchanged', added: 'Newly available',
    lost: 'No longer available', unavailable: 'Unavailable',
  };
  const container = document.getElementById('changes');
  container.replaceChildren();
  for (const [status, keys] of Object.entries(groups)) {
    if (!keys.length) continue;
    const row = document.createElement('div');
    row.className = `change-group ${status}`;
    const title = document.createElement('strong');
    title.textContent = titles[status];
    const items = document.createElement('div');
    for (const key of keys) {
      const item = document.createElement('span');
      item.textContent = labels[key];
      items.append(item);
    }
    row.append(title, items);
    container.append(row);
  }
};

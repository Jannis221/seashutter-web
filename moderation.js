// Entscheidungsseite zu den Mails der Edge Function report-mail.
// Das Token steht hinter dem # und geht nur an die eigene Funktion.
'use strict';

const api = 'https://pssppnqywufumjajotnp.supabase.co/functions/v1/report-mail';
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.hash.slice(1));
const token = params.get('t') || '';
let data;
let edited = false;

/** Element mit Text. Texte von Mitgliedern landen nie als HTML in der Seite. */
function el(tag, text, className) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (className) e.className = className;
  return e;
}

async function ask(body) {
  const r = await fetch(api, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, ...body }),
    referrerPolicy: 'no-referrer',
    credentials: 'omit',
  });
  return r.json();
}

function finish(title, message) {
  $('title').textContent = title;
  $('message').textContent = message;
  $('message').hidden = false;
  $('case').replaceChildren();
  $('case').hidden = $('form').hidden = $('retry').hidden = true;
  $('title').focus();
}

const outcome = {
  kept: 'Der Inhalt ist sichtbar.',
  warned: 'Der Inhalt ist sichtbar, das Mitglied hat eine Verwarnung bekommen.',
  removed: 'Der Inhalt wurde entfernt.',
};

/** Alle Antworten außer „offen“. */
function end(r) {
  const removed = data && data.table === 'profile_reports' ? 'Der Eingriff ins Profil ist erledigt.' : outcome.removed;
  const text = r.decision === 'removed' ? removed : outcome[r.decision] || '';
  if (r.state === 'done') {
    finish('Erledigt', [
      text,
      r.banned ? 'Das Konto ist gesperrt.' : '',
      'Wer gemeldet hat, bekommt eine Mitteilung in der App. Die Mail kannst du jetzt löschen.',
      r.cleaned === false ? 'Die Bilddateien ließen sich nicht löschen. Bitte sag Claude Bescheid.' : '',
    ].filter(Boolean).join(' '));
  } else if (r.state === 'decided') {
    finish('Schon entschieden', text);
  } else if (r.state === 'gone') {
    finish('Nicht mehr da', 'Der gemeldete Inhalt wurde inzwischen gelöscht. Du musst nichts mehr tun.');
  } else if (r.state === 'expired') {
    finish('Link abgelaufen', 'Der Link aus der Mail gilt 30 Tage. Entscheiden kannst du weiterhin in der App unter Community → Moderation.');
  } else if (r.state === 'invalid') {
    finish('Link ungültig', 'Bitte öffne den Link direkt aus der Mail.');
  } else {
    return false;
  }
  return true;
}

function pictures(list) {
  const box = el('div', undefined, 'pictures');
  list.forEach((p, i) => {
    let m;
    if (p.video) {
      m = el('video');
      m.controls = true;
      m.preload = 'none';
      if (p.preview) m.poster = p.preview;
      m.setAttribute('aria-label', `Video ${i + 1}`);
    } else {
      m = el('img');
      m.alt = `Bild ${i + 1}`;
    }
    m.src = p.url;
    box.append(m);
  });
  return box;
}

function showCase() {
  $('title').textContent = `${data.thing} gemeldet`;
  $('message').hidden = $('retry').hidden = true;
  for (const s of data.sections) {
    const box = el('section');
    box.append(el('h2', s.title));
    const dl = el('dl');
    for (const [k, v] of s.rows) dl.append(el('dt', k), el('dd', v));
    box.append(dl);
    for (const [k, v] of s.quotes) box.append(el('p', k, 'quote'), el('blockquote', v));
    if (s.pictures.length && data.sensitive) {
      const b = el('button', s.pictures.length > 1 ? `${s.pictures.length} Bilder zeigen` : 'Bild zeigen');
      b.type = 'button';
      b.addEventListener('click', () => b.replaceWith(pictures(s.pictures)));
      box.append(b);
    } else if (s.pictures.length) {
      box.append(pictures(s.pictures));
    }
    $('case').append(box);
  }
  $('case').hidden = false;
}

function choice(type, name, value, label, checked) {
  const l = el('label', undefined, 'choice');
  const i = el('input');
  i.type = type;
  i.name = name;
  i.value = value;
  i.checked = checked;
  l.append(i, label);
  return l;
}

const decision = () => document.querySelector('input[name=decision]:checked')?.value;
// Zur Begründung gehört auch die Sperre (DSA Art. 17), wie in der App.
const banLine = 'Dein Konto ist deshalb bis auf Weiteres für neue Beiträge und Kommentare gesperrt.';
function withBan(text, ban) {
  const rest = text.replaceAll(banLine, '').trim();
  return ban ? `${rest} ${banLine}`.trim() : rest;
}
const extra = (id) => document.querySelector(`input[name=extra][value=${id}]`)?.checked === true;

function showForm() {
  const profile = data.table === 'profile_reports';
  const labels = Object.fromEntries(data.actions.map((a) => [a.id, a.label]));
  const wanted = Object.hasOwn(labels, params.get('a') || '') ? params.get('a') : '';
  const cut = profile ? 'avatar' in labels || 'bio' in labels || 'ban' in labels : true;
  const first = ['removed', 'avatar', 'bio', 'ban'].includes(wanted) ? 'removed' : wanted;
  $('choices').append(
    choice('radio', 'decision', 'kept', labels.kept, first === 'kept'),
    choice('radio', 'decision', 'warned', labels.warned, first === 'warned'),
  );
  if (cut) $('choices').append(choice('radio', 'decision', 'removed', profile ? 'Eingreifen' : labels.removed, first === 'removed'));
  for (const id of ['avatar', 'bio', 'ban']) {
    if (!(id in labels)) continue;
    const label = id === 'ban' ? 'Konto sperren (keine neuen Beiträge und Kommentare)' : labels[id];
    $('extras').append(choice('checkbox', 'extra', id, label, wanted === id));
  }
  $('form').addEventListener('change', update);
  $('statement').addEventListener('input', () => { edited = true; });
  $('form').addEventListener('submit', submit);
  $('form').hidden = false;
  update();
  // Aus der Mail schon entschieden: gleich zur Bestätigung, der Inhalt steht darüber.
  if (wanted) $('form').scrollIntoView();
}

function update() {
  const d = decision();
  $('extras').hidden = d !== 'removed' || !$('extras').childElementCount;
  $('reasoning').hidden = !d || d === 'kept';
  if (!edited && d && d !== 'kept') $('statement').value = data.statements[d];
  if (d && d !== 'kept') {
    const text = withBan($('statement').value, d === 'removed' && extra('ban'));
    if (text !== $('statement').value.trim()) $('statement').value = text;
  }
  // Von der Bildprüfung zurückgehalten: Auch „Verwarnen“ gibt den Beitrag frei.
  const held = data.table === 'reports' && data.actions.some((a) => a.id === 'kept' && a.label === 'Freigeben');
  const visible = held ? 'Der Beitrag ist noch ausgeblendet und wird damit für andere sichtbar.' : 'Der Inhalt bleibt sichtbar.';
  $('effect').textContent = {
    kept: `${visible} Das Mitglied erfährt nichts von der Meldung.`,
    warned: `${visible} Das Mitglied bekommt deine Begründung als Verwarnung.`,
    removed: 'Das lässt sich nicht rückgängig machen. Das Mitglied bekommt deine Begründung.',
  }[d] || '';
  $('submit').className = d === 'removed' ? 'danger' : '';
  $('problem').textContent = '';
}

async function submit(event) {
  event.preventDefault();
  const d = decision();
  const problem = !d
    ? 'Bitte wähle eine Entscheidung.'
    : d !== 'kept' && $('statement').value.trim().length < 3
    ? 'Bitte schreib eine kurze Begründung.'
    : d === 'removed' && data.table === 'profile_reports' && !extra('avatar') && !extra('bio') && !extra('ban')
    ? 'Bitte wähle aus, was entfernt oder gesperrt werden soll.'
    : '';
  $('problem').textContent = problem;
  if (problem) return;
  $('submit').disabled = true;
  try {
    const r = await ask({ decision: d, statement: $('statement').value, avatar: extra('avatar'), bio: extra('bio'), ban: extra('ban') });
    if (end(r)) return;
    throw new Error(r.state);
  } catch {
    $('problem').textContent = 'Das hat nicht geklappt. Bitte prüfe die Verbindung und versuch es noch einmal.';
  }
  $('submit').disabled = false;
}

async function load() {
  $('retry').hidden = true;
  $('message').textContent = 'Wird geladen …';
  try {
    const r = await ask({});
    if (end(r)) return;
    if (r.state !== 'open') throw new Error(r.state);
    data = r;
  } catch {
    $('message').textContent = 'Die Meldung ließ sich nicht laden. Bitte prüfe die Verbindung.';
    $('retry').hidden = false;
    return;
  }
  showCase();
  showForm();
}

$('retry').addEventListener('click', load);
// Andere Mail im selben Tab geöffnet: Nur der Teil hinter dem # ändert sich.
addEventListener('hashchange', () => location.reload());
if (token) load();
else end({ state: 'invalid' });

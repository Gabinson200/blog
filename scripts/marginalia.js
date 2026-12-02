/*
 * marginalia.js
 *
 * Talmud-style commentary for articles marked "commentary": true in
 * articles.json (or `commentary: true` in their front matter): the article
 * is a justified block in the centre, and visitors' notes run around it as
 * continuous commentary, the way Rashi and Tosafot surround the Gemara.
 *
 *   Wide screens   the commentary on each paragraph is one justified block of
 *                  text in the left or right margin, opening with the
 *                  paragraph's first words in bold (its "catchword"). Long
 *                  commentary is clamped; click it to zoom it to full size.
 *                  When the margins outgrow the article, the rest of the
 *                  commentary wraps underneath it across the full page
 *                  width. "Hide margins" folds it all into the inline view.
 *   Narrow screens each paragraph with notes gets a "3 notes" toggle that
 *   (or margins    opens them underneath it.
 *   hidden)
 *
 * Hover or tap a paragraph and press its "+" to write a note. Notes are
 * stored by the Worker in worker/index.js (/api/notes). Where that API is
 * not available (GitHub Pages, a plain local server) the bar links to the
 * same article on NOTES_SITE instead.
 *
 * Notes are tied to a fingerprint of their paragraph's text (computed in
 * article.js). If a paragraph is rewritten its notes move to "Notes on
 * earlier versions" at the end, with the start of the paragraph they were
 * written beside.
 *
 * To delete notes, run this once in the browser console on the site:
 *   localStorage.setItem('marginaliaAdminKey', '<your ADMIN_KEY>')
 */
(() => {
  const API = 'api/notes';
  // The copy of the site that runs the notes API (Cloudflare).
  const NOTES_SITE = 'https://blog.gabinson200.workers.dev';
  const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  const WIDE = window.matchMedia('(min-width: 1120px)');
  const CAN_HOVER = window.matchMedia('(hover: hover)');
  const MAX_BODY = 1000;
  const MAX_NAME = 40;
  const GROUP_GAP = 10;   // px between commentary blocks in one margin
  const SPILL_SLACK = 24; // px a margin may run past the end of the article

  const state = {
    slug: null,
    content: null,
    article: null,
    blocks: [],          // [{ node, fp, text }] in document order
    byFp: new Map(),     // fp -> first block with that fingerprint
    enabled: false,
    available: false,    // the notes API answered
    loading: false,
    notes: [],
    siteKey: null,
    marginsOn: readPref('marginaliaMargins') !== 'off',
    mode: null,          // 'margin' | 'inline'
    openGroups: new Set(),   // fp: commentary zoomed / inline panel open
    composing: null,         // fp the compose form is open for
    focusCompose: false,
    draft: { name: readPref('marginaliaName') || '', body: '' },
    activeBlock: null,       // block the "+" button is beside
    ui: null
  };

  document.addEventListener('article:rendered', event => {
    const { slug, content, blocks, commentary } = event.detail;
    if (!commentary) return;

    const firstRender = !state.enabled || state.slug !== slug;
    state.slug = slug;
    state.content = content;
    state.article = content.closest('article') || content.parentElement;
    state.blocks = blocks.filter(b => b.node.isConnected);
    state.byFp = new Map();
    state.blocks.forEach(b => { if (!state.byFp.has(b.fp)) state.byFp.set(b.fp, b); });
    state.enabled = true;

    if (firstRender) {
      setUp();
      load();
    }
    render();
  });

  // ------------------------------------------------------------
  // Data
  // ------------------------------------------------------------

  async function load() {
    state.loading = true;
    renderBar();
    try {
      const response = await fetch(`${API}?article=${encodeURIComponent(state.slug)}`, {
        headers: { Accept: 'application/json' }
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      state.notes = Array.isArray(data.notes) ? data.notes : [];
      state.siteKey = data.siteKey || null;
      state.available = true;
    } catch (error) {
      console.info('[marginalia] Notes unavailable here:', error.message);
      state.available = false;
    }
    state.loading = false;
    render();
  }

  async function post(form) {
    const fp = state.composing;
    const block = state.byFp.get(fp);
    const error = form.querySelector('.mg-error');
    const submit = form.querySelector('[type="submit"]');
    const body = state.draft.body.trim();

    if (!body) { error.textContent = 'Write something first.'; return; }
    error.textContent = '';
    submit.disabled = true;
    submit.textContent = 'Posting…';

    try {
      const token = await turnstileToken(form);
      const response = await fetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          article: state.slug,
          block: fp,
          excerpt: block ? plainText(block).slice(0, 117) : '',
          name: state.draft.name.trim(),
          body,
          token
        })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `The note could not be saved (${response.status}).`);

      state.notes.push(data.note);
      state.draft.body = '';
      state.composing = null;
      render();
      flash(data.note.id);
    } catch (err) {
      error.textContent = err.message;
      submit.disabled = false;
      submit.textContent = 'Post';
      resetTurnstile(form);
    }
  }

  async function remove(note) {
    const key = readPref('marginaliaAdminKey');
    if (!key || !window.confirm('Delete this note?')) return;
    const response = await fetch(`${API}/${note.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${key}` }
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      window.alert(data.error || `Could not delete (${response.status}).`);
      return;
    }
    state.notes = state.notes.filter(n => n.id !== note.id);
    render();
  }

  // ------------------------------------------------------------
  // Scaffold: bar above the article, overlay layer, "+" button,
  // the band below the article that overflowing commentary wraps into
  // ------------------------------------------------------------

  function setUp() {
    document.body.classList.add('commentary');
    state.ui?.bar.remove();
    state.ui?.layer.remove();
    state.ui?.tail.remove();
    state.ui?.orphans.remove();

    const bar = el('div', 'mg-bar');
    const layer = el('div', 'mg-layer');
    const tail = el('section', 'mg-tail');
    tail.setAttribute('aria-label', 'More commentary');
    tail.hidden = true;
    const orphans = el('section', 'mg-orphans');
    const adder = el('button', 'mg-add');
    adder.type = 'button';
    adder.textContent = '+';
    adder.title = 'Write in the margin';
    adder.setAttribute('aria-label', 'Write a note about this paragraph');
    adder.addEventListener('click', () => {
      const fp = fpOf(state.activeBlock);
      if (fp) openCompose(fp);
    });
    layer.append(adder);

    const meta = state.article.querySelector('.article-meta');
    if (meta) meta.after(bar);
    else state.content.before(bar);
    state.article.append(layer);
    state.content.after(tail);
    tail.after(orphans);
    state.ui = { bar, layer, tail, orphans, adder, groups: [] };

    // Show the "+" beside whichever paragraph is hovered or tapped. It stays
    // put while the mouse crosses the gaps between paragraphs, and for a
    // moment after leaving the article, so it can be reached and clicked.
    let hideTimer = 0;
    const keepAdder = () => clearTimeout(hideTimer);
    state.content.addEventListener('pointerover', event => {
      if (event.pointerType !== 'mouse') return;
      const node = blockFrom(event.target);
      if (node) {
        keepAdder();
        if (node !== state.activeBlock) setActiveBlock(node);
      }
    });
    state.content.addEventListener('click', event => {
      if (event.target.closest('a, button, input, textarea, iframe, [data-marginalia]')) return;
      setActiveBlock(blockFrom(event.target));
    });
    state.article.addEventListener('pointerenter', keepAdder);
    state.article.addEventListener('pointerleave', event => {
      if (event.pointerType !== 'mouse') return;
      keepAdder();
      hideTimer = setTimeout(() => setActiveBlock(null), 700);
    });
    adder.addEventListener('pointerenter', keepAdder);

    // Keep the commentary beside its paragraphs as the layout changes
    // (images, MathJax, widgets resizing, window resizes).
    let frame = 0;
    const relayout = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (currentMode() !== state.mode) render();
        else layout();
      });
    };
    new ResizeObserver(relayout).observe(state.content);
    window.addEventListener('resize', relayout);
    WIDE.addEventListener?.('change', relayout);
  }

  function setActiveBlock(node) {
    state.activeBlock = state.available && node ? node : null;
    positionAdder();
  }

  /** The top-level article block containing `target`, if it takes notes. */
  function blockFrom(target) {
    let node = target instanceof Element ? target : target?.parentElement;
    while (node && node.parentElement !== state.content) node = node.parentElement;
    return node && fpOf(node) ? node : null;
  }

  function fpOf(node) {
    return node ? state.blocks.find(b => b.node === node)?.fp || null : null;
  }

  // ------------------------------------------------------------
  // Rendering
  // ------------------------------------------------------------

  function currentMode() {
    return WIDE.matches && state.marginsOn ? 'margin' : 'inline';
  }

  function render() {
    if (!state.enabled || !state.ui) return;
    state.mode = currentMode();
    document.body.classList.toggle('mg-margins', state.mode === 'margin');

    // Clear what the last render added.
    state.content.querySelectorAll(':scope > [data-marginalia]').forEach(n => n.remove());
    state.ui.groups.forEach(g => g.el.remove());
    state.ui.groups = [];
    state.ui.tail.hidden = true;
    state.blocks.forEach(b => b.node.classList.remove('mg-target'));

    const byBlock = new Map();
    const orphans = [];
    for (const note of state.notes) {
      if (state.byFp.has(note.block)) {
        if (!byBlock.has(note.block)) byBlock.set(note.block, []);
        byBlock.get(note.block).push(note);
      } else {
        orphans.push(note);
      }
    }

    for (const block of state.blocks) {
      const { node, fp } = block;
      if (state.byFp.get(fp) !== block) continue; // duplicate paragraph text
      const notes = byBlock.get(fp) || [];
      if (!notes.length && state.composing !== fp) continue;

      if (state.mode === 'margin') {
        const group = marginGroup(block, notes);
        state.ui.layer.append(group);
        state.ui.groups.push({ el: group, node, fp });
        group.addEventListener('pointerenter', () => node.classList.add('mg-target'));
        group.addEventListener('pointerleave', () => node.classList.remove('mg-target'));
      } else {
        node.after(inlineGroup(block, notes));
      }
    }

    renderBar();
    renderOrphans(orphans);
    layout();

    const textarea = document.querySelector('.mg-compose textarea');
    if (textarea && state.focusCompose) {
      state.focusCompose = false;
      textarea.focus({ preventScroll: true });
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    }
  }

  function renderBar() {
    const bar = state.ui?.bar;
    if (!bar) return;
    bar.textContent = '';

    const label = el('span', 'mg-bar-label');
    const count = state.notes.length;

    if (state.loading) {
      label.textContent = 'Loading the margins…';
      bar.append(label);
      return;
    }

    if (!state.available) {
      const elsewhere = new URL(`article.html${location.search}${location.hash}`, NOTES_SITE + '/');
      if (location.origin !== NOTES_SITE) {
        label.textContent = 'Readers write notes in the margins of this article. ';
        const link = el('a', 'mg-bar-link');
        link.href = elsewhere.href;
        link.textContent = 'Read it with its margin notes →';
        bar.append(label, link);
      } else {
        label.textContent = 'The margin notes could not be loaded right now.';
        bar.append(label);
      }
      return;
    }

    label.textContent = count
      ? `${count} ${count === 1 ? 'note' : 'notes'} in the margins.`
      : 'The margins are empty.';
    const hint = el('span', 'mg-bar-hint');
    hint.textContent = CAN_HOVER.matches
      ? 'Hover a paragraph and press + to add yours.'
      : 'Tap a paragraph and press + to add yours.';
    bar.append(label, hint);

    if (WIDE.matches) {
      const toggle = el('button', 'mg-bar-toggle');
      toggle.type = 'button';
      toggle.textContent = state.marginsOn ? 'Hide margins' : 'Show margins';
      toggle.setAttribute('aria-pressed', String(state.marginsOn));
      toggle.addEventListener('click', () => {
        state.marginsOn = !state.marginsOn;
        writePref('marginaliaMargins', state.marginsOn ? 'on' : 'off');
        render();
      });
      bar.append(toggle);
    }
  }

  /** Commentary on one paragraph, set as a block in the margin. */
  function marginGroup(block, notes) {
    const { fp } = block;
    const group = el('section', 'mg-group');
    group.dataset.fp = fp;

    if (notes.length) {
      const flow = noteFlow(notes, fp, catchword(block));
      const open = state.openGroups.has(fp);
      group.classList.toggle('mg-open', open);
      flow.tabIndex = 0;
      flow.setAttribute('role', 'button');
      flow.setAttribute('aria-expanded', String(open));
      flow.setAttribute('aria-label', `Commentary on “${catchword(block)}”: ${notes.length} ${notes.length === 1 ? 'note' : 'notes'}. Press to zoom.`);
      const toggle = () => {
        if (group.parentElement === state.ui.tail) return; // already shown in full
        const now = !state.openGroups.has(fp);
        if (now) state.openGroups.add(fp);
        else state.openGroups.delete(fp);
        group.classList.toggle('mg-open', now);
        flow.setAttribute('aria-expanded', String(now));
      };
      flow.addEventListener('click', event => {
        if (event.target.closest('button, a') || window.getSelection()?.toString()) return;
        toggle();
      });
      flow.addEventListener('keydown', event => {
        if (event.target !== flow) return;
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggle(); }
      });
      group.append(flow);
    }

    if (state.composing === fp) group.append(composeForm());
    return group;
  }

  function inlineGroup(block, notes) {
    const { fp } = block;
    const wrap = el('div', 'mg-inline');
    wrap.dataset.marginalia = '';
    const open = state.openGroups.has(fp) || state.composing === fp;

    if (notes.length) {
      const toggle = el('button', 'mg-toggle');
      toggle.type = 'button';
      toggle.textContent = `${notes.length} ${notes.length === 1 ? 'note' : 'notes'}`;
      toggle.setAttribute('aria-expanded', String(open));
      toggle.addEventListener('click', () => {
        if (state.openGroups.has(fp)) state.openGroups.delete(fp);
        else state.openGroups.add(fp);
        if (state.composing === fp) state.composing = null;
        render();
      });
      wrap.append(toggle);
    }

    if (open) {
      const panel = el('div', 'mg-panel');
      if (notes.length) panel.append(noteFlow(notes, fp, null));
      if (state.composing === fp) panel.append(composeForm());
      wrap.append(panel);
    }
    return wrap;
  }

  /**
   * The notes on one paragraph as a single run of text: the catchword in
   * bold, then each note led by its writer's name, divided by fleurons.
   */
  function noteFlow(notes, fp, catchText) {
    const flow = el('p', 'mg-flow');
    if (catchText) {
      const lead = el('b', 'mg-catch');
      lead.textContent = catchText;
      flow.append(lead, ' ');
    }
    notes.forEach((note, i) => {
      if (i) {
        const sep = el('span', 'mg-sep');
        sep.textContent = ' ❧ ';
        sep.setAttribute('aria-hidden', 'true');
        flow.append(sep);
      }
      flow.append(noteSpan(note));
    });
    if (fp && state.available && state.composing !== fp) {
      flow.append(' ', button('+ add', 'mg-addlink', event => {
        event.stopPropagation();
        openCompose(fp);
      }));
    }
    return flow;
  }

  function noteSpan(note) {
    const span = el('span', 'mg-note');
    span.dataset.id = note.id;
    const writer = note.name || 'Anonymous';
    const date = new Date(note.created_at * 1000);
    span.title = `${writer}, ${date.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}`;

    const name = el('span', 'mg-name');
    name.textContent = writer;
    const body = el('span', 'mg-body');
    body.textContent = note.body;
    span.append(name, ' ', body);

    if (readPref('marginaliaAdminKey')) {
      const del = button('×', 'mg-delete', event => {
        event.stopPropagation();
        remove(note);
      });
      del.title = 'Delete this note';
      del.setAttribute('aria-label', `Delete the note by ${writer}`);
      span.append(' ', del);
    }
    return span;
  }

  function composeForm() {
    const form = el('form', 'mg-compose');
    form.noValidate = true;

    const name = el('input', 'mg-input');
    name.type = 'text';
    name.name = 'name';
    name.maxLength = MAX_NAME;
    name.placeholder = 'Name (optional)';
    name.autocomplete = 'nickname';
    name.value = state.draft.name;
    name.addEventListener('input', () => {
      state.draft.name = name.value;
      writePref('marginaliaName', name.value);
    });

    const body = el('textarea', 'mg-input');
    body.name = 'body';
    body.maxLength = MAX_BODY;
    body.rows = 4;
    body.placeholder = 'Write in the margin…';
    body.setAttribute('aria-label', 'Your note');
    body.value = state.draft.body;

    const count = el('span', 'mg-count');
    const updateCount = () => { count.textContent = `${body.value.length}/${MAX_BODY}`; };
    body.addEventListener('input', () => { state.draft.body = body.value; updateCount(); });
    updateCount();

    const check = el('div', 'mg-turnstile');
    const error = el('p', 'mg-error');
    error.setAttribute('role', 'alert');

    const actions = el('div', 'mg-compose-actions');
    const submit = el('button', 'mg-button');
    submit.type = 'submit';
    submit.textContent = 'Post';
    actions.append(count, button('Cancel', 'mg-link', () => {
      state.composing = null;
      render();
    }), submit);

    const fine = el('p', 'mg-fine');
    fine.textContent = 'Notes are public and kept with the article.';

    form.append(name, body, check, actions, error, fine);
    form.addEventListener('submit', event => {
      event.preventDefault();
      post(form);
    });
    form.addEventListener('keydown', event => {
      if (event.key === 'Escape') { state.composing = null; render(); }
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); post(form); }
    });
    mountTurnstile(form);
    return form;
  }

  function renderOrphans(orphans) {
    const box = state.ui.orphans;
    box.textContent = '';
    box.hidden = !orphans.length;
    if (!orphans.length) return;

    const details = el('details');
    const summary = el('summary');
    summary.textContent = `${orphans.length} ${orphans.length === 1 ? 'note' : 'notes'} on earlier versions of this article`;
    details.append(summary);
    for (const note of orphans) {
      const item = el('div', 'mg-orphan');
      if (note.excerpt) {
        const quote = el('blockquote', 'mg-excerpt');
        quote.textContent = note.excerpt + '…';
        item.append(quote);
      }
      item.append(noteFlow([note], null, null));
      details.append(item);
    }
    box.append(details);
  }

  // ------------------------------------------------------------
  // Layout: commentary beside its paragraph, alternating margins, and
  // what no longer fits beside the article wraps into the band below it
  // ------------------------------------------------------------

  function layout() {
    if (!state.ui) return;
    positionAdder();
    state.article.style.minHeight = '';
    if (state.mode !== 'margin') return;

    const { layer, tail, groups } = state.ui;
    // Measure everything in the margins first (moving commentary back from
    // the band is harmless: only the compose form holds an iframe, and the
    // compose group never moves to the band).
    groups.forEach(g => { if (g.el.parentElement !== layer) layer.append(g.el); });

    const base = state.article.getBoundingClientRect().top;
    const textBottom = state.content.getBoundingClientRect().bottom - base;
    const bottoms = { left: -Infinity, right: -Infinity };
    let lowest = 0;
    let spilling = false;

    for (const group of groups) {
      const top = group.node.getBoundingClientRect().top - base;
      // Prefer the right margin; use the left when the right is still
      // occupied at this height, then whichever frees up first.
      const side = bottoms.right <= top ? 'right'
        : bottoms.left <= top ? 'left'
          : bottoms.left < bottoms.right ? 'left' : 'right';
      const y = Math.max(top, bottoms[side] + GROUP_GAP);
      group.el.classList.toggle('mg-left', side === 'left');
      group.el.classList.toggle('mg-right', side === 'right');
      group.el.style.top = `${Math.round(y)}px`;
      const height = group.el.offsetHeight;
      const composing = state.composing === group.fp;

      // Once the margins pass the end of the article, the rest of the
      // commentary continues in the band beneath it, in order.
      if (!composing && (spilling || y + height > textBottom + SPILL_SLACK)) {
        spilling = true;
        group.el.classList.remove('mg-left', 'mg-right', 'mg-clamped');
        group.el.style.top = '';
        tail.append(group.el);
        continue;
      }

      bottoms[side] = y + height;
      lowest = Math.max(lowest, bottoms[side]);
      const flow = group.el.querySelector('.mg-flow');
      group.el.classList.toggle('mg-clamped',
        Boolean(flow) && !group.el.classList.contains('mg-open') && flow.scrollHeight > flow.clientHeight + 1);
      // Justifying two or three narrow lines leaves rivers of space; set
      // short commentary flush against the channel instead.
      if (flow) {
        const lineHeight = parseFloat(getComputedStyle(flow).lineHeight) || 18;
        group.el.classList.toggle('mg-short', flow.scrollHeight < lineHeight * 3.5);
      }
    }

    tail.hidden = !tail.childElementCount;
    // Short commentary in the band is set ragged too, not stretched.
    tail.querySelectorAll(':scope > .mg-group').forEach(groupEl => {
      const flow = groupEl.querySelector('.mg-flow');
      if (!flow) return;
      const lineHeight = parseFloat(getComputedStyle(flow).lineHeight) || 18;
      groupEl.classList.toggle('mg-short', flow.getBoundingClientRect().height < lineHeight * 3.5);
    });

    // A compose form near the end must not run into the footer.
    if (lowest > state.article.offsetHeight) {
      state.article.style.minHeight = `${Math.ceil(lowest)}px`;
    }
  }

  function positionAdder() {
    const adder = state.ui?.adder;
    if (!adder) return;
    const node = state.activeBlock;
    const show = Boolean(node && node.isConnected && state.available);
    adder.classList.toggle('is-visible', show);
    adder.tabIndex = show ? 0 : -1;
    if (!show) return;
    const base = state.article.getBoundingClientRect();
    const rect = node.getBoundingClientRect();
    adder.style.top = `${Math.round(rect.top - base.top)}px`;
    adder.style.left = `${Math.round(state.content.getBoundingClientRect().right - base.left + 4)}px`;
  }

  function openCompose(fp) {
    state.composing = fp;
    state.openGroups.add(fp);
    state.focusCompose = true;
    setActiveBlock(null);
    render();
  }

  function flash(id) {
    const note = document.querySelector(`.mg-note[data-id="${id}"]`);
    if (!note) return;
    note.classList.add('mg-new');
    note.scrollIntoView({ block: 'nearest' });
    setTimeout(() => note.classList.remove('mg-new'), 2000);
  }

  // ------------------------------------------------------------
  // Turnstile (Cloudflare's human check), loaded on first use
  // ------------------------------------------------------------

  let turnstileReady = null;
  function loadTurnstile() {
    if (!turnstileReady) {
      turnstileReady = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = TURNSTILE_SRC;
        script.async = true;
        script.onload = () => resolve(window.turnstile);
        script.onerror = () => { turnstileReady = null; reject(new Error('The human check could not load.')); };
        document.head.append(script);
      });
    }
    return turnstileReady;
  }

  function mountTurnstile(form) {
    if (!state.siteKey) return;
    form.turnstile = loadTurnstile().then(turnstile => {
      const box = form.querySelector('.mg-turnstile');
      if (!box.isConnected) return null;
      return new Promise(resolve => {
        form.widgetId = turnstile.render(box, {
          sitekey: state.siteKey,
          appearance: 'interaction-only',
          theme: 'auto',
          callback: token => { form.token = token; resolve(token); },
          'expired-callback': () => { form.token = null; },
          'error-callback': () => { form.token = null; }
        });
      });
    });
    form.turnstile.catch(() => {});
  }

  async function turnstileToken(form) {
    if (!state.siteKey) throw new Error('Posting is not set up on this site yet.');
    if (form.token) return form.token;
    const token = await Promise.race([
      form.turnstile,
      new Promise((_, reject) => setTimeout(() => reject(new Error('The human check timed out. Please try again.')), 30000))
    ]);
    if (!token) throw new Error('The human check did not finish. Please try again.');
    return token;
  }

  function resetTurnstile(form) {
    form.token = null;
    if (window.turnstile && form.widgetId !== undefined) {
      form.turnstile = new Promise(resolve => {
        const box = form.querySelector('.mg-turnstile');
        window.turnstile.remove(form.widgetId);
        form.widgetId = window.turnstile.render(box, {
          sitekey: state.siteKey,
          appearance: 'interaction-only',
          theme: 'auto',
          callback: token => { form.token = token; resolve(token); }
        });
      });
    }
  }

  // ------------------------------------------------------------
  // Small helpers
  // ------------------------------------------------------------

  function el(tag, className) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    return node;
  }

  function button(text, className, onClick) {
    const node = el('button', className);
    node.type = 'button';
    node.textContent = text;
    node.addEventListener('click', onClick);
    return node;
  }

  /** A block's source text with TeX replaced by an ellipsis. */
  function plainText(block) {
    return String(block.text || block.node.textContent || '')
      .replace(/\$\$[\s\S]*?\$\$|\$[^$\n]+\$/g, ' … ')
      .replace(/\s+/g, ' ')
      .replace(/(… )+…/g, '…')
      .trim();
  }

  /** The paragraph's opening words, which the commentary on it starts with. */
  function catchword(block) {
    const text = plainText(block);
    if (!text || /^[…\s]*$/.test(text)) return 'The equation';
    const words = text.split(' ');
    let lead = words.slice(0, 4).join(' ');
    if (lead.length > 32) lead = lead.slice(0, 30).replace(/\s+\S*$/, '');
    lead = lead.replace(/[\s,;:.!?…-]+$/, '');
    return words.length > 4 || lead.length < text.length ? `${lead}…` : lead;
  }

  function readPref(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }

  function writePref(key, value) {
    try { localStorage.setItem(key, value); } catch {}
  }
})();

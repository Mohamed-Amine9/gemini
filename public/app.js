// app.js — Gemini Studio frontend.
// Uses the global PRICING / estimateCost from /pricing.js (the SAME file the
// server uses), so what you see here always matches the backend.

const state = {
  mode: 'ask',
  model: PRICING.ask.defaultModel,
  aspectRatio: '1:1',
  resolution: '720p',
};

const $ = (id) => document.getElementById(id);

function fmt(n) {
  if (!n || n <= 0) return '$0.00';
  if (n < 0.01) return '< $0.01';
  return '$' + n.toFixed(2);
}

// ---- Mode switch ------------------------------------------------------------
document.querySelectorAll('.mode-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.mode-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.mode = btn.dataset.mode;
    state.model = PRICING[state.mode].defaultModel;
    state.aspectRatio = state.mode === 'video' ? '16:9' : '1:1';
    state.resolution = '720p';
    buildModelOptions();
    buildOptions();
    renderCostTable();
    renderEstimate();
    updateRunLabel();
    clearResult();
  });
});

// ---- Model dropdown ---------------------------------------------------------
function buildModelOptions() {
  const sel = $('model');
  sel.innerHTML = '';
  PRICING[state.mode].models.forEach((m) => {
    const opt = document.createElement('option');
    opt.value = m.id;
    opt.textContent = m.name;
    sel.appendChild(opt);
  });
  sel.value = state.model; // set the default explicitly (esp. Veo Fast)
}
$('model').addEventListener('change', (e) => {
  state.model = e.target.value;
  renderCostTable();
  renderEstimate();
});

// ---- Mode-specific options --------------------------------------------------
function makeSelect(label, values, current, onChange) {
  const wrap = document.createElement('div');
  wrap.className = 'opt';
  const l = document.createElement('label');
  l.textContent = label;
  const sel = document.createElement('select');
  values.forEach((v) => {
    const o = document.createElement('option');
    o.value = v;
    o.textContent = v;
    sel.appendChild(o);
  });
  sel.value = current;
  sel.addEventListener('change', (e) => onChange(e.target.value));
  wrap.appendChild(l);
  wrap.appendChild(sel);
  return wrap;
}

function buildOptions() {
  const box = $('options');
  box.innerHTML = '';
  if (state.mode === 'image') {
    box.appendChild(makeSelect('Aspect ratio', ['1:1', '3:4', '4:3', '16:9', '9:16'], state.aspectRatio, (v) => { state.aspectRatio = v; }));
  } else if (state.mode === 'video') {
    box.appendChild(makeSelect('Aspect ratio', ['16:9', '9:16', '1:1'], state.aspectRatio, (v) => { state.aspectRatio = v; }));
    box.appendChild(makeSelect('Resolution', ['720p', '1080p'], state.resolution, (v) => { state.resolution = v; renderEstimate(); }));
  }
}

// ---- Cost table + live estimate ---------------------------------------------
function renderCostTable() {
  const m = PRICING[state.mode].models.find((x) => x.id === state.model);
  const box = $('costTable');
  if (!m) { box.innerHTML = ''; return; }
  let rows = '';
  if (state.mode === 'ask') {
    const est = estimateCost('ask', m.id);
    rows =
      '<div><span>Input</span><span>$' + m.inPerM.toFixed(2) + ' / 1M tokens</span></div>' +
      '<div><span>Output</span><span>$' + m.outPerM.toFixed(2) + ' / 1M tokens</span></div>' +
      '<div class="hl"><span>Est. per question (~1k in / 500 out)</span><span>' + fmt(est) + '</span></div>';
  } else if (state.mode === 'image') {
    const est = estimateCost('image', m.id);
    rows =
      '<div><span>Price</span><span>$' + m.perImage.toFixed(2) + ' / image</span></div>' +
      '<div class="hl"><span>Est. per generation (1 image)</span><span>' + fmt(est) + '</span></div>';
  } else {
    const secs = PRICING.video.durationSeconds;
    const est = estimateCost('video', m.id);
    rows =
      '<div><span>Price</span><span>$' + m.perSecond.toFixed(2) + ' / second</span></div>' +
      '<div><span>Clip length</span><span>' + secs + ' seconds</span></div>' +
      '<div class="hl"><span>Est. per generation (' + secs + 's clip)</span><span>' + fmt(est) + '</span></div>';
  }
  box.innerHTML = rows;
}

function renderEstimate() {
  const est = estimateCost(state.mode, state.model);
  $('estimate').textContent = 'Estimated cost: ' + fmt(est);
}

function updateRunLabel() {
  const labels = { ask: 'Ask', image: 'Generate Image', video: 'Generate Video' };
  $('run').textContent = labels[state.mode];
}

// ---- Result helpers ---------------------------------------------------------
function clearResult() { $('result').innerHTML = ''; }

function showError(message, code) {
  const div = document.createElement('div');
  div.className = 'error';
  div.textContent = message || 'Something went wrong.';
  if (code) {
    const small = document.createElement('span');
    small.className = 'code';
    small.textContent = ' [' + code + ']';
    div.appendChild(small);
  }
  $('result').innerHTML = '';
  $('result').appendChild(div);
}

function showLoading(text) {
  $('result').innerHTML = '<div class="loading"><div class="spinner"></div><span>' + text + '</span></div>';
}

function setBusy(b) { $('run').disabled = b; }

// ---- Run --------------------------------------------------------------------
$('run').addEventListener('click', onRun);

function onRun() {
  const prompt = $('prompt').value.trim();
  if (!prompt) { showError('Please type a prompt first.'); return; }
  if (state.mode === 'ask') return runAsk(prompt);
  if (state.mode === 'image') return runImage(prompt);
  if (state.mode === 'video') return confirmVideo(prompt);
}

async function runAsk(prompt) {
  setBusy(true);
  showLoading('Thinking…');
  try {
    const r = await fetch('/api/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, model: state.model }),
    });
    const data = await r.json();
    if (!r.ok) return showError(data.error, data.code);
    const block = document.createElement('div');
    block.className = 'textblock';
    block.textContent = data.text; // text, not HTML — safe from injection
    $('result').innerHTML = '';
    $('result').appendChild(block);
  } catch (e) {
    showError('Network error: ' + e.message);
  } finally {
    setBusy(false);
  }
}

async function runImage(prompt) {
  setBusy(true);
  showLoading('Generating image…');
  try {
    const r = await fetch('/api/image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, model: state.model, aspectRatio: state.aspectRatio }),
    });
    const data = await r.json();
    if (!r.ok) return showError(data.error, data.code);
    $('result').innerHTML = '';
    const img = document.createElement('img');
    img.className = 'result-img';
    img.src = data.imageUrl;
    const dl = document.createElement('a');
    dl.href = data.imageUrl;
    dl.setAttribute('download', '');
    dl.className = 'download';
    dl.textContent = '⬇ Download image';
    $('result').appendChild(img);
    $('result').appendChild(dl);
  } catch (e) {
    showError('Network error: ' + e.message);
  } finally {
    setBusy(false);
  }
}

// ---- Video (confirm → start → poll) -----------------------------------------
let pendingVideoPrompt = null;

function confirmVideo(prompt) {
  pendingVideoPrompt = prompt;
  const est = estimateCost('video', state.model);
  const modelName = PRICING.video.models.find((m) => m.id === state.model).name;
  $('confirmText').textContent =
    'Generating an ' + PRICING.video.durationSeconds + 's video with ' + modelName +
    ' costs about ' + fmt(est) + '. Continue?';
  $('confirmModal').hidden = false;
}

$('confirmCancel').addEventListener('click', () => {
  $('confirmModal').hidden = true;
  pendingVideoPrompt = null;
});
$('confirmOk').addEventListener('click', () => {
  $('confirmModal').hidden = true;
  const p = pendingVideoPrompt;
  pendingVideoPrompt = null;
  if (p) runVideo(p);
});

async function runVideo(prompt) {
  setBusy(true);
  $('result').innerHTML =
    '<div class="loading"><div class="spinner"></div>' +
    '<span>Generating video… this can take 1–6 minutes. <b id="elapsed">0s</b></span></div>';
  const start = Date.now();
  const timer = setInterval(() => {
    const el = document.getElementById('elapsed');
    if (el) el.textContent = Math.round((Date.now() - start) / 1000) + 's';
  }, 1000);

  try {
    const r = await fetch('/api/video', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt,
        model: state.model,
        aspectRatio: state.aspectRatio,
        resolution: state.resolution,
      }),
    });
    const data = await r.json();
    if (!r.ok) { clearInterval(timer); setBusy(false); return showError(data.error, data.code); }
    pollVideo(data.jobId, timer);
  } catch (e) {
    clearInterval(timer);
    setBusy(false);
    showError('Network error: ' + e.message);
  }
}

function pollVideo(jobId, timer) {
  let polls = 0;
  const MAX = 80; // ~6.5 min at 5s intervals
  const iv = setInterval(async () => {
    polls++;
    if (polls > MAX) {
      clearInterval(iv); clearInterval(timer); setBusy(false);
      showError('Timed out waiting for the video. It may still finish — try again shortly.');
      return;
    }
    try {
      const r = await fetch('/api/video/' + jobId);
      const data = await r.json();
      if (data.status === 'done') {
        clearInterval(iv); clearInterval(timer); setBusy(false);
        $('result').innerHTML = '';
        const v = document.createElement('video');
        v.className = 'result-video';
        v.src = data.videoUrl;
        v.controls = true;
        const dl = document.createElement('a');
        dl.href = data.videoUrl;
        dl.setAttribute('download', '');
        dl.className = 'download';
        dl.textContent = '⬇ Download video';
        $('result').appendChild(v);
        $('result').appendChild(dl);
      } else if (data.status === 'error') {
        clearInterval(iv); clearInterval(timer); setBusy(false);
        showError(data.error, data.code);
      }
      // status === 'pending' → keep polling
    } catch (e) {
      // transient blip — keep polling until MAX
    }
  }, 5000);
}

// ---- Init -------------------------------------------------------------------
buildModelOptions();
buildOptions();
renderCostTable();
renderEstimate();
updateRunLabel();

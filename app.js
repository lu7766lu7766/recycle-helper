/* AI 回收小幫手：載入 Teachable Machine 圖片模型，辨識上傳的照片或鏡頭畫面。 */
(() => {
  'use strict';

  const STORAGE_KEY = 'recycle-helper:model-url';
  const HISTORY_KEY = 'recycle-helper:model-history';
  const HISTORY_MAX = 5;
  const UNSURE_BELOW = 0.6;        // 最高機率低於這個值就顯示「不太確定」
  const CAMERA_INTERVAL_MS = 150;  // 鏡頭模式多久辨識一次

  // 類別名稱含這些字時，顯示對應的回收提示
  const TIPS = [
    { keys: ['紙', 'paper', 'cardboard'], text: '紙類：攤平、撕掉膠帶。沾到油汙或食物的紙不能回收。' },
    { keys: ['塑膠', 'plastic', '寶特瓶'], text: '塑膠：倒空、沖洗後壓扁，瓶蓋可以一起回收。' },
    { keys: ['金屬', 'metal', '鋁', '鐵'], text: '金屬：倒空、沖洗，鋁罐可以壓扁節省空間。' },
    { keys: ['玻璃', 'glass'], text: '玻璃：倒空、沖洗，瓶蓋拿下來另外回收。破掉的玻璃要包好再丟。' },
    { keys: ['一般垃圾', 'trash', '垃圾'], text: '這不是回收物，請丟一般垃圾。' },
  ];

  const $ = (id) => document.getElementById(id);
  const el = {
    form: $('model-form'), url: $('model-url'), loadBtn: $('load-btn'),
    status: $('model-status'), meta: $('model-meta'), labels: $('model-labels'),
    shareBtn: $('share-btn'), clearBtn: $('clear-btn'),
    history: $('history'), historyList: $('history-list'),
    tabUpload: $('tab-upload'), tabCamera: $('tab-camera'),
    paneUpload: $('pane-upload'), paneCamera: $('pane-camera'),
    dropZone: $('drop-zone'), fileInput: $('file-input'), previewImg: $('preview-img'), dropText: $('drop-text'),
    video: $('video'), cameraPlaceholder: $('camera-placeholder'), cameraBtn: $('camera-btn'), flipBtn: $('flip-btn'),
    result: $('result'), topLabel: $('top-label'), topProb: $('top-prob'), tip: $('tip'), bars: $('bars'),
  };

  let model = null;
  let modelUrl = '';
  let loadToken = 0;
  let stream = null;
  let facingMode = 'environment';
  let loopId = 0;
  let lastPredictAt = 0;
  let predicting = false;

  // ---------- localStorage（在無痕模式等情況可能不能用，所以都包起來） ----------
  const store = {
    get(key, fallback) {
      try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); }
      catch { return fallback; }
    },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 存不了就算了 */ } },
    remove(key) { try { localStorage.removeItem(key); } catch { /* ignore */ } },
  };

  // ---------- 模型網址 ----------
  /** 把使用者貼上的各種寫法整理成「結尾有 / 的資料夾網址」。 */
  function normalizeModelUrl(raw) {
    let s = (raw || '').trim();
    if (!s) throw new Error('請先貼上模型網址。');
    // 只貼了 Teachable Machine 的模型代碼，例如 AbC123xYz
    if (/^[A-Za-z0-9_-]{6,}$/.test(s)) s = `https://teachablemachine.withgoogle.com/models/${s}/`;
    s = s.replace(/[?#].*$/, '').replace(/(model|metadata)\.json$/i, '');
    if (!s.endsWith('/')) s += '/';
    let url;
    try { url = new URL(s, location.href); } catch { throw new Error('這不是有效的網址。'); }
    if (!/^https?:$/.test(url.protocol)) throw new Error('網址要用 http 或 https 開頭。');
    return url.href;
  }

  async function loadModel(raw) {
    let url;
    try { url = normalizeModelUrl(raw); } catch (err) { setStatus(err.message, 'error'); return; }

    if (typeof tmImage === 'undefined') {
      setStatus('辨識程式庫沒有載入成功，請檢查網路後重新整理頁面。', 'error');
      return;
    }

    const token = ++loadToken;
    el.loadBtn.disabled = true;
    setStatus('模型載入中…', 'loading');
    try {
      const loaded = await tmImage.load(url + 'model.json', url + 'metadata.json');
      if (token !== loadToken) return; // 載入期間又換了別的網址
      if (model && model !== loaded && typeof model.dispose === 'function') model.dispose();
      model = loaded;
      modelUrl = url;
      el.url.value = url;
      store.set(STORAGE_KEY, url);
      addHistory(url);
      const labels = model.getClassLabels();
      setStatus(`模型已載入，共 ${labels.length} 個類別`, 'ok');
      renderLabels(labels);
      // 已經有照片的話，用新模型重新辨識一次
      if (!el.previewImg.hidden && el.previewImg.complete) predictFrom(el.previewImg, false);
    } catch (err) {
      if (token !== loadToken) return;
      console.error(err);
      setStatus(explainLoadError(err), 'error');
    } finally {
      if (token === loadToken) el.loadBtn.disabled = false;
    }
  }

  function explainLoadError(err) {
    const msg = String(err && err.message || err);
    if (/404|not found/i.test(msg)) return '找不到模型檔案（404）。請確認網址正確，而且模型已經按過「Upload my model」。';
    if (/Failed to fetch|NetworkError|CORS/i.test(msg)) return '連不到這個網址。可能是網路問題，或對方網站不允許其他網頁讀取。';
    if (/JSON/i.test(msg)) return '網址可以連，但內容不是模型檔。請貼上 Teachable Machine 給的分享連結。';
    return '模型載入失敗：' + msg;
  }

  function setStatus(text, kind = '') {
    el.status.textContent = text;
    el.status.className = 'status' + (kind ? ' ' + kind : '');
  }

  function renderLabels(labels) {
    el.labels.replaceChildren(...labels.map((name) => {
      const span = document.createElement('span');
      span.className = 'chip';
      span.textContent = name;
      return span;
    }));
    el.meta.hidden = false;
  }

  function addHistory(url) {
    const list = store.get(HISTORY_KEY, []).filter((u) => u !== url);
    list.unshift(url);
    store.set(HISTORY_KEY, list.slice(0, HISTORY_MAX));
    renderHistory();
  }

  function renderHistory() {
    const list = store.get(HISTORY_KEY, []).filter((u) => u !== modelUrl);
    el.history.hidden = list.length === 0;
    el.historyList.replaceChildren(...list.map((url) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = url;
      btn.addEventListener('click', () => { el.url.value = url; loadModel(url); });
      li.append(btn);
      return li;
    }));
  }

  async function copyShareLink() {
    if (!modelUrl) return;
    const link = `${location.origin}${location.pathname}?model=${encodeURIComponent(modelUrl)}`;
    try {
      await navigator.clipboard.writeText(link);
      flash(el.shareBtn, '已複製！');
    } catch {
      window.prompt('複製這個連結，分享給同學：', link);
    }
  }

  function clearSaved() {
    store.remove(STORAGE_KEY);
    store.remove(HISTORY_KEY);
    renderHistory();
    flash(el.clearBtn, '已清除');
  }

  function flash(btn, text) {
    const original = btn.textContent;
    btn.textContent = text;
    setTimeout(() => { btn.textContent = original; }, 1500);
  }

  // ---------- 辨識 ----------
  const workCanvas = document.createElement('canvas');

  /** 取畫面正中間的正方形，跟 Teachable Machine 訓練時的裁切方式一致。 */
  function centerSquare(source, srcW, srcH) {
    const size = Math.min(srcW, srcH);
    const target = 224;
    workCanvas.width = target;
    workCanvas.height = target;
    const ctx = workCanvas.getContext('2d');
    ctx.drawImage(source, (srcW - size) / 2, (srcH - size) / 2, size, size, 0, 0, target, target);
    return workCanvas;
  }

  async function predictFrom(source, isVideo) {
    if (!model) {
      setStatus('請先在上面載入模型，才能開始辨識。', 'error');
      return;
    }
    const w = isVideo ? source.videoWidth : source.naturalWidth;
    const h = isVideo ? source.videoHeight : source.naturalHeight;
    if (!w || !h) return;
    predicting = true;
    try {
      const results = await model.predict(centerSquare(source, w, h));
      renderResult(results);
    } catch (err) {
      console.error(err);
      setStatus('辨識時發生錯誤：' + (err && err.message || err), 'error');
    } finally {
      predicting = false;
    }
  }

  function renderResult(results) {
    const sorted = [...results].sort((a, b) => b.probability - a.probability);
    const top = sorted[0];
    const unsure = top.probability < UNSURE_BELOW;

    el.result.hidden = false;
    el.topLabel.textContent = unsure ? `可能是 ${top.className}？` : top.className;
    el.topLabel.classList.toggle('unsure', unsure);
    el.topProb.textContent = unsure ? `只有 ${pct(top.probability)}，AI 不太確定` : `信心 ${pct(top.probability)}`;

    const tip = unsure ? null : findTip(top.className);
    el.tip.hidden = !tip;
    if (tip) el.tip.textContent = tip;

    // 長條圖：沿用既有的 li，避免鏡頭模式每幀重建 DOM
    while (el.bars.children.length > sorted.length) el.bars.lastChild.remove();
    sorted.forEach((r, i) => {
      let li = el.bars.children[i];
      if (!li) {
        li = document.createElement('li');
        li.innerHTML = '<span class="bar-name"></span><span class="bar-track"><span class="bar-fill"></span></span><span class="bar-pct"></span>';
        el.bars.append(li);
      }
      li.querySelector('.bar-name').textContent = r.className;
      li.querySelector('.bar-fill').style.width = (r.probability * 100).toFixed(1) + '%';
      li.querySelector('.bar-pct').textContent = pct(r.probability);
    });
  }

  const pct = (p) => Math.round(p * 100) + '%';

  function findTip(name) {
    const n = name.toLowerCase();
    const hit = TIPS.find((t) => t.keys.some((k) => n.includes(k.toLowerCase())));
    return hit ? hit.text : null;
  }

  // ---------- 上傳照片 ----------
  function handleFile(file) {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      el.previewImg.onload = () => predictFrom(el.previewImg, false);
      el.previewImg.src = reader.result;
      el.previewImg.hidden = false;
      el.dropText.hidden = true;
    };
    reader.readAsDataURL(file);
  }

  el.fileInput.addEventListener('change', () => handleFile(el.fileInput.files[0]));
  ['dragenter', 'dragover'].forEach((type) => el.dropZone.addEventListener(type, (e) => {
    e.preventDefault();
    el.dropZone.classList.add('dragging');
  }));
  ['dragleave', 'drop'].forEach((type) => el.dropZone.addEventListener(type, (e) => {
    e.preventDefault();
    el.dropZone.classList.remove('dragging');
  }));
  el.dropZone.addEventListener('drop', (e) => handleFile(e.dataTransfer.files[0]));
  document.addEventListener('paste', (e) => {
    const item = [...(e.clipboardData && e.clipboardData.items || [])].find((i) => i.type.startsWith('image/'));
    if (item) { switchTab('upload'); handleFile(item.getAsFile()); }
  });

  // ---------- 鏡頭 ----------
  async function startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStatus('這個瀏覽器不支援鏡頭，或網頁不是用 https 開啟的。', 'error');
      return;
    }
    stopCamera();
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode, width: { ideal: 640 }, height: { ideal: 640 } },
        audio: false,
      });
    } catch (err) {
      console.error(err);
      const denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
      setStatus(denied ? '沒有鏡頭權限。請在網址列旁的設定裡允許使用攝影機。' : '開不了鏡頭：' + (err && err.message || err), 'error');
      return;
    }
    el.video.srcObject = stream;
    await el.video.play().catch(() => {});
    const settings = stream.getVideoTracks()[0].getSettings();
    el.video.classList.toggle('mirror', settings.facingMode !== 'environment');
    el.cameraPlaceholder.hidden = true;
    el.cameraBtn.textContent = '關閉鏡頭';
    el.flipBtn.hidden = false;
    loopId = requestAnimationFrame(cameraLoop);
  }

  function stopCamera() {
    cancelAnimationFrame(loopId);
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = null;
    el.video.srcObject = null;
    el.cameraPlaceholder.hidden = false;
    el.cameraBtn.textContent = '開啟鏡頭';
    el.flipBtn.hidden = true;
  }

  function cameraLoop(now) {
    if (!stream) return;
    if (model && !predicting && now - lastPredictAt > CAMERA_INTERVAL_MS && el.video.readyState >= 2) {
      lastPredictAt = now;
      predictFrom(el.video, true);
    }
    loopId = requestAnimationFrame(cameraLoop);
  }

  el.cameraBtn.addEventListener('click', () => (stream ? stopCamera() : startCamera()));
  el.flipBtn.addEventListener('click', () => {
    facingMode = facingMode === 'environment' ? 'user' : 'environment';
    startCamera();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopCamera(); });

  // ---------- 分頁 ----------
  function switchTab(name) {
    const isUpload = name === 'upload';
    el.tabUpload.classList.toggle('active', isUpload);
    el.tabCamera.classList.toggle('active', !isUpload);
    el.tabUpload.setAttribute('aria-selected', String(isUpload));
    el.tabCamera.setAttribute('aria-selected', String(!isUpload));
    el.paneUpload.hidden = !isUpload;
    el.paneCamera.hidden = isUpload;
    if (isUpload) stopCamera();
  }
  el.tabUpload.addEventListener('click', () => switchTab('upload'));
  el.tabCamera.addEventListener('click', () => switchTab('camera'));

  // ---------- 啟動 ----------
  el.form.addEventListener('submit', (e) => { e.preventDefault(); loadModel(el.url.value); });
  el.shareBtn.addEventListener('click', copyShareLink);
  el.clearBtn.addEventListener('click', clearSaved);

  // 網址參數 ?model= 優先，其次是上次記住的網址
  const fromQuery = new URLSearchParams(location.search).get('model');
  const initial = fromQuery || store.get(STORAGE_KEY, '');
  renderHistory();
  if (initial) {
    el.url.value = initial;
    loadModel(initial);
  }
})();

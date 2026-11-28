'use strict';
(() => {
  const BASE = '/training/reading-thinking';
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (s) => String(s).toLowerCase().replace(/\s+/g, '');
  let catalog, session = { authenticated: false }, lesson = null, day = 1, stage = 1, mode = 'text', generation = 0;
  let record = {};
  const storage = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private browsing may disable storage */ } } };
  let theme = storage.get('linzhu-camp-theme') === 'dark' ? 'dark' : 'light';
  function applyTheme() { document.documentElement.dataset.theme = theme; $('#theme').textContent = theme === 'dark' ? '浅色' : '深色'; }
  applyTheme();
  $('#theme').addEventListener('click', () => { theme = theme === 'dark' ? 'light' : 'dark'; storage.set('linzhu-camp-theme', theme); applyTheme(); });
  function toast(message) { $('#toast').textContent = message; clearTimeout(toast.timer); toast.timer = setTimeout(() => { $('#toast').textContent = ''; }, 3500); }
  function loadProgress() { try { record = JSON.parse(storage.get('linzhu-camp-progress:' + session.learner) || '{}') || {}; } catch { record = {}; } }
  function saveProgress() { storage.set('linzhu-camp-progress:' + session.learner, JSON.stringify(record)); }
  async function api(path, options = {}) {
    const response = await fetch(BASE + '/api/' + path, { credentials: 'same-origin', cache: 'no-store', ...options });
    const data = await response.json();
    if (!response.ok) { const error = new Error(data.error || '暂时无法读取课程，请重试。'); error.status = response.status; throw error; }
    return data;
  }
  const post = (path, data) => api(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Camp-Request': '1' }, body: JSON.stringify(data) });
  function accessState(message = '') {
    $('#unlock-form').hidden = session.authenticated;
    $('#access-state').innerHTML = session.authenticated ? '<p class="access-ok">已解锁15天课程</p><p class="muted small">按自己的进度学习，完成标记只记录在本机。</p><button class="text-button" type="button" id="logout">退出当前学习码</button>' : '<p>先看课程安排，报名后用个人学习码进入学习。</p>';
    $('#access-message').textContent = message;
    $('#progress-controls').hidden = !session.authenticated;
    $('#logout')?.addEventListener('click', async () => {
      try { await post('logout', {}); session = { authenticated: false }; lesson = null; record = {}; generation++; accessState('已退出。'); renderPanel(); renderCatalog(); }
      catch (error) { toast(error.message); }
    });
  }
  $('#unlock-form').addEventListener('submit', async (event) => {
    event.preventDefault(); const input = $('#code'); $('#unlock').disabled = true; $('#access-message').textContent = '正在验证学习码…';
    try { session = await post('unlock', { code: input.value }); input.value = ''; loadProgress(); accessState('解锁成功，请先独立完成今天的首答。'); await selectDay(day); }
    catch (error) { $('#access-message').textContent = error.message; }
    finally { $('#unlock').disabled = false; }
  });
  function renderCatalog() {
    if (!catalog) return;
    const q = norm($('#course-search').value);
    const weeks = ['定位与读句', '图表与匹配', '论证与迁移'];
    $('#lesson-list').innerHTML = [1, 2, 3].map((week) => {
      const rows = catalog.lessons.filter((l) => l.week === week && norm(l.ref + l.title + l.types + l.focus).includes(q));
      return rows.length ? `<h3 class="week">第${week}周 · ${weeks[week - 1]}</h3>${rows.map((l) => `<button type="button" class="lesson-link" data-day="${l.day}" aria-pressed="${day === l.day}"><span class="day-no">${String(l.day).padStart(2, '0')}</span><span><strong>${esc(l.title)}</strong><small>${esc(l.ref)}${session.authenticated && record[l.day]?.done ? ' · 本机已完成' : ''}</small></span></button>`).join('')}` : '';
    }).join('') || '<p class="muted">没有找到对应课程，请换个关键词。</p>';
  }
  function title() {
    const l = catalog?.lessons.find((l) => l.day === day); if (!l) return;
    $('#lesson-head').innerHTML = `<p class="eyebrow">Day ${String(l.day).padStart(2, '0')} · 第${l.week}周</p><h2>${esc(l.title)}</h2><p class="muted">${esc(l.ref)} · ${esc(l.level)}</p><p>${esc(l.focus)}</p><p class="small muted">题型：${esc(l.types).replace(/\n/g, '；')}</p>`;
  }
  async function selectDay(value) {
    day = value; stage = 1; lesson = null; title(); renderCatalog();
    const id = ++generation;
    if (!session.authenticated) { renderPanel(); return; }
    $('#lesson-panel').innerHTML = '<p>正在读取本课内容…</p>';
    try { const result = await api('lessons/' + day); if (id !== generation) return; lesson = result; renderPanel(); }
    catch (error) {
      if (id !== generation) return;
      if (error.status === 401) { session = { authenticated: false }; lesson = null; accessState('本次学习权限已过期或停用，请重新输入有效学习码。'); renderPanel(); }
      else $('#lesson-panel').innerHTML = `<p role="alert">${esc(error.message)}</p><button class="button" id="retry-lesson">重新读取本课</button>`;
    }
  }
  function textGuide(value) {
    return String(value || '').split(/\n+/).filter(Boolean).map((line) => /^#{1,4}\s/.test(line) ? `<h4>${esc(line.replace(/^#+\s/, ''))}</h4>` : `<p>${esc(line)}</p>`).join('');
  }
  function safeReplay(value) { try { const u = new URL(value); return u.protocol === 'https:' && u.hostname === 'meeting.tencent.com' ? u.href : ''; } catch { return ''; } }
  function renderPanel() {
    document.querySelectorAll('[data-stage]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.stage) === stage)));
    $('#progress-controls').hidden = !session.authenticated || !lesson;
    $('#complete').textContent = record[day]?.done ? '取消本课完成标记' : '标记本课已完成';
    if (!session.authenticated) { $('#lesson-panel').innerHTML = '<h3>报名后解锁这一天的学习内容</h3><p>解锁后可以进入系统做题，选择视频或文字讲解，查看学习公告，再完成词汇和长难句回练。</p><p class="muted">请输入邓老师发给你的个人学习码。未报名的同学可先浏览左侧15天课程目录。</p><button class="button primary" id="focus-unlock">输入学习码</button>'; return; }
    if (!lesson) { $('#lesson-panel').innerHTML = '<p>正在读取本课内容…</p>'; return; }
    const m = lesson.material; let html = '';
    if (stage === 1) html = `<h3>先独立做题，留下自己的判断</h3><p>在雅思系统中按 <strong>${esc(lesson.ref)}</strong> 找到今天这篇阅读。限时作答，记录首答、犹豫题和定位依据，然后再进入讲解。</p><a class="button primary" href="https://ielts.lyzx666.cn/" target="_blank" rel="noopener noreferrer">进入雅思系统做题</a><label class="check"><input type="checkbox" id="first-attempt" ${record[day]?.first ? 'checked' : ''}><span>我已保留当天首答及不确定的位置。</span></label><p class="muted small">这里不会自动读取第三方系统的作答记录。</p><button class="button" data-next="2">进入讲解</button>`;
    if (stage === 2) {
      html = `<h3>选择一种讲解方式复盘</h3><p>先解释自己的证据，再看老师如何分析。记录第一次读偏的位置。</p><div class="switch"><button class="button" data-mode="text" aria-pressed="${mode === 'text'}">阅读思维讲解</button><button class="button" data-mode="video" aria-pressed="${mode === 'video'}">观看课堂回放</button></div>`;
      if (!record[day]?.first) html += '<p class="hint">建议先独立作答，再看讲解。保留首答才能看清自己的卡点。</p>';
      if (mode === 'video') {
        const replay = safeReplay(lesson.replay);
        html += replay ? `<p class="muted small">原课堂日期：${esc(lesson.date)}</p><a class="button primary" href="${esc(replay)}" target="_blank" rel="noopener noreferrer">打开腾讯会议回放</a><p>${lesson.password ? '观看密码：<strong>' + esc(lesson.password) + '</strong>' : '本课未记录观看密码，请按腾讯会议实际权限申请或观看。'}</p><p class="copyable">${esc(replay)}</p><button class="button" data-copy="replay">复制完整链接</button>` : '<p>本课实际回放尚未收录，可以先阅读思维导读。</p>';
      } else {
        html += textGuide(lesson.thinking_text || '本课文字讲解尚未收录。');
        if (m?.sentences?.length) html += `<details><summary>本课${m.sentences.length}条句子拆解</summary>${m.sentences.map((s) => `<section class="sentence-block"><h4>${esc(s.id)}</h4><p class="sentence">${esc(s.original)}</p><p><strong>主干：</strong>${esc(s.main)}</p><p><strong>分层：</strong>${s.layers.map(esc).join('；')}</p><p><strong>句意：</strong>${esc(s.meaning)}</p><p><strong>易错点：</strong>${esc(s.trap)}</p><p><strong>自查：</strong>${esc(s.check)}</p></section>`).join('')}</details>`;
        html += '<p class="muted small">文字讲解为教学整理；尚未收录实际课堂的课次，以事前思维导读为准。</p>';
      }
    }
    if (stage === 3) html = '<h3>今日学习公告与课后任务</h3>' + (lesson.announcement ? `<button class="button" data-copy="notice">复制完整公告</button><div class="notice">${esc(lesson.announcement)}</div>` : '<p>本课实际学习公告尚未收录。请先按目录中的训练重点练习，后续再查看老师更新的公告。</p>');
    if (stage === 4) {
      html = '<h3>让词汇和句型回到文章里</h3><p>检查当篇所有未掌握词，先说本文义，再找搭配。长句先读主干，再补回修饰、指代、条件与语气。</p><a class="button" href="https://wordspring.lyzx666.cn/" target="_blank" rel="noopener noreferrer">进入WordSpring背词</a>';
      if (m) html += ` ${m.pdfId ? `<a class="button primary" href="${BASE}/api/lessons/${day}/pdf">下载本课PDF</a>` : ''}<p class="muted small">${m.term_count}个核心词条与表达 · ${m.sentence_count}条句子拆解</p><label for="word-search">检索本课词汇</label><input id="word-search" type="search" placeholder="英文词汇或中文意思"><div id="words"></div>`;
      else html += '<p>本课专属词汇与拆句PDF尚未收录。可先结合原文与思维导读复习。</p>';
    }
    $('#lesson-panel').innerHTML = html;
    if (stage === 4 && m) renderWords('');
  }
  function renderWords(value) { $('#words').innerHTML = lesson.material.terms.filter((v) => norm(v.term + v.meaning).includes(norm(value))).map((v) => `<div class="word-row"><strong>${esc(v.term)}</strong><span>${esc(v.meaning)}</span></div>`).join('') || '<p>未找到对应词。</p>'; }
  async function copy(value) { try { await navigator.clipboard.writeText(value); toast('已复制'); } catch { toast('浏览器未允许自动复制，请选中页面上的完整文字复制。'); } }
  $('#course-search').addEventListener('input', renderCatalog);
  $('#lesson-list').addEventListener('click', (e) => { const b = e.target.closest('[data-day]'); if (b) selectDay(Number(b.dataset.day)); });
  $('#stages').addEventListener('click', (e) => { const b = e.target.closest('[data-stage]'); if (b) { stage = Number(b.dataset.stage); renderPanel(); } });
  $('#lesson-panel').addEventListener('click', (e) => {
    if (e.target.closest('#focus-unlock')) { $('#code').focus(); $('#code').scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    if (e.target.closest('#retry-lesson')) selectDay(day);
    const next = e.target.closest('[data-next]'); if (next) { stage = Number(next.dataset.next); renderPanel(); }
    const choice = e.target.closest('[data-mode]'); if (choice) { mode = choice.dataset.mode; renderPanel(); }
    const button = e.target.closest('[data-copy]'); if (button && lesson) copy(button.dataset.copy === 'notice' ? lesson.announcement : lesson.replay);
  });
  $('#lesson-panel').addEventListener('change', (e) => { if (e.target.id === 'first-attempt') { record[day] = { ...record[day], first: e.target.checked }; saveProgress(); } });
  $('#lesson-panel').addEventListener('input', (e) => { if (e.target.id === 'word-search') renderWords(e.target.value); });
  $('#complete').addEventListener('click', () => { if (!session.authenticated || !lesson) return; record[day] = { ...record[day], done: !record[day]?.done }; saveProgress(); renderCatalog(); renderPanel(); });
  async function start() {
    try { [catalog, session] = await Promise.all([api('catalog'), api('session')]); if (session.authenticated) loadProgress(); accessState(); renderCatalog(); await selectDay(day); }
    catch (error) { $('#load-error').hidden = false; $('#load-error').textContent = '暂时无法读取训练营，请刷新重试。'; $('#access-state').textContent = '课程服务暂时不可用。'; $('#lesson-list').textContent = ''; $('#lesson-panel').textContent = ''; }
  }
  // A browser restoring a tab must revalidate access rather than show a cached lesson.
  addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
  start();
})();

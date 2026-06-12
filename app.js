// ===== FIREBASE CONFIG =====
const firebaseConfig = {
  apiKey: "AIzaSyCqEtq2iByE3nqr4N41nf4g_w7K6RipMtE",
  authDomain: "liftin-now.firebaseapp.com",
  projectId: "liftin-now",
  storageBucket: "liftin-now.firebasestorage.app",
  messagingSenderId: "177984730736",
  appId: "1:177984730736:web:6a4243a374c1b45fd161c2"
};
firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();
const auth = firebase.auth();

// ===== STATE =====
let currentFilter = 'all';
let allAuditions = [];       // applicant docs for current admin view
let allAuditionDefs = [];    // audition definition docs
let currentModalId = null;
let currentAuditionId = null; // selected audition for applicant tab
let selectedApplyAudition = null; // chosen audition when applying
let applicantUnsub = null;
let auditionDefsUnsub = null;
let editingAuditionId = null;

// ===== BIRTH YEAR SELECT =====
(function () {
  const sel = document.getElementById('f-birth');
  const cur = new Date().getFullYear();
  const opt0 = document.createElement('option');
  opt0.value = ''; opt0.textContent = '연도 선택'; sel.appendChild(opt0);
  for (let y = cur - 14; y >= cur - 44; y--) {
    const o = document.createElement('option');
    o.value = y; o.textContent = y + '년'; sel.appendChild(o);
  }
})();

// ===== PAGE ROUTING =====
function showPage(name) {
  document.querySelectorAll('.page').forEach(p => { p.style.display = 'none'; p.classList.remove('active'); });
  const el = document.getElementById('page-' + name);
  if (el) { el.style.display = 'block'; el.classList.add('active'); }
  window.scrollTo(0, 0);
  if (name === 'apply') initApplyPage();
}

// init
document.querySelectorAll('.page').forEach(p => p.style.display = 'none');
document.getElementById('page-home').style.display = 'block';
document.getElementById('page-home').classList.add('active');

// ===== AUTH =====
auth.onAuthStateChanged(user => {
  const btn = document.getElementById('headerLoginBtn');
  if (user) {
    btn.textContent = 'ADMIN';
    btn.onclick = () => showPage('admin');
    document.getElementById('adminEmail').textContent = user.email;
    startAuditionDefsListener();
  } else {
    btn.textContent = 'LOGIN';
    btn.onclick = () => showPage('admin-login');
    if (auditionDefsUnsub) { auditionDefsUnsub(); auditionDefsUnsub = null; }
    if (applicantUnsub) { applicantUnsub(); applicantUnsub = null; }
  }
});

function handleHeaderLogin() {
  auth.currentUser ? showPage('admin') : showPage('admin-login');
}

// ===== FORM STATE =====
let formData = { name:'', birthYear:'', lyrics:'', snowflakeLink:'', vibe:'', motivation:'' };

function resetForm() {
  formData = { name:'', birthYear:'', lyrics:'', snowflakeLink:'', vibe:'', motivation:'' };
  ['f-name','f-birth','f-lyrics','f-snow','f-vibe','f-motivation'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  ['err-name','err-birth','err-lyrics','err-snow','err-vibe','err-motivation'].forEach(id => {
    const el = document.getElementById(id); if (el) el.textContent = '';
  });
  goStepRaw(1);
}

// ===== APPLY PAGE INIT =====
async function initApplyPage() {
  selectedApplyAudition = null;
  document.getElementById('audition-select-screen').style.display = 'block';
  document.getElementById('form-steps-screen').style.display = 'none';
  resetForm();
  await renderApplyAuditionList();
}

async function renderApplyAuditionList() {
  const listEl = document.getElementById('audition-list');
  const noneEl = document.getElementById('audition-none');
  listEl.innerHTML = '<p style="font-size:0.85rem;color:var(--gray-dark);font-weight:300;padding:20px 0">불러오는 중...</p>';
  noneEl.style.display = 'none';

  try {
    const snap = await db.collection('auditionDefs').orderBy('createdAt', 'desc').get();
    const defs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    const now = new Date();

    // only show where now is within start~end OR upcoming
    const visible = defs.filter(d => {
      const end = d.endDate?.toDate?.();
      return !end || end >= now; // hide fully past ones
    });

    if (!visible.length) { listEl.innerHTML = ''; noneEl.style.display = 'block'; return; }

    listEl.innerHTML = visible.map(d => {
      const start = d.startDate?.toDate?.();
      const end = d.endDate?.toDate?.();
      const isOpen = start && end && now >= start && now <= end;
      const isUpcoming = start && now < start;
      const isClosed = !isOpen && !isUpcoming;
      const statusText = isOpen ? 'OPEN' : isUpcoming ? 'UPCOMING' : 'CLOSED';
      const statusClass = isOpen ? 'open' : isUpcoming ? 'upcoming' : 'closed';
      const periodStr = start && end
        ? `${fmtDate(start)} ~ ${fmtDate(end)}`
        : '기간 미정';
      return `
        <div class="audition-item${isClosed ? ' closed' : ''}" onclick="${isOpen ? `selectApplyAudition('${d.id}')` : ''}">
          <div class="ai-info">
            <span class="ai-name">${escHtml(d.name)}</span>
            <span class="ai-period">${periodStr}</span>
            <span class="ai-quota">2차 패스 인원: ${d.quota || '-'}명</span>
          </div>
          <div class="ai-right">
            <span class="ai-status ${statusClass}">${statusText}</span>
            ${isOpen ? '<span class="ai-arrow">→</span>' : ''}
          </div>
        </div>`;
    }).join('');
  } catch (e) {
    listEl.innerHTML = '<p style="font-size:0.85rem;color:var(--red);padding:20px 0">오류가 발생했습니다. 새로고침 해주세요.</p>';
  }
}

function selectApplyAudition(id) {
  const def = allAuditionDefs.find(d => d.id === id);
  // fallback: re-fetch from rendered data
  selectedApplyAudition = id;
  document.getElementById('selected-audition-name').textContent =
    def ? def.name : id;
  document.getElementById('audition-select-screen').style.display = 'none';
  document.getElementById('form-steps-screen').style.display = 'block';
  resetForm();
}

function backToAuditionSelect() {
  selectedApplyAudition = null;
  document.getElementById('audition-select-screen').style.display = 'block';
  document.getElementById('form-steps-screen').style.display = 'none';
}

// ===== STEP NAV =====
function goStep(n) {
  if (n === 2) {
    const name = document.getElementById('f-name').value.trim();
    const birth = document.getElementById('f-birth').value;
    const lyrics = document.getElementById('f-lyrics').value.trim();
    const snow = document.getElementById('f-snow').value.trim();
    setErr('err-name', !name ? '이름을 입력해 주세요.' : '');
    setErr('err-birth', !birth ? '출생 연도를 선택해 주세요.' : '');
    setErr('err-lyrics', !lyrics ? '가사를 작성해 주세요.' : '');
    if (!snow) setErr('err-snow', '눈사람 링크를 입력해 주세요.');
    else if (!/^https?:\/\/.+/.test(snow)) setErr('err-snow', '올바른 URL 형식으로 입력해 주세요. (https://...)');
    else setErr('err-snow', '');
    if (!name || !birth || !lyrics || !snow || !/^https?:\/\/.+/.test(snow)) return;
    formData.name = name; formData.birthYear = birth;
    formData.lyrics = lyrics; formData.snowflakeLink = snow;
    goStepRaw(2);
  } else if (n === 3) {
    const vibe = document.getElementById('f-vibe').value.trim();
    const motivation = document.getElementById('f-motivation').value.trim();
    setErr('err-vibe', !vibe ? '추구미를 입력해 주세요.' : '');
    setErr('err-motivation', !motivation ? '지원 동기를 작성해 주세요.' : '');
    if (!vibe || !motivation) return;
    formData.vibe = vibe; formData.motivation = motivation;
    renderSummary(); goStepRaw(3);
  } else { goStepRaw(n); }
}

function goStepRaw(n) {
  for (let i = 1; i <= 3; i++) {
    document.getElementById('step' + i).style.display = i === n ? 'block' : 'none';
    document.getElementById('prog' + i)?.classList.toggle('active', i <= n);
    if (i < 3) document.getElementById('pline' + i)?.classList.toggle('filled', i < n);
  }
  window.scrollTo(0, 0);
}

function setErr(id, msg) {
  const el = document.getElementById(id); if (el) el.textContent = msg;
}

// ===== SUMMARY =====
function renderSummary() {
  const rows = [
    ['이름', formData.name], ['출생 연도', formData.birthYear + '년'],
    ['눈사람 링크', formData.snowflakeLink], ['추구미', formData.vibe],
    ['가사', formData.lyrics, true], ['지원 동기', formData.motivation, true],
  ];
  document.getElementById('summary-box').innerHTML = rows.map(([k, v, pre]) => `
    <div class="summary-row">
      <span class="summary-key">${k}</span>
      ${pre ? `<pre class="summary-pre">${escHtml(v)}</pre>` : `<span class="summary-val">${escHtml(v)}</span>`}
    </div>`).join('');
}

// ===== SUBMIT =====
async function submitAudition() {
  if (!selectedApplyAudition) { alert('오디션을 선택해 주세요.'); return; }
  const btn = document.getElementById('submitBtn');
  btn.disabled = true; btn.textContent = '제출 중...';
  try {
    // re-check period
    const defSnap = await db.collection('auditionDefs').doc(selectedApplyAudition).get();
    if (!defSnap.exists) throw new Error('audition not found');
    const def = defSnap.data();
    const now = new Date();
    const start = def.startDate?.toDate?.();
    const end = def.endDate?.toDate?.();
    if (!start || !end || now < start || now > end) {
      alert('지원 기간이 아닙니다.'); btn.disabled = false; btn.textContent = '네 — 제출하기'; return;
    }
    await db.collection('auditions').add({
      auditionId: selectedApplyAudition,
      auditionName: def.name,
      name: formData.name, birthYear: Number(formData.birthYear),
      lyrics: formData.lyrics, snowflakeLink: formData.snowflakeLink,
      vibe: formData.vibe, motivation: formData.motivation,
      status: 'pending', round2Code: null, round2Link: null,
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
      statusChangedAt: firebase.firestore.FieldValue.serverTimestamp(),
    });
    showPage('complete');
  } catch (e) {
    alert('제출 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.');
    btn.disabled = false; btn.textContent = '네 — 제출하기';
  }
}

// ===== ROUND2 =====
async function checkCode() {
  const code = document.getElementById('r2-code').value.trim().toUpperCase();
  const resultEl = document.getElementById('code-result');
  const btn = document.getElementById('codeCheckBtn');
  setErr('err-code', ''); resultEl.innerHTML = '';
  if (!code) { setErr('err-code', '코드를 입력해 주세요.'); return; }
  if (code.length !== 4) { setErr('err-code', '코드는 4자리입니다.'); return; }
  btn.disabled = true; btn.textContent = '확인 중...';
  try {
    const snap = await db.collection('auditions')
      .where('round2Code', '==', code).where('status', '==', 'pass').get();
    if (snap.empty) {
      resultEl.innerHTML = `<div class="code-result-box result-error">일치하는 코드를 찾을 수 없습니다.<br>코드를 다시 확인해 주세요.</div>`;
    } else {
      const data = snap.docs[0].data();
      if (data.round2Link) {
        resultEl.innerHTML = `<div class="code-result-box result-success">
          <p class="result-label">면접 링크가 준비되었습니다.</p>
          <a href="${escHtml(data.round2Link)}" target="_blank" rel="noopener noreferrer" class="link-jump">
            면접 입장하기
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M2 7H12M12 7L7 2M12 7L7 12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </a></div>`;
      } else {
        resultEl.innerHTML = `<div class="code-result-box result-wait">코드가 확인되었습니다.<br>면접 링크는 곧 등록될 예정입니다.</div>`;
      }
    }
  } catch (e) { setErr('err-code', '오류가 발생했습니다. 잠시 후 다시 시도해 주세요.'); }
  finally { btn.disabled = false; btn.textContent = '확인'; }
}

// ===== ADMIN LOGIN =====
async function adminLogin() {
  const email = document.getElementById('l-email').value.trim();
  const pw = document.getElementById('l-pw').value;
  const btn = document.getElementById('loginBtn');
  setErr('err-login', '');
  if (!email || !pw) { setErr('err-login', '이메일과 비밀번호를 입력해 주세요.'); return; }
  btn.disabled = true; btn.textContent = '로그인 중...';
  try {
    await auth.signInWithEmailAndPassword(email, pw);
    showPage('admin');
  } catch (e) { setErr('err-login', '이메일 또는 비밀번호가 올바르지 않습니다.'); }
  finally { btn.disabled = false; btn.textContent = 'LOGIN'; }
}

async function adminLogout() { await auth.signOut(); showPage('home'); }

// ===== ADMIN TABS =====
function switchAdminTab(tab) {
  document.querySelectorAll('.admin-tab').forEach(t => t.classList.remove('active'));
  document.getElementById('tab-' + tab).classList.add('active');
  document.getElementById('admin-tab-auditions').style.display = tab === 'auditions' ? 'block' : 'none';
  document.getElementById('admin-tab-applicants').style.display = tab === 'applicants' ? 'block' : 'none';
  if (tab === 'applicants') populateApplicantAuditionFilter();
}

// ===== AUDITION DEFS LISTENER =====
function startAuditionDefsListener() {
  if (auditionDefsUnsub) return;
  auditionDefsUnsub = db.collection('auditionDefs').orderBy('createdAt', 'desc')
    .onSnapshot(snap => {
      allAuditionDefs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      renderAuditionsAdminList();
      document.getElementById('auditions-admin-loading').style.display = 'none';
    });
}

function renderAuditionsAdminList() {
  const listEl = document.getElementById('auditions-admin-list');
  const emptyEl = document.getElementById('auditions-admin-empty');
  if (!allAuditionDefs.length) {
    listEl.innerHTML = ''; emptyEl.style.display = 'block'; return;
  }
  emptyEl.style.display = 'none';
  const now = new Date();
  listEl.innerHTML = allAuditionDefs.map(d => {
    const start = d.startDate?.toDate?.();
    const end = d.endDate?.toDate?.();
    const isOpen = start && end && now >= start && now <= end;
    const isUpcoming = start && now < start;
    const statusText = isOpen ? 'OPEN' : isUpcoming ? 'UPCOMING' : 'CLOSED';
    const statusClass = isOpen ? 'open' : isUpcoming ? 'upcoming' : 'closed';
    return `<div class="aud-admin-row">
      <div>
        <div class="aar-name">${escHtml(d.name)} <span class="ai-status ${statusClass}" style="font-size:0.6rem;vertical-align:middle">${statusText}</span></div>
        <div class="aar-period">${start ? fmtDate(start) : '?'} ~ ${end ? fmtDate(end) : '?'}</div>
      </div>
      <div class="aar-quota">2차 패스 ${d.quota || '-'}명</div>
      <div class="aar-count" id="aud-count-${d.id}">지원자 -명</div>
      <div class="aar-btns">
        <button class="aar-btn" onclick="viewApplicantsOf('${d.id}')">지원자 보기</button>
        <button class="aar-btn" onclick="showEditAuditionModal('${d.id}')">수정</button>
        <button class="aar-btn danger" onclick="deleteAuditionDef('${d.id}')">삭제</button>
      </div>
    </div>`;
  }).join('');
  // load counts async
  allAuditionDefs.forEach(d => loadApplicantCount(d.id));
}

async function loadApplicantCount(auditionId) {
  try {
    const snap = await db.collection('auditions').where('auditionId','==',auditionId).get();
    const el = document.getElementById('aud-count-' + auditionId);
    if (el) el.textContent = `지원자 ${snap.size}명`;
  } catch(e) {}
}

function viewApplicantsOf(auditionId) {
  switchAdminTab('applicants');
  const sel = document.getElementById('applicant-audition-filter');
  // set value after populate
  populateApplicantAuditionFilter(auditionId);
}

// ===== CREATE / EDIT AUDITION MODAL =====
function showCreateAuditionModal() {
  editingAuditionId = null;
  document.getElementById('createAuditionTitle').textContent = '오디션 생성';
  document.getElementById('createAuditionBtn').textContent = '생성하기';
  document.getElementById('aud-name').value = '';
  document.getElementById('aud-start').value = '';
  document.getElementById('aud-end').value = '';
  document.getElementById('aud-quota').value = '';
  setErr('err-aud', '');
  document.getElementById('createAuditionModal').style.display = 'flex';
}

function showEditAuditionModal(id) {
  const d = allAuditionDefs.find(x => x.id === id);
  if (!d) return;
  editingAuditionId = id;
  document.getElementById('createAuditionTitle').textContent = '오디션 수정';
  document.getElementById('createAuditionBtn').textContent = '저장하기';
  document.getElementById('aud-name').value = d.name || '';
  document.getElementById('aud-start').value = d.startDate ? toDatetimeLocal(d.startDate.toDate()) : '';
  document.getElementById('aud-end').value = d.endDate ? toDatetimeLocal(d.endDate.toDate()) : '';
  document.getElementById('aud-quota').value = d.quota || '';
  setErr('err-aud', '');
  document.getElementById('createAuditionModal').style.display = 'flex';
}

async function saveAudition() {
  const name = document.getElementById('aud-name').value.trim();
  const startStr = document.getElementById('aud-start').value;
  const endStr = document.getElementById('aud-end').value;
  const quota = parseInt(document.getElementById('aud-quota').value);
  setErr('err-aud', '');
  if (!name) { setErr('err-aud', '오디션 명을 입력해 주세요.'); return; }
  if (!startStr) { setErr('err-aud', '시작일을 입력해 주세요.'); return; }
  if (!endStr) { setErr('err-aud', '마감일을 입력해 주세요.'); return; }
  if (new Date(startStr) >= new Date(endStr)) { setErr('err-aud', '마감일은 시작일보다 늦어야 합니다.'); return; }
  if (!quota || quota < 1) { setErr('err-aud', '2차 패스 인원을 1명 이상 입력해 주세요.'); return; }
  const btn = document.getElementById('createAuditionBtn');
  btn.disabled = true; btn.textContent = '저장 중...';
  try {
    const data = {
      name,
      startDate: firebase.firestore.Timestamp.fromDate(new Date(startStr)),
      endDate: firebase.firestore.Timestamp.fromDate(new Date(endStr)),
      quota,
    };
    if (editingAuditionId) {
      await db.collection('auditionDefs').doc(editingAuditionId).update(data);
    } else {
      data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
      await db.collection('auditionDefs').add(data);
    }
    closeModal('createAuditionModal');
  } catch (e) { setErr('err-aud', '저장 중 오류가 발생했습니다.'); }
  finally { btn.disabled = false; btn.textContent = editingAuditionId ? '저장하기' : '생성하기'; }
}

async function deleteAuditionDef(id) {
  const d = allAuditionDefs.find(x => x.id === id);
  if (!confirm(`"${d?.name}" 오디션을 삭제하시겠습니까?\n지원자 데이터는 삭제되지 않습니다.`)) return;
  await db.collection('auditionDefs').doc(id).delete();
}

// ===== APPLICANT FILTER =====
function populateApplicantAuditionFilter(selectId) {
  const sel = document.getElementById('applicant-audition-filter');
  sel.innerHTML = '<option value="">오디션 선택...</option>' +
    allAuditionDefs.map(d => `<option value="${d.id}"${d.id === selectId ? ' selected' : ''}>${escHtml(d.name)}</option>`).join('');
  if (selectId) {
    currentAuditionId = selectId;
    loadApplicantsForAudition(selectId);
  } else {
    // clear table
    allAuditions = [];
    renderStats(); renderTable();
    document.getElementById('tableLoading').style.display = 'none';
  }
}

function onApplicantAuditionChange() {
  const id = document.getElementById('applicant-audition-filter').value;
  currentAuditionId = id || null;
  if (id) loadApplicantsForAudition(id);
  else { allAuditions = []; renderStats(); renderTable(); }
}

function loadApplicantsForAudition(auditionId) {
  if (applicantUnsub) { applicantUnsub(); applicantUnsub = null; }
  document.getElementById('tableLoading').style.display = 'block';
  document.getElementById('tableEmpty').style.display = 'none';
  applicantUnsub = db.collection('auditions')
    .where('auditionId', '==', auditionId)
    .orderBy('createdAt', 'desc')
    .onSnapshot(snap => {
      allAuditions = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      document.getElementById('tableLoading').style.display = 'none';
      autoDeleteExpired();
      renderStats(); renderTable();
    });
}

// ===== AUTO DELETE =====
function autoDeleteExpired() {
  const now = Date.now();
  allAuditions.forEach(async a => {
    if (!a.statusChangedAt) return;
    const ms = a.statusChangedAt.toDate?.()?.getTime?.() || 0;
    const days = (now - ms) / 86400000;
    if (a.status === 'fail' && days >= 1) await db.collection('auditions').doc(a.id).delete();
    if (a.status === 'hold' && days >= 3) await db.collection('auditions').doc(a.id).delete();
  });
}

// ===== STATS =====
function renderStats() {
  const counts = { all: allAuditions.length, pending: 0, pass: 0, hold: 0, fail: 0 };
  allAuditions.forEach(a => { if (counts[a.status] !== undefined) counts[a.status]++; });
  const labels = { all:'전체', pending:'미처리', pass:'합격', hold:'보류', fail:'불합격' };
  document.getElementById('statsBar').innerHTML = Object.entries(labels).map(([k, label]) =>
    `<button class="stat-card${currentFilter===k?' stat-active':''}" onclick="setFilter('${k}')">
      <span class="stat-count">${counts[k]}</span>
      <span class="stat-label">${label}</span>
    </button>`).join('');
}

function setFilter(f) { currentFilter = f; renderStats(); renderTable(); }

// ===== TABLE =====
function renderTable() {
  const search = document.getElementById('searchInput')?.value?.toLowerCase() || '';
  const filtered = allAuditions.filter(a =>
    (currentFilter === 'all' || a.status === currentFilter) &&
    (!search || a.name?.toLowerCase().includes(search))
  );
  document.getElementById('resultCount').textContent = filtered.length + '건';
  const tbody = document.getElementById('tableBody');
  const empty = document.getElementById('tableEmpty');
  if (!filtered.length) { tbody.innerHTML = ''; empty.style.display = 'block'; return; }
  empty.style.display = 'none';
  const sl = { pass:'합격', hold:'보류', fail:'불합격', pending:'미처리' };
  const sc = { pass:'s-pass', hold:'s-hold', fail:'s-fail', pending:'s-pending' };
  tbody.innerHTML = filtered.map(a => `
    <tr onclick="openDetailModal('${a.id}')">
      <td class="name-cell">${escHtml(a.name)}</td>
      <td>${a.birthYear}년</td>
      <td>${a.createdAt?.toDate?.()?.toLocaleDateString('ko-KR') || '-'}</td>
      <td><span class="status-badge ${sc[a.status]}">${sl[a.status]}</span></td>
      <td>${a.round2Code ? `<span class="code-chip">${a.round2Code}</span>` : '<span class="no-code">—</span>'}</td>
      <td onclick="event.stopPropagation()">
        <div class="quick-btns">
          <button class="quick-btn q-pass${a.status==='pass'?' qa':''}" onclick="quickStatus('${a.id}','pass')" title="합격">합</button>
          <button class="quick-btn q-hold${a.status==='hold'?' qa':''}" onclick="quickStatus('${a.id}','hold')" title="보류">보</button>
          <button class="quick-btn q-fail${a.status==='fail'?' qa':''}" onclick="quickStatus('${a.id}','fail')" title="불합격">불</button>
        </div>
      </td>
    </tr>`).join('');
}

async function quickStatus(id, status) {
  const data = { status, statusChangedAt: firebase.firestore.FieldValue.serverTimestamp() };
  const item = allAuditions.find(a => a.id === id);
  if (status === 'pass' && item && !item.round2Code) data.round2Code = generateCode();
  await db.collection('auditions').doc(id).update(data);
}

// ===== DETAIL MODAL =====
function openDetailModal(id) {
  currentModalId = id;
  const a = allAuditions.find(x => x.id === id);
  if (a) { populateModal(a); document.getElementById('detailModal').style.display = 'flex'; }
}

useEffect_applicantsSync: {
  // keep selected modal in sync — done via re-populateModal in onSnapshot cycle
}

function populateModal(a) {
  const sl = { pass:'합격', hold:'보류', fail:'불합격', pending:'미처리' };
  const sc = { pass:'s-pass', hold:'s-hold', fail:'s-fail', pending:'s-pending' };
  const date = a.createdAt?.toDate?.()?.toLocaleDateString('ko-KR') || '-';
  document.getElementById('m-status-badge').textContent = sl[a.status];
  document.getElementById('m-status-badge').className = 'status-badge ' + sc[a.status];
  document.getElementById('m-name').textContent = a.name;
  document.getElementById('m-meta').textContent = `${a.birthYear}년생 · ${date} 접수`;
  document.getElementById('m-snow').textContent = a.snowflakeLink;
  document.getElementById('m-snow').href = a.snowflakeLink;
  document.getElementById('m-vibe').textContent = a.vibe;
  document.getElementById('m-lyrics').textContent = a.lyrics;
  document.getElementById('m-motivation').textContent = a.motivation;
  document.querySelectorAll('.status-change-btn').forEach(b => b.classList.remove('active'));
  const map = { pass:'.pass-btn', hold:'.hold-btn', fail:'.fail-btn', pending:'.pending-btn' };
  document.querySelector(map[a.status])?.classList.add('active');
  const r2 = document.getElementById('round2Section');
  if (a.status === 'pass') {
    r2.style.display = 'block';
    document.getElementById('m-code').textContent = a.round2Code || '—';
    document.getElementById('m-link-input').value = a.round2Link || '';
    document.getElementById('m-saved-link').innerHTML = a.round2Link
      ? `현재: <a href="${escHtml(a.round2Link)}" target="_blank">${escHtml(a.round2Link)}</a>` : '';
  } else { r2.style.display = 'none'; }
}

async function changeStatus(status) {
  if (!currentModalId) return;
  const item = allAuditions.find(a => a.id === currentModalId);
  const data = { status, statusChangedAt: firebase.firestore.FieldValue.serverTimestamp() };
  if (status === 'pass' && item && !item.round2Code) data.round2Code = generateCode();
  await db.collection('auditions').doc(currentModalId).update(data);
  populateModal({ ...item, ...data, statusChangedAt: { toDate: () => new Date() } });
}

async function saveLink() {
  const link = document.getElementById('m-link-input').value.trim();
  if (!link || !/^https?:\/\/.+/.test(link)) { alert('올바른 URL을 입력해 주세요. (https://...)'); return; }
  await db.collection('auditions').doc(currentModalId).update({ round2Link: link });
  document.getElementById('m-saved-link').innerHTML =
    `현재: <a href="${escHtml(link)}" target="_blank">${escHtml(link)}</a>`;
}

async function deleteApplicant() {
  const a = allAuditions.find(x => x.id === currentModalId);
  if (!confirm(`${a?.name}님의 지원서를 삭제하시겠습니까?`)) return;
  await db.collection('auditions').doc(currentModalId).delete();
  closeModal('detailModal');
}

// ===== PASSWORD =====
function showPwModal() {
  ['pw-current','pw-new','pw-confirm'].forEach(id => document.getElementById(id).value = '');
  setErr('err-pw', '');
  document.getElementById('pwModal').style.display = 'flex';
}

async function changePassword() {
  const cur = document.getElementById('pw-current').value;
  const next = document.getElementById('pw-new').value;
  const confirm = document.getElementById('pw-confirm').value;
  setErr('err-pw', '');
  if (!cur || !next || !confirm) { setErr('err-pw', '모든 필드를 입력해 주세요.'); return; }
  if (next !== confirm) { setErr('err-pw', '새 비밀번호가 일치하지 않습니다.'); return; }
  if (next.length < 6) { setErr('err-pw', '비밀번호는 6자 이상이어야 합니다.'); return; }
  try {
    const user = auth.currentUser;
    const cred = firebase.auth.EmailAuthProvider.credential(user.email, cur);
    await user.reauthenticateWithCredential(cred);
    await user.updatePassword(next);
    document.getElementById('pwModalBody').innerHTML =
      `<p class="success-msg">비밀번호가 성공적으로 변경되었습니다.</p>
       <button class="save-btn" style="width:100%;padding:13px" onclick="closeModal('pwModal')">닫기</button>`;
  } catch (e) { setErr('err-pw', '현재 비밀번호가 올바르지 않거나 오류가 발생했습니다.'); }
}

// ===== MODAL HELPERS =====
function closeModal(id) {
  document.getElementById(id).style.display = 'none';
  if (id === 'detailModal') currentModalId = null;
}
function overlayClose(e, id) { if (e.target === e.currentTarget) closeModal(id); }

// ===== UTILS =====
function generateCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}
function escHtml(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
function fmtDate(d) {
  return `${d.getFullYear()}.${String(d.getMonth()+1).padStart(2,'0')}.${String(d.getDate()).padStart(2,'0')}`;
}
function toDatetimeLocal(d) {
  const pad = n => String(n).padStart(2,'0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

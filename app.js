'use strict';

const CFG = window.LAPKIN_CONFIG || {};
const STORAGE_KEY = 'lapkin2026_gh_session_v2';

let AUTH = null;
let STATE = null;
let EV_MODE = 'UPLOAD';
let TOAST_TIMER = null;
let VERIF_FILTER_STATUS = 'ALL';
let VERIF_FILTER_UNIT = 'ALL';
let VERIF_PAGE = 1;
const VERIF_PAGE_SIZE = 10;
let INPUT_PAGE = 1;
const INPUT_PAGE_SIZE = 10;
let ACTIVE_WS_KODE = null;
let ACTIVE_WS_STEP = 1;
let ACTIVE_WS_CAN_EDIT = false;
let WS_DIRTY = false;
let ACTIVE_TAB = 'dashboard';
let DASH_GAP_UNIT = 'ALL';
let WS_FILTERED_CODES = [];
let ACTIVE_LAPKIN_TAB = 'A';
let ACTIVE_LAPKIN_IDX = 0;
let LKE_PIC_FILTER = 'ALL';
let BOOT_INFO = null;

const TAB_TITLES = {
  dashboard: 'Ringkasan Kinerja & Evidence',
  input: 'Input & Evidence Indikator',
  verifikasi: 'Verifikasi Data Kinerja',
  lapkin: 'Bantu Isi Lapkin — Matriks Lampiran III & Narasi Bab III',
  lke: 'Checklist LKE SAKIP 2026',
  admin: 'Admin, Akses Operator & Audit Trail',
};

const TAB_SUBS = {
  dashboard: 'Pantauan Pengumpulan Evidence & Penyusunan LKjIP 2026 — KPU Kota Singkawang',
  input: 'Pilih 1 indikator di tabel untuk mengunggah bukti dukung dan mengisi capaian.',
  verifikasi: 'Pengendalian Kualitas Tingkat Pertama — Lampiran II Surat Sekjen 4421/PR.03.1-SD/01/2026.',
  lapkin: 'Salin Tabel A, Tabel B (Renstra 2029), Tabel C (Efisiensi PMK 214), & draf narasi Bab III.',
  lke: 'Checklist kelengkapan LKE SAKIP 2026 & penutupan rekomendasi LHE Inspektorat RI.',
  admin: 'Pengaturan Drive, persetujuan operator baru, reset PIN, & Audit Trail lengkap.',
};

// ---------------- UTILITIES & SECURITY ----------------
function valOf(id, fallback) {
  const el = document.getElementById(id);
  return el ? el.value : (fallback !== undefined ? fallback : '');
}

function esc(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escJs(s) {
  return esc(String(s === null || s === undefined ? '' : s)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r?\n/g, ' '));
}

function safeHref(url) {
  const s = String(url || '').trim();
  return /^https?:\/\//i.test(s) ? esc(s) : '#';
}

function fmtRp(n) {
  const num = Number(n);
  if (!num || isNaN(num)) return 'Rp 0';
  return 'Rp ' + num.toLocaleString('id-ID');
}

function showToast(msg, ms) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.style.display = 'block';
  if (TOAST_TIMER) clearTimeout(TOAST_TIMER);
  TOAST_TIMER = setTimeout(() => { el.style.display = 'none'; }, ms || 3600);
}

function saveSessionLocal(email, token) {
  AUTH = { email: email, token: token };
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(AUTH)); } catch (e) {}
}

function clearSessionLocal() {
  AUTH = null;
  try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
}

function loadSessionLocal() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

async function apiCall(action, payload) {
  const apiUrl = (CFG.API_URL || '').trim();
  if (!apiUrl || apiUrl.indexOf('http') !== 0) {
    throw new Error('API_URL belum diisi di file config.js.');
  }
  const res = await fetch(apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: action,
      auth: AUTH,
      payload: payload || {},
    }),
  });
  if (!res.ok) {
    throw new Error('HTTP Error ' + res.status + ' dari server Apps Script.');
  }
  const json = await res.json();
  if (!json || json.ok === false) {
    throw new Error((json && json.error) || 'Permintaan gagal diproses server.');
  }
  return json.data;
}

// ---------------- SURAT 4421 CALCULATIONS ----------------
function getKarakteristik(m) {
  if (m && m.karakteristik) return String(m.karakteristik);
  const sat = String((m && m.satuan) || '').toLowerCase();
  if (sat === 'predikat' || sat === 'nilai') return 'Indeks';
  return 'Positif';
}

function parseNumericFromText(txt) {
  if (txt === null || txt === undefined || txt === '') return NaN;
  if (typeof txt === 'number') return txt;
  const s = String(txt).replace(',', '.').match(/-?\d+(\.\d+)?/);
  return s ? Number(s[0]) : NaN;
}

const SAKIP_RANGES = [
  { grade: 'AA', min: 90, minInclusive: false, max: 100, label: 'AA — Sangat Memuaskan (>90–100)' },
  { grade: 'A',  min: 80, minInclusive: false, max: 90,  label: 'A — Memuaskan (>80–90)' },
  { grade: 'BB', min: 70, minInclusive: false, max: 80,  label: 'BB — Sangat Baik (>70–80)' },
  { grade: 'B',  min: 60, minInclusive: false, max: 70,  label: 'B — Baik (>60–70)' },
  { grade: 'CC', min: 50, minInclusive: false, max: 60,  label: 'CC — Cukup (>50–60)' },
  { grade: 'C',  min: 30, minInclusive: false, max: 50,  label: 'C — Kurang (>30–50)' },
  { grade: 'D',  min: 0,  minInclusive: true,  max: 30,  label: 'D — Sangat Kurang (0–30)' },
];

function findSakipGradeByScore(score) {
  if (isNaN(score)) return null;
  if (score > 100) return SAKIP_RANGES[0];
  if (score <= 0) return SAKIP_RANGES[SAKIP_RANGES.length - 1];
  return SAKIP_RANGES.find((r) => (r.minInclusive ? score >= r.min : score > r.min) && score <= r.max) || SAKIP_RANGES[SAKIP_RANGES.length - 1];
}

function findSakipGradeByText(txt) {
  const m = String(txt || '').toUpperCase().match(/\b(AA|BB|CC|A|B|C|D)\b/);
  if (!m) return null;
  return SAKIP_RANGES.find((r) => r.grade === m[1]) || null;
}

function computePredikatPct(m, cap) {
  const targetRange = findSakipGradeByText(m && m.target_2026) || SAKIP_RANGES.find((r) => r.grade === 'BB');
  const minThreshold = Number((m && m.target_numerik) || 0) > 0 ? Number(m.target_numerik) : (targetRange.min + 0.01);
  const rawNum = cap && cap.realisasi_numerik !== '' && cap.realisasi_numerik !== undefined && cap.realisasi_numerik !== null
    ? Number(cap.realisasi_numerik)
    : parseNumericFromText(cap && cap.realisasi_teks);

  let score = rawNum;
  let gradeObj = !isNaN(score) ? findSakipGradeByScore(score) : null;
  if (!gradeObj) {
    gradeObj = findSakipGradeByText(cap && cap.realisasi_teks);
    if (gradeObj) {
      score = gradeObj.grade === targetRange.grade ? targetRange.max : (gradeObj.min + gradeObj.max) / 2;
    }
  }
  if (isNaN(score) || !gradeObj) return { pct: NaN, sakipGrade: '' };

  const inTargetRange = (targetRange.minInclusive ? score >= targetRange.min : score > targetRange.min) && score <= targetRange.max;
  let pct;
  if (inTargetRange) {
    pct = 100;
  } else if (score > targetRange.max) {
    pct = Math.round((score / targetRange.max) * 10000) / 100;
  } else {
    pct = Math.min(99.99, Math.round((score / minThreshold) * 10000) / 100);
  }
  return { pct: pct, sakipGrade: gradeObj.grade };
}

function computePerformance(m, cap) {
  const targetNum = Number((m && m.target_numerik) || 0);
  const karakter = getKarakteristik(m);
  const satLower = String((m && m.satuan) || '').toLowerCase();
  if (!cap) {
    return { pct: null, pctDisplay: '-', predikat: 'Belum Diisi', badgeClass: 'b-muted', over110: false };
  }
  if (targetNum === 0) {
    return {
      pct: null,
      pctDisplay: 'tidak dapat dihitung/tidak tersedia',
      predikat: 'Tidak Dapat Dihitung (Target 0)',
      badgeClass: 'b-muted',
      over110: false,
    };
  }

  let pct = NaN;
  let sakipGrade = '';

  if (satLower === 'predikat') {
    const pRes = computePredikatPct(m, cap);
    pct = pRes.pct;
    sakipGrade = pRes.sakipGrade;
  } else {
    pct = cap.capaian_persen !== '' && cap.capaian_persen !== undefined && cap.capaian_persen !== null
      ? Number(cap.capaian_persen)
      : NaN;

    if (isNaN(pct)) {
      const rNum = cap.realisasi_numerik !== '' && cap.realisasi_numerik !== undefined && cap.realisasi_numerik !== null
        ? Number(cap.realisasi_numerik)
        : parseNumericFromText(cap.realisasi_teks);
      if (!isNaN(rNum)) {
        pct = karakter.toLowerCase() === 'negatif'
          ? (2 - (rNum / targetNum)) * 100
          : (rNum / targetNum) * 100;
        pct = Math.round(pct * 100) / 100;
      }
    }
  }

  if (isNaN(pct)) {
    return { pct: null, pctDisplay: 'tidak dapat dihitung/tidak tersedia', predikat: 'Belum Terukur', badgeClass: 'b-muted', over110: false };
  }

  let predikat = 'Kurang Berhasil';
  let badgeClass = 'b-err';
  if (pct > 100) {
    predikat = 'Sangat Berhasil';
    badgeClass = 'b-ok';
  } else if (pct >= 85) {
    predikat = 'Berhasil';
    badgeClass = 'b-info';
  } else if (pct >= 70) {
    predikat = 'Cukup Berhasil';
    badgeClass = 'b-warn';
  }

  return {
    pct: pct,
    pctDisplay: pct + '%',
    predikat: predikat,
    sakipGrade: sakipGrade,
    badgeClass: badgeClass,
    over110: pct > 110,
  };
}

/**
 * Formula Efisiensi PMK 214/PMK.02/2017:
 * E = [ Sum((PA_i * min(CK_i, 1)) - RA_i) / Sum(PA_i * min(CK_i, 1)) ] * 100%
 */
function computeEfficiencyPMK(rows) {
  let sumPaCk = 0;
  let sumPa = 0;
  let sumRa = 0;
  let sumPct = 0;
  let countPct = 0;

  rows.forEach(({ pagu, realAngg, pct }) => {
    const pa = Number(pagu || 0);
    const ra = Number(realAngg || 0);
    const ck = pct !== null && !isNaN(pct) ? Math.min(pct / 100, 1.0) : 0;
    if (pa > 0) {
      sumPa += pa;
      sumRa += ra;
      sumPaCk += pa * ck;
    }
    if (pct !== null && !isNaN(pct)) {
      sumPct += pct;
      countPct += 1;
    }
  });

  const avgPct = countPct > 0 ? Math.round((sumPct / countPct) * 100) / 100 : null;
  const serapanPct = sumPa > 0 ? Math.round((sumRa / sumPa) * 10000) / 100 : null;
  if (sumPa <= 0 || sumPaCk <= 0) {
    return { pagu: sumPa, real: sumRa, serapanPct: serapanPct, avgPct: avgPct, effPct: null, kategori: '-', anomali: false };
  }
  const eff = Math.round(((sumPaCk - sumRa) / sumPaCk) * 10000) / 100;
  const anomali = (serapanPct !== null && serapanPct > 90 && avgPct !== null && avgPct < 85);
  return {
    pagu: sumPa,
    real: sumRa,
    serapanPct: serapanPct,
    avgPct: avgPct,
    effPct: eff,
    kategori: eff >= 0 ? 'Efisien' : 'Tidak Efisien',
    anomali: anomali,
  };
}

// ---------------- LANDING PAGE & AUTH ----------------
function setHeroMode(mode) {
  const isEv = mode !== 'LKJIP';
  const btnEv = document.getElementById('heroModeEvidence');
  const btnLk = document.getElementById('heroModeLkijp');
  if (btnEv) btnEv.classList.toggle('active', isEv);
  if (btnLk) btnLk.classList.toggle('active', !isEv);
  const ul = document.getElementById('heroBullets');
  if (!ul) return;
  if (isEv) {
    ul.innerHTML = `
      <li><span class="hero-bullet-icon">&#10003;</span><span>Pengumpulan bukti dukung 49 Indikator Kinerja PK 2026 terintegrasi langsung dengan folder Google Drive masing-masing subbagian.</span></li>
      <li><span class="hero-bullet-icon">&#10003;</span><span>Unggah file dengan nama bebas dari komputer lalu lengkapi keterangan dokumen; sistem menamai ulang otomatis secara seragam.</span></li>
      <li><span class="hero-bullet-icon">&#10003;</span><span>Kendali mutu berjenjang, perhitungan predikat capaian otomatis, serta pemenuhan rekomendasi LHE Inspektorat Utama.</span></li>`;
  } else {
    ul.innerHTML = `
      <li><span class="hero-bullet-icon">&#10003;</span><span>Selaras PK 2026 &amp; SE KPU No. 26/2026 dengan kurun waktu pengukuran TA 2026, tren 2024&ndash;2025, serta standar KPU RI.</span></li>
      <li><span class="hero-bullet-icon">&#10003;</span><span>Otomatisasi Matriks Lampiran III (Tabel A, B Renstra 2029, C Efisiensi PMK 214) dan draf narasi Bab III siap salin ke Word.</span></li>
      <li><span class="hero-bullet-icon">&#10003;</span><span>Pemantauan Checklist LKE SAKIP per PIC subbagian dan tindak lanjut 4 rekomendasi LHE Inspektorat Utama 2025.</span></li>`;
  }
}

function setLandingFilter(cat, btn) {
  document.querySelectorAll('#landingFilterPills .pill-tab').forEach((b) => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  document.querySelectorAll('.landing-res-card').forEach((card) => {
    const c = card.getAttribute('data-lcat');
    card.classList.toggle('hidden', cat !== 'ALL' && c !== cat);
  });
}

function openAuthModal(mode) {
  switchAuthTab(mode || 'LOGIN');
  document.getElementById('authFeedback').innerHTML = '';
  document.getElementById('authModal').classList.add('open');
  setTimeout(() => {
    const targetId = mode === 'REQUEST' ? 'reqNama' : 'loginEmail';
    const el = document.getElementById(targetId);
    if (el) el.focus();
  }, 80);
}

function formatDayCountdown(year, monthIdx, day) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(year, monthIdx, day);
  const diff = Math.round((target - today) / 86400000);
  if (diff > 1) return { diff, text: `${diff} hari lagi`, cls: diff <= 14 ? '' : 'is-muted' };
  if (diff === 1) return { diff, text: 'Besok', cls: '' };
  if (diff === 0) return { diff, text: 'Hari ini!', cls: '' };
  return { diff, text: `Lewat ${Math.abs(diff)} hr`, cls: '' };
}

function renderDeadlineNotices() {
  const items = [
    { label: 'Subbag Maks.', dateStr: '10 Jan 2027', cd: formatDayCountdown(2027, 0, 10) },
    { label: 'Reviu Maks.', dateStr: '15 Jan 2027', cd: formatDayCountdown(2027, 0, 15) },
    { label: 'Kirim Prov.', dateStr: '20 Jan 2027', cd: formatDayCountdown(2027, 0, 20) },
  ];
  const sideEl = document.getElementById('sidebarDeadlineList');
  if (sideEl) {
    sideEl.innerHTML = items.map((it) => `
      <div class="deadline-row">
        <div>
          <div style="font-size:10.5px;color:var(--ink-muted);line-height:1.2;">${esc(it.label)}</div>
          <span class="dl-date">${esc(it.dateStr)}</span>
        </div>
        <span class="deadline-pill ${it.cd.cls}">${esc(it.cd.text)}</span>
      </div>`).join('');
  }
  const annEl = document.getElementById('landingAnnounceText');
  if (annEl) {
    annEl.innerHTML = `<strong>Segera Input (TA 2026):</strong> Batas maksimal subbagian <strong>10 Jan 2027</strong> (${esc(items[0].cd.text)}) &bull; Batas verifikasi <strong>15 Jan 2027</strong> (${esc(items[1].cd.text)})`;
  }
  const cardEl = document.getElementById('landingDeadlineCardText');
  if (cardEl) {
    cardEl.innerHTML = `Segera input sekarang, jangan menunggu batas akhir. Batas maksimal Subbagian: <strong>10 Jan 2027</strong> (${esc(items[0].cd.text)}) &bull; Reviu: <strong>15 Jan 2027</strong> (${esc(items[1].cd.text)}) &bull; Kirim Prov: <strong>20 Jan 2027</strong> (${esc(items[2].cd.text)}).`;
  }
}

function renderLandingView() {
  renderDeadlineNotices();
  const loggedIn = !!(STATE && STATE.user);
  const pkUrl = CFG.PK_DRIVE_URL ? safeHref(CFG.PK_DRIVE_URL) : '#';
  const navPk = document.getElementById('navLandingPk');
  const cardPk = document.getElementById('cardPkDrive');
  if (navPk) navPk.href = pkUrl;
  if (cardPk) cardPk.href = pkUrl;

  const rootId = loggedIn
    ? ((STATE && STATE.config && STATE.config.ROOT_DRIVE_FOLDER_ID) || (BOOT_INFO && BOOT_INFO.rootDriveId) || '')
    : '';
  const navDrive = document.getElementById('navLandingDrive');
  const cardDriveWrap = document.getElementById('cardDriveWrap');
  if (rootId) {
    const dUrl = `https://drive.google.com/drive/folders/${esc(rootId)}`;
    if (navDrive) {
      navDrive.href = dUrl;
      navDrive.classList.remove('hidden');
    }
    if (cardDriveWrap) {
      cardDriveWrap.innerHTML = `<a href="${dUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">Buka Folder Drive &rarr;</a>`;
    }
  } else {
    if (navDrive) navDrive.classList.add('hidden');
    if (cardDriveWrap) {
      cardDriveWrap.innerHTML = loggedIn
        ? `<span class="muted">Folder Drive belum diinisialisasi Admin.</span>`
        : `<button type="button" class="btn btn-sm" onclick="openAuthModal('LOGIN')">Masuk untuk Membuka Drive</button>`;
    }
  }

  const authRight = document.getElementById('landingAuthRight');
  const heroCta = document.getElementById('heroCtaRow');
  const hint = document.getElementById('landingStatusHint');

  if (loggedIn) {
    const u = STATE.user;
    if (authRight) {
      authRight.innerHTML = `
        <span class="landing-user-pill">
          <span class="avatar-sm" style="width:24px;height:24px;font-size:10px;">${esc(getInitials(u.nama))}</span>
          <span>${esc(u.nama)} &bull; ${esc(u.unit)}</span>
        </span>
        <button type="button" class="btn-pill-dark" onclick="returnToDashboard()">Buka Dashboard &rarr;</button>
        <button type="button" class="btn-ghost-nav" onclick="logoutPortal()">Keluar</button>`;
    }
    if (heroCta) {
      heroCta.innerHTML = `
        <button type="button" class="btn-pill-red" onclick="returnToDashboard()">Masuk ke Dashboard &rarr;</button>
        <button type="button" class="btn-pill-dark" style="background:#fff;color:#111827;border-color:#d4d4dc;" onclick="handleLandingUnitClick()">Buka Input &amp; Evidence</button>`;
    }
    if (hint) {
      hint.innerHTML = `Aktif sebagai <strong>${esc(u.nama)}</strong> (${esc(u.unit)}). Pilih <em>Buka Dashboard</em> atau langsung klik kartu subbagian.`;
    }
  } else {
    if (authRight) {
      authRight.innerHTML = `
        <button type="button" class="btn-ghost-nav" onclick="openAuthModal('REQUEST')">Minta Akses</button>
        <button type="button" class="btn-pill-dark" onclick="openAuthModal('LOGIN')">Masuk Portal</button>`;
    }
    if (heroCta) {
      heroCta.innerHTML = `
        <button type="button" class="btn-pill-red" onclick="openAuthModal('LOGIN')">Masuk ke Portal</button>
        <button type="button" class="btn-pill-dark" style="background:#fff;color:#111827;border-color:#d4d4dc;" onclick="openAuthModal('REQUEST')">Minta Akses Subbagian</button>`;
    }
    if (hint) {
      hint.textContent = 'Klik Masuk Portal di kanan atas untuk mulai mengunggah evidence.';
    }
  }
}

async function openLandingView() {
  if (!(await guardUnsavedWorkspace())) return;
  renderLandingView();
  document.getElementById('appShell').classList.add('hidden');
  document.getElementById('landingView').classList.remove('hidden');
  toggleSidebar(false);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function returnToDashboard() {
  if (!STATE || !STATE.user) return openAuthModal('LOGIN');
  document.getElementById('landingView').classList.add('hidden');
  document.getElementById('appShell').classList.remove('hidden');
  const dashBtn = document.querySelector('.nav-item[data-tab="dashboard"]');
  switchTab('dashboard', dashBtn);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function handleLandingUnitClick(unit) {
  if (!STATE || !STATE.user) return openAuthModal('LOGIN');
  document.getElementById('landingView').classList.add('hidden');
  document.getElementById('appShell').classList.remove('hidden');
  if (unit) {
    jumpToUnit(unit);
  } else {
    const inpBtn = document.querySelector('.nav-item[data-tab="input"]');
    switchTab('input', inpBtn);
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function switchAuthTab(mode) {
  document.getElementById('authFeedback').innerHTML = '';
  document.getElementById('authTabLogin').classList.toggle('active', mode === 'LOGIN');
  document.getElementById('authTabReq').classList.toggle('active', mode === 'REQUEST');
  document.getElementById('authLoginBox').classList.toggle('hidden', mode !== 'LOGIN');
  document.getElementById('authRequestBox').classList.toggle('hidden', mode !== 'REQUEST');
}

function setAuthFeedback(type, msg) {
  const cls = type === 'ok' ? 'alert-ok' : 'alert-err';
  document.getElementById('authFeedback').innerHTML = `<div class="alert ${cls}">${esc(msg)}</div>`;
}

async function doLogin() {
  const email = document.getElementById('loginEmail').value.trim();
  const pin = document.getElementById('loginPin').value.trim();
  if (!email || !pin) return setAuthFeedback('err', 'Email Gmail dan PIN wajib diisi.');
  document.getElementById('authFeedback').innerHTML = '';
  const btn = document.getElementById('btnLoginSubmit');
  btn.disabled = true;
  btn.textContent = 'Memeriksa...';
  try {
    const res = await apiCall('login', { email: email, pin: pin });
    saveSessionLocal(res.email, res.sessionToken);
    STATE = res.data;
    enterApp();
    showToast('Selamat datang, ' + STATE.user.nama + '.');
  } catch (err) {
    setAuthFeedback('err', err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Masuk ke Portal';
  }
}

async function submitPublicRequest() {
  const nama = document.getElementById('reqNama').value.trim();
  const email = document.getElementById('reqEmail').value.trim().toLowerCase();
  const unit = document.getElementById('reqUnit').value;
  const pin = document.getElementById('reqPin').value.trim();
  const ket = document.getElementById('reqKet').value.trim();
  if (!nama || !email || pin.length < 4) {
    return setAuthFeedback('err', 'Nama lengkap, Email Gmail, dan PIN (min. 4 karakter) wajib diisi.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return setAuthFeedback('err', 'Masukkan alamat email Gmail yang valid.');
  }
  const btn = document.getElementById('btnSubmitReq');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Mengirim...';
  }
  showToast('Mengirim permintaan akses...');
  try {
    const res = await apiCall('submitAccessRequest', { nama: nama, email: email, unit: unit, pin: pin, keterangan: ket });
    setAuthFeedback('ok', res.message);
    document.getElementById('reqNama').value = '';
    document.getElementById('reqEmail').value = '';
    document.getElementById('reqPin').value = '';
    document.getElementById('reqKet').value = '';
  } catch (err) {
    setAuthFeedback('err', err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Kirim Permintaan Akses';
    }
  }
}

async function logoutPortal(skipConfirm) {
  if (!skipConfirm) {
    const ok = await openAppConfirm({
      title: 'Konfirmasi Keluar',
      msg: 'Apakah Anda yakin ingin keluar dari Portal LAPKIN 2026?',
      detail: WS_DIRTY
        ? 'Perhatian: masih ada perubahan capaian yang belum disimpan di halaman Input & Evidence.'
        : 'Sesi Anda akan diakhiri dan Anda perlu masuk kembali dengan Email serta PIN.',
      confirmText: 'Ya, Keluar',
      cancelText: 'Batal',
      danger: true,
    });
    if (!ok) return;
  }
  WS_DIRTY = false;
  clearSessionLocal();
  STATE = null;
  document.getElementById('appShell').classList.add('hidden');
  document.getElementById('loginPin').value = '';
  renderLandingView();
  document.getElementById('landingView').classList.remove('hidden');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function reloadData() {
  if (!AUTH) return logoutPortal(true);
  if (!(await guardUnsavedWorkspace())) return;
  showToast('Menyinkronkan data dengan Google Sheets...');
  try {
    const data = await apiCall('getDashboardData', {});
    STATE = data;
    if (data.boot) BOOT_INFO = data.boot;
    enterApp();
    showToast('Data diperbarui.');
  } catch (err) {
    if (err.message.indexOf('Sesi') !== -1) {
      logoutPortal(true);
      openAuthModal('LOGIN');
      setAuthFeedback('err', err.message);
    } else {
      showToast('Gagal memuat ulang: ' + err.message, 5000);
    }
  }
}

function getInitials(name) {
  const parts = String(name || 'KP').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function enterApp() {
  const u = STATE.user;
  renderDeadlineNotices();
  closeModal('authModal');
  document.getElementById('landingView').classList.add('hidden');
  document.getElementById('appShell').classList.remove('hidden');
  document.getElementById('userInitials').textContent = getInitials(u.nama);
  document.getElementById('userNameLabel').textContent = u.nama;
  document.getElementById('userRoleLabel').textContent = `${u.unit}`;

  const firstName = String(u.nama || 'Operator').trim().split(/\s+/)[0];
  if (ACTIVE_TAB === 'dashboard') {
    document.getElementById('topbarTitle').textContent = `Selamat datang, ${firstName}!`;
    document.getElementById('topbarSub').textContent = TAB_SUBS.dashboard;
  } else {
    document.getElementById('topbarTitle').textContent = TAB_TITLES[ACTIVE_TAB] || 'Portal LAPKIN 2026';
    document.getElementById('topbarSub').textContent = TAB_SUBS[ACTIVE_TAB] || '';
  }

  const pkBtn = document.getElementById('btnPkDriveTop');
  if (CFG.PK_DRIVE_URL) pkBtn.href = safeHref(CFG.PK_DRIVE_URL);

  const dashMid = document.getElementById('dashMidGrid');
  if (dashMid) dashMid.classList.toggle('is-single', !u.isAdmin);
  if (u.isAdmin) {
    document.getElementById('navVerif').classList.remove('hidden');
    document.getElementById('navLapkin').classList.remove('hidden');
    document.getElementById('navAdmin').classList.remove('hidden');
    document.querySelectorAll('.admin-only').forEach((el) => el.classList.remove('hidden'));
  } else {
    document.getElementById('navVerif').classList.add('hidden');
    document.getElementById('navLapkin').classList.add('hidden');
    document.getElementById('navAdmin').classList.add('hidden');
    document.querySelectorAll('.admin-only').forEach((el) => el.classList.add('hidden'));
    const fUnit = document.getElementById('filterUnit');
    if (fUnit && ['RENDATIN', 'TEKNIS', 'KUL', 'SDM'].includes(u.unit)) {
      fUnit.value = 'MINE';
    } else if (fUnit && u.unit === 'LEMBAGA') {
      fUnit.value = 'LEMBAGA';
    }
  }

  const visLke = getVisibleLkeItems();
  const navLke = document.getElementById('navLke');
  const navLkeCnt = document.getElementById('navLkeCount');
  if (navLke) {
    navLke.classList.toggle('hidden', !u.isAdmin && visLke.length === 0);
  }
  if (navLkeCnt) {
    if (!u.isAdmin && visLke.length > 0) {
      navLkeCnt.textContent = visLke.length;
      navLkeCnt.classList.remove('hidden');
    } else {
      navLkeCnt.classList.add('hidden');
    }
  }

  const rootId = STATE.config && STATE.config.ROOT_DRIVE_FOLDER_ID;
  document.getElementById('driveRootLinkWrap').innerHTML = rootId
    ? `<a class="btn btn-sm" target="_blank" rel="noopener noreferrer" href="https://drive.google.com/drive/folders/${esc(rootId)}">Folder Drive LAPKIN</a>`
    : `<span class="muted">Folder Drive belum diinisialisasi</span>`;

  renderAll();
  if (u.mustChangePin) {
    openPinModal(true);
  }
}

function setWsDirty(flag) {
  WS_DIRTY = !!flag && !!ACTIVE_WS_KODE && ACTIVE_WS_CAN_EDIT;
  const badge = document.getElementById('wsDirtyBadge');
  const btnTop = document.getElementById('wsSaveDraftTopBtn');
  if (badge) badge.classList.toggle('hidden', !WS_DIRTY);
  if (btnTop) btnTop.classList.toggle('hidden', !ACTIVE_WS_CAN_EDIT || !WS_DIRTY);
}

function markWsDirty() {
  setWsDirty(true);
}

async function guardUnsavedWorkspace() {
  if (!WS_DIRTY || !ACTIVE_WS_KODE || !ACTIVE_WS_CAN_EDIT || ACTIVE_TAB !== 'input') return true;
  const ok = await openAppConfirm({
    title: 'Perubahan Belum Disimpan',
    msg: `Ada perubahan input pada indikator ${ACTIVE_WS_KODE} yang belum disimpan.`,
    detail: 'Pilih Simpan Draft & Lanjut agar ketikan Anda aman tersimpan di Google Sheets sebelum berpindah halaman.',
    confirmText: 'Simpan Draft & Lanjut',
    cancelText: 'Tetap di Sini',
  });
  if (!ok) return false;
  return await saveWorkspaceCapaian('DRAFT', { keepOpen: true });
}

window.addEventListener('beforeunload', (e) => {
  if (WS_DIRTY && ACTIVE_WS_KODE && ACTIVE_WS_CAN_EDIT) {
    e.preventDefault();
    e.returnValue = '';
  }
});

function toggleSidebar(open) {
  document.getElementById('sidebar').classList.toggle('open', !!open);
  document.getElementById('sidebarOverlay').classList.toggle('open', !!open);
}

async function switchTab(tab, btn) {
  if ((tab === 'lapkin' || tab === 'admin' || tab === 'verifikasi') && (!STATE || !STATE.user || !STATE.user.isAdmin)) return;
  if (tab !== ACTIVE_TAB && !(await guardUnsavedWorkspace())) return;
  ACTIVE_TAB = tab;
  ['dashboard', 'input', 'verifikasi', 'lapkin', 'lke', 'admin'].forEach((t) => {
    document.getElementById('tab-' + t).classList.add('hidden');
  });
  document.getElementById('tab-' + tab).classList.remove('hidden');
  document.querySelectorAll('.nav-item').forEach((b) => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  if (tab === 'dashboard' && STATE && STATE.user) {
    const firstName = String(STATE.user.nama || 'Operator').trim().split(/\s+/)[0];
    document.getElementById('topbarTitle').textContent = `Selamat datang, ${firstName}!`;
  } else {
    document.getElementById('topbarTitle').textContent = TAB_TITLES[tab] || 'Portal LAPKIN 2026';
  }
  document.getElementById('topbarSub').textContent = TAB_SUBS[tab] || '';
  toggleSidebar(false);
}

async function jumpToUnit(unit) {
  if (!(await guardUnsavedWorkspace())) return;
  document.getElementById('filterUnit').value = unit;
  document.getElementById('filterStatus').value = 'ALL';
  INPUT_PAGE = 1;
  ACTIVE_WS_KODE = null;
  setWsDirty(false);
  const btn = document.querySelector('.nav-item[data-tab="input"]');
  await switchTab('input', btn);
  renderInputList();
}

function setInputUnitFilter(unit) {
  document.getElementById('filterUnit').value = unit;
  INPUT_PAGE = 1;
  ACTIVE_WS_KODE = null;
  renderInputList();
}

function setInputStatusFilter(st) {
  document.getElementById('filterStatus').value = st;
  INPUT_PAGE = 1;
  ACTIVE_WS_KODE = null;
  renderInputList();
}

function changeInputPage(delta) {
  INPUT_PAGE = Math.max(1, INPUT_PAGE + delta);
  renderInputList();
}

function setVerifUnitFilter(unit) {
  VERIF_FILTER_UNIT = unit;
  VERIF_PAGE = 1;
  renderVerifTab();
}

function setVerifStatusFilter(st) {
  VERIF_FILTER_STATUS = st;
  VERIF_PAGE = 1;
  renderVerifTab();
}

function changeVerifPage(delta) {
  VERIF_PAGE = Math.max(1, VERIF_PAGE + delta);
  renderVerifTab();
}

// ---------------- DATA HELPERS ----------------
function getCap(kode, periode) {
  return STATE.capaian.find((c) => String(c.kode).toUpperCase() === kode && String(c.periode).toUpperCase() === periode);
}

function getEvs(kodeRef, periode) {
  return STATE.evidence.filter((e) => {
    const matchKode = String(e.kode_ref).toUpperCase() === kodeRef;
    const matchPer = !periode || periode === 'ALL' || String(e.periode).toUpperCase() === periode || String(e.periode).toUpperCase() === 'TAHUNAN';
    return matchKode && matchPer;
  });
}

const LEMBAGA_PJ_FALLBACK = {
  'LMB-01': 'RENDATIN',
  'LMB-02': 'KUL',
  'LMB-03': 'KUL',
  'LMB-04': 'RENDATIN',
  'LMB-05': 'KUL',
  'LMB-06': 'RENDATIN',
  'LMB-07': 'RENDATIN',
};

function getIndicatorPjUnit(m) {
  if (!m) return '';
  const match = String(m.saran_evidence || '').match(/\[PJ Data:\s*([A-Z]+)\]/i);
  if (match && match[1]) return match[1].toUpperCase();
  return LEMBAGA_PJ_FALLBACK[String(m.kode || '').toUpperCase()] || '';
}

function canUserEditIndicator(user, m) {
  if (!user || !m) return false;
  if (user.isAdmin) return true;
  if (user.unit === m.unit) return true;
  return m.unit === 'LEMBAGA' && getIndicatorPjUnit(m) === user.unit;
}

function getDescendants(kodeInduk) {
  const direct = STATE.master.filter((m) => String(m.induk_kode || '').split(',').map((s) => s.trim()).includes(kodeInduk));
  let all = [...direct];
  direct.forEach((d) => { all = all.concat(getDescendants(d.kode)); });
  const seen = {};
  return all.filter((x) => (seen[x.kode] ? false : (seen[x.kode] = true)));
}

function summarizeDescendants(kode, periode) {
  const children = getDescendants(kode);
  const filled = children.map((ch) => ({ m: ch, c: getCap(ch.kode, periode), perf: computePerformance(ch, getCap(ch.kode, periode)) })).filter((x) => !!x.c);
  const pctList = filled.map((x) => x.perf.pct).filter((p) => p !== null && !isNaN(p));
  const avgPct = pctList.length ? Math.round((pctList.reduce((a, b) => a + b, 0) / pctList.length) * 100) / 100 : null;
  let sumPagu = 0;
  let sumRealAngg = 0;
  filled.forEach((x) => {
    sumPagu += Number(x.c.pagu_anggaran || 0);
    sumRealAngg += Number(x.c.realisasi_anggaran || 0);
  });
  return { children, filled, avgPct, sumPagu, sumRealAngg };
}

function evalIndicatorCompleteness(m, per) {
  const cap = getCap(m.kode, per);
  const directEv = getEvs(m.kode, 'ALL').length;
  const descEv = m.level !== 'SUBBAGIAN'
    ? STATE.evidence.filter((e) => getDescendants(m.kode).map((c) => c.kode).includes(String(e.kode_ref).toUpperCase())).length
    : 0;
  const evCount = directEv + descEv;
  const hasEv = evCount > 0;
  const hasReal = !!(cap && ((cap.realisasi_numerik !== '' && cap.realisasi_numerik !== undefined && cap.realisasi_numerik !== null) || String(cap.realisasi_teks || '').trim()));
  const hasUpaya = !!(cap && String(cap.upaya_kegiatan || '').trim());
  const hasSolusi = !!(cap && String(cap.solusi_rtl || '').trim());
  const st = cap ? String(cap.status_verifikasi || 'DRAFT').toUpperCase() : 'BELUM';

  const missing = [];
  if (!hasEv) missing.push('Bukti Dukung');
  if (!hasReal) missing.push('Realisasi');
  if (!hasUpaya) missing.push('Uraian Upaya');
  if (!hasSolusi) missing.push('Rencana 2027');
  if (hasEv && hasReal && hasUpaya && hasSolusi && (st === 'DRAFT' || st === 'DIKEMBALIKAN')) {
    missing.push(st === 'DIKEMBALIKAN' ? 'Perbaiki & Ajukan' : 'Ajukan Reviu');
  }

  let nextStep = 1;
  if (!hasEv) nextStep = 1;
  else if (!hasReal) nextStep = 2;
  else nextStep = 3;

  return {
    cap,
    evCount,
    hasEv,
    hasReal,
    hasUpaya,
    hasSolusi,
    st,
    missing,
    isFieldsComplete: hasEv && hasReal && hasUpaya && hasSolusi,
    isFullyDone: hasEv && hasReal && hasUpaya && hasSolusi && (st === 'SIAP_REVIU' || isVerifiedStatus(st)),
    nextStep,
  };
}

function getIndicatorDriveFolderUrl(kode, unit) {
  const k = String(kode || '').toUpperCase();
  const direct = (STATE.evidence || []).find((e) => String(e.kode_ref || '').toUpperCase() === k && /^https?:\/\//i.test(String(e.url_drive_folder || '')));
  if (direct) return String(direct.url_drive_folder).trim();

  const u = String(unit || '').toUpperCase();
  const cfg = STATE.config || {};
  const mapKey = u === 'LEMBAGA' ? 'FOLDER_LEMBAGA_ID' : `FOLDER_${u}_ID`;
  const fid = cfg[mapKey] || cfg.ROOT_DRIVE_FOLDER_ID;
  return fid ? `https://drive.google.com/drive/folders/${fid}` : '';
}

function statusBadge(st) {
  const s = String(st || 'BELUM').toUpperCase();
  if (s === 'DITERIMA_VALID' || s === 'TERVERIFIKASI' || s === 'LENGKAP') {
    const lbl = s === 'DITERIMA_VALID' ? 'DITERIMA / VALID' : s;
    return `<span class="badge b-ok">${esc(lbl)}</span>`;
  }
  if (s === 'DITERIMA_CATATAN') return `<span class="badge b-warn">DITERIMA DGN CATATAN</span>`;
  if (s === 'SIAP_REVIU' || s === 'PROSES') return `<span class="badge b-info">${esc(s)}</span>`;
  if (s === 'DRAFT') return `<span class="badge b-warn">${esc(s)}</span>`;
  if (s === 'DIKEMBALIKAN' || s === 'PERLU_PERBAIKAN' || s === 'REJECTED') {
    return `<span class="badge b-err">${s === 'DIKEMBALIKAN' ? 'DIKEMBALIKAN / DITOLAK' : esc(s)}</span>`;
  }
  return `<span class="badge b-muted">${esc(s)}</span>`;
}

function isVerifiedStatus(st) {
  const s = String(st || '').toUpperCase();
  return s === 'DITERIMA_VALID' || s === 'TERVERIFIKASI';
}

function renderAll() {
  renderDashboard();
  renderInputList();
  if (ACTIVE_WS_KODE) {
    renderWorkspaceDetail(ACTIVE_WS_KODE);
  }
  renderLke();
  if (STATE.user.isAdmin) {
    renderVerifTab();
    renderLapkinComposer();
    renderAdmin();
  }
  enhanceCustomSelects();
  syncCustomSelects();
}

// ---------------- DASHBOARD ----------------
function jumpToVerifyQueue(per) {
  const dp = document.getElementById('dashPeriode');
  if (dp && per) dp.value = per;
  VERIF_FILTER_UNIT = 'ALL';
  VERIF_FILTER_STATUS = 'SIAP_REVIU';
  VERIF_PAGE = 1;
  const btn = document.getElementById('navVerif');
  switchTab('verifikasi', btn);
  renderVerifTab();
}

function statusInline(st) {
  const s = String(st || 'BELUM').toUpperCase();
  if (s === 'DITERIMA_VALID' || s === 'TERVERIFIKASI' || s === 'LENGKAP') {
    return `<span class="status-inline"><span class="dot dot-green"></span>${s === 'DITERIMA_VALID' ? 'Valid' : esc(s)}</span>`;
  }
  if (s === 'DITERIMA_CATATAN') return `<span class="status-inline"><span class="dot dot-amber"></span>Catatan</span>`;
  if (s === 'SIAP_REVIU' || s === 'PROSES') return `<span class="status-inline"><span class="dot dot-blue"></span>Siap Reviu</span>`;
  if (s === 'DRAFT') return `<span class="status-inline"><span class="dot dot-amber"></span>Draft</span>`;
  if (s === 'DIKEMBALIKAN' || s === 'PERLU_PERBAIKAN' || s === 'REJECTED') {
    return `<span class="status-inline" style="color:var(--err-fg);"><span class="dot dot-red"></span>Dikembalikan</span>`;
  }
  return `<span class="status-inline" style="color:var(--ink-muted);"><span class="dot dot-slate"></span>Belum diisi</span>`;
}

function renderDashboardSvgChart(unitStats) {
  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 640;
  const isWide = !isMobile && !!(STATE && STATE.user && !STATE.user.isAdmin);
  const W = isMobile ? 340 : (isWide ? 860 : 540);
  const H = isMobile ? 164 : 178;
  const padL = 32;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const n = unitStats.length;
  const stepX = innerW / n;

  const yTicks = [0, 25, 50, 75, 100];
  let svg = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;" role="img" aria-label="Grafik Progres Pengisian dan Validasi per Unit">`;

  yTicks.forEach((yv) => {
    const y = padT + innerH - (yv / 100) * innerH;
    svg += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#f1f1f5" stroke-width="1" />`;
    svg += `<text x="${padL - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="#9ca3af" font-size="9.5" font-family="IBM Plex Mono, monospace">${yv}%</text>`;
  });

  const ptsFilled = [];
  const ptsValid = [];
  unitStats.forEach((u, idx) => {
    const cx = padL + stepX * idx + stepX / 2;
    const barW = 16;
    const hFill = Math.max(2, (u.fillPct / 100) * innerH);
    const hVal = Math.max(2, (u.validPct / 100) * innerH);
    const yFill = padT + innerH - hFill;
    const yVal = padT + innerH - hVal;
    ptsFilled.push(`${cx.toFixed(1)},${yFill.toFixed(1)}`);
    ptsValid.push(`${cx.toFixed(1)},${yVal.toFixed(1)}`);

    svg += `<rect x="${(cx - barW - 2).toFixed(1)}" y="${yFill.toFixed(1)}" width="${barW}" height="${hFill.toFixed(1)}" rx="3" fill="#e5e7eb" />`;
    svg += `<rect x="${(cx + 2).toFixed(1)}" y="${yVal.toFixed(1)}" width="${barW}" height="${hVal.toFixed(1)}" rx="3" fill="#9e1c22" opacity="0.88" />`;
    svg += `<text x="${cx.toFixed(1)}" y="${H - 12}" text-anchor="middle" fill="#6b7280" font-size="10.5" font-weight="500">${esc(u.label)}</text>`;
    svg += `<text x="${cx.toFixed(1)}" y="${Math.max(padT + 8, Math.min(yFill, yVal) - 8).toFixed(1)}" text-anchor="middle" fill="#111827" font-size="9.5" font-family="IBM Plex Mono, monospace">${u.fillPct}%</text>`;
  });

  svg += `<polyline fill="none" stroke="#2b5b84" stroke-width="2" points="${ptsFilled.join(' ')}" />`;
  svg += `<polyline fill="none" stroke="#16a34a" stroke-width="1.8" stroke-dasharray="4 3" points="${ptsValid.join(' ')}" />`;
  ptsFilled.forEach((p) => {
    const [px, py] = p.split(',');
    svg += `<circle cx="${px}" cy="${py}" r="3.2" fill="#2b5b84" stroke="#fff" stroke-width="1.2" />`;
  });
  ptsValid.forEach((p) => {
    const [px, py] = p.split(',');
    svg += `<circle cx="${px}" cy="${py}" r="3" fill="#16a34a" stroke="#fff" stroke-width="1.2" />`;
  });
  svg += `</svg>`;

  return svg + `
    <div style="display:flex;gap:14px;flex-wrap:wrap;align-items:center;font-size:11.5px;color:var(--ink-muted);margin-top:4px;">
      <span class="kpi-label-dot"><span class="dot" style="background:#2b5b84;"></span>% Terisi</span>
      <span class="kpi-label-dot"><span class="dot dot-red"></span>% Terverifikasi Valid</span>
      <span class="kpi-label-dot"><span class="dot" style="background:#e5e7eb;"></span>Volume Capaian Unit</span>
    </div>`;
}

function renderDashboardActivity() {
  const box = document.getElementById('recentAuditMini');
  if (!box || !STATE || !STATE.user || !STATE.user.isAdmin) return;
  const per = document.getElementById('dashPeriode').value;
  const q = (document.getElementById('dashQuickSearch').value || '').trim().toLowerCase();

  const readyItems = STATE.master
    .filter((m) => {
      const c = getCap(m.kode, per);
      return c && String(c.status_verifikasi).toUpperCase() === 'SIAP_REVIU';
    })
    .map((m) => ({
      title: `${m.kode} • ${m.indikator}`,
      owner: m.unit,
      initials: m.unit.slice(0, 2),
      sub: 'Menunggu Verifikasi Admin',
      action: `openVerifModal('${esc(m.kode)}','${esc(per)}')`,
      isQueue: true,
    }));

  const auditItems = (STATE.audit || []).slice(0, 8).map((a) => ({
    title: `${a.aksi} • ${a.target_kode} (${a.periode})`,
    owner: (a.email || '').split('@')[0],
    initials: getInitials((a.email || 'OP').replace(/@.*/, '')),
    sub: a.timestamp,
    unit: a.unit,
    isQueue: false,
  }));

  const combined = [...readyItems.slice(0, 4), ...auditItems].filter((x) => {
    if (!q) return true;
    return `${x.title} ${x.owner} ${x.sub}`.toLowerCase().includes(q);
  }).slice(0, 5);

  box.innerHTML = combined.length
    ? combined.map((it) => `
      <div class="owner-row">
        <div style="min-width:0;">
          <div class="owner-title" title="${esc(it.title)}">${esc(it.title)}</div>
          <div class="muted">${esc(it.sub)}</div>
        </div>
        <div class="owner-right">
          <div class="avatar-sm" style="${it.isQueue ? 'background:var(--info-dot);' : 'background:#374151;'}">${esc(it.initials)}</div>
          <span>${esc(it.owner)}</span>
          ${it.isQueue && STATE.user.isAdmin ? `<button type="button" class="btn btn-sm" style="padding:3px 8px;" onclick="${it.action}">Cek</button>` : ''}
        </div>
      </div>`).join('')
    : '<div class="muted">Belum ada antrean atau aktivitas pada periode ini.</div>';
}

function renderDashboard() {
  const per = document.getElementById('dashPeriode').value;
  const all = STATE.master || [];
  const subs = all.filter((m) => m.level === 'SUBBAGIAN');
  const lem = all.filter((m) => m.level === 'LEMBAGA');

  const filledSubs = subs.filter((m) => !!getCap(m.kode, per));
  const readySubs = subs.filter((m) => {
    const c = getCap(m.kode, per);
    return c && String(c.status_verifikasi).toUpperCase() === 'SIAP_REVIU';
  });
  const verifAll = all.filter((m) => {
    const c = getCap(m.kode, per);
    return c && isVerifiedStatus(c.status_verifikasi);
  });
  const filledAll = all.filter((m) => !!getCap(m.kode, per));
  const missingEvFilled = filledAll.filter((m) => {
    const direct = getEvs(m.kode, 'ALL').length;
    const desc = m.level !== 'SUBBAGIAN'
      ? STATE.evidence.filter((e) => getDescendants(m.kode).map((c) => c.kode).includes(String(e.kode_ref).toUpperCase())).length
      : 0;
    return (direct + desc) === 0;
  });

  const navVerifCnt = document.getElementById('navVerifCount');
  if (STATE.user.isAdmin && readySubs.length > 0) {
    navVerifCnt.textContent = readySubs.length;
    navVerifCnt.classList.remove('hidden');
  } else {
    navVerifCnt.classList.add('hidden');
  }

  const effList = all.map((m) => {
    const c = getCap(m.kode, per);
    const p = computePerformance(m, c);
    return { pagu: c ? c.pagu_anggaran : 0, realAngg: c ? c.realisasi_anggaran : 0, pct: p.pct };
  });
  const effTot = computeEfficiencyPMK(effList);

  const subPct = subs.length ? Math.round((filledSubs.length / subs.length) * 100) : 0;
  const valPctAll = all.length ? Math.round((verifAll.length / all.length) * 100) : 0;
  const readyPct = subs.length ? Math.round((readySubs.length / subs.length) * 100) : 0;
  const evIndCount = all.filter((m) => getEvs(m.kode, 'ALL').length > 0).length;
  const evCovPct = all.length ? Math.round((evIndCount / all.length) * 100) : 0;

  document.getElementById('kpiCards').innerHTML = `
    <div class="kpi-tile">
      <div class="kpi-top"><span class="kpi-label-dot"><span class="dot dot-blue"></span>Siap Reviu</span><span>&nearr;</span></div>
      <div class="kpi-main"><span class="kpi-num mono">${readySubs.length}</span><span class="kpi-ctx">menunggu cross-check</span></div>
      <div class="seg-bar"><div class="seg-fill" style="width:${readyPct}%;background:var(--info-dot);"></div></div>
      <div class="kpi-foot"><span>${filledSubs.length} terisi</span><span>${subs.length - filledSubs.length} belum</span></div>
    </div>
    <div class="kpi-tile">
      <div class="kpi-top"><span class="kpi-label-dot"><span class="dot dot-green"></span>Terverifikasi Valid</span><span>&nearr;</span></div>
      <div class="kpi-main"><span class="kpi-num mono">${valPctAll}%</span><span class="kpi-ctx">${verifAll.length} dari ${all.length} IK</span></div>
      <div class="seg-bar"><div class="seg-fill" style="width:${valPctAll}%;background:var(--ok-dot);"></div></div>
      <div class="kpi-foot"><span>${verifAll.length} disahkan</span><span>${filledAll.length - verifAll.length} proses</span></div>
    </div>
    <div class="kpi-tile">
      <div class="kpi-top"><span class="kpi-label-dot"><span class="dot dot-red"></span>Terisi Subbagian</span><span>&nearr;</span></div>
      <div class="kpi-main"><span class="kpi-num mono">${filledSubs.length}</span><span class="kpi-ctx">dari ${subs.length} IK (${subPct}%)</span></div>
      <div class="seg-bar"><div class="seg-fill" style="width:${subPct}%;background:var(--kpu-red);"></div></div>
      <div class="kpi-foot"><span>4 subbagian</span><span>${esc(per)}</span></div>
    </div>
    <div class="kpi-tile">
      <div class="kpi-top"><span class="kpi-label-dot"><span class="dot dot-amber"></span>Evidence Terkumpul</span><span>&nearr;</span></div>
      <div class="kpi-main"><span class="kpi-num mono">${STATE.evidence.length}</span><span class="kpi-ctx">${evIndCount}/${all.length} IK berbukti</span></div>
      <div class="seg-bar"><div class="seg-fill" style="width:${evCovPct}%;background:var(--warn-dot);"></div></div>
      <div class="kpi-foot"><span>Drive &amp; link</span><span>${missingEvFilled.length} perlu bukti</span></div>
    </div>
    <div class="kpi-tile">
      <div class="kpi-top"><span class="kpi-label-dot"><span class="dot dot-slate"></span>Efisiensi PMK 214</span><span>&nearr;</span></div>
      <div class="kpi-main"><span class="kpi-num mono">${effTot.effPct !== null ? effTot.effPct + '%' : '-'}</span><span class="kpi-ctx">${effTot.serapanPct !== null ? 'serapan ' + effTot.serapanPct + '%' : 'belum ada pagu'}</span></div>
      <div class="seg-bar"><div class="seg-fill" style="width:${effTot.serapanPct !== null ? Math.min(100, effTot.serapanPct) : 0}%;background:#475569;"></div></div>
      <div class="kpi-foot"><span>${esc(effTot.kategori)}</span><span>${effTot.anomali ? 'Cek anomali' : 'Lampiran III C'}</span></div>
    </div>
  `;

  const units = [
    { key: 'RENDATIN', label: 'Rendatin', color: '#9e1c22' },
    { key: 'TEKNIS', label: 'Teknis', color: '#2b5b84' },
    { key: 'KUL', label: 'KUL', color: '#d97706' },
    { key: 'SDM', label: 'SDM', color: '#16a34a' },
    { key: 'LEMBAGA', label: 'Lembaga', color: '#475569' },
  ];
  const unitStats = units.map((u) => {
    const list = all.filter((m) => m.unit === u.key);
    const done = list.filter((m) => !!getCap(m.kode, per)).length;
    const valid = list.filter((m) => {
      const c = getCap(m.kode, per);
      return c && isVerifiedStatus(c.status_verifikasi);
    }).length;
    const evCnt = list.reduce((acc, m) => acc + getEvs(m.kode, 'ALL').length, 0);
    return {
      key: u.key,
      label: u.label,
      color: u.color,
      total: list.length,
      done: done,
      valid: valid,
      evCnt: evCnt,
      fillPct: list.length ? Math.round((done / list.length) * 100) : 0,
      validPct: list.length ? Math.round((valid / list.length) * 100) : 0,
    };
  });

  document.getElementById('dashSvgChart').innerHTML = renderDashboardSvgChart(unitStats);

  const visLke = getVisibleLkeItems();
  const lkeDone = visLke.filter((l) => ['LENGKAP', 'TERVERIFIKASI'].includes(String(l.status).toUpperCase())).length;
  let insightMsg = `<strong>Ringkasan Progres Pelaporan (${esc(per)}):</strong> `;
  if (readySubs.length > 0 && STATE.user.isAdmin) {
    insightMsg += `Terdapat ${readySubs.length} indikator berstatus <em>Siap Reviu</em> menunggu Lembar Verifikasi 5 kriteria. `;
  } else {
    insightMsg += `${filledSubs.length} dari ${subs.length} IK Subbagian telah terisi (${subPct}%). `;
  }
  if (missingEvFilled.length > 0) {
    insightMsg += `${missingEvFilled.length} indikator sudah terisi namun masih memiliki 0 evidence (tidak dapat disahkan Valid). `;
  }
  insightMsg += `Kesiapan dokumen LKE SAKIP: ${lkeDone}/${visLke.length}.`;
  if (STATE.user.isAdmin && readySubs.length > 0) {
    insightMsg += ` <button type="button" class="btn btn-sm" style="margin-left:6px;padding:2px 8px;" onclick="jumpToVerifyQueue('${esc(per)}')">Buka Antrean Reviu</button>`;
  }
  document.getElementById('dashInsight').innerHTML = insightMsg;

  renderDashboardActivity();

  const subStats = unitStats.slice(0, 4);
  const subEvals = subs.map((m) => ({ m, ev: evalIndicatorCompleteness(m, per) }));
  const subCompleteCnt = subEvals.filter((x) => x.ev.isFieldsComplete).length;
  const subIncompleteCnt = subs.length - subCompleteCnt;
  document.getElementById('subSummaryText').textContent = `${subCompleteCnt} lengkap / ${subIncompleteCnt} kurang (${subs.length} IK)`;
  const validShare = subs.length ? Math.round((verifAll.filter((m) => m.level === 'SUBBAGIAN').length / subs.length) * 100) : 0;
  const draftShare = Math.max(0, subPct - validShare);
  document.getElementById('unitProgressList').innerHTML = `
    <div class="sub-hero-pct">
      <span class="sub-hero-num mono">${subPct}%</span>
      <span class="sub-delta-pill">${filledSubs.length} terisi</span>
      <span class="muted">${verifAll.filter((m) => m.level === 'SUBBAGIAN').length} valid &bull; ${subIncompleteCnt} belum lengkap</span>
    </div>
    <div class="seg-bar" style="height:6px;margin-bottom:10px;">
      <div class="seg-fill" style="width:${validShare}%;background:var(--ok-dot);"></div>
      <div class="seg-fill" style="width:${draftShare}%;background:var(--kpu-red);"></div>
    </div>
    ${subStats.map((u) => {
      const unitItems = subEvals.filter((x) => x.m.unit === u.key);
      const uEvOk = unitItems.filter((x) => x.ev.hasEv).length;
      const uUraianOk = unitItems.filter((x) => x.ev.hasUpaya && x.ev.hasSolusi).length;
      const uKurang = unitItems.filter((x) => x.ev.missing.length > 0).length;
      const pjLemItems = lem.filter((l) => getIndicatorPjUnit(l) === u.key).map((l) => ({ m: l, ev: evalIndicatorCompleteness(l, per) }));
      const pjKurang = pjLemItems.filter((x) => x.ev.missing.length > 0).length;
      const totalKurangUnit = uKurang + pjKurang;
      const kurangTxt = totalKurangUnit > 0
        ? `Kurang ${uKurang} IK${pjKurang > 0 ? ` + ${pjKurang} LMB (PJ)` : ''} &darr;`
        : 'Lengkap &check;';
      return `
      <div style="padding:5px 0;border-bottom:1px solid var(--border);">
        <div class="sub-progress-row">
          <strong style="color:var(--ink-strong);cursor:pointer;" onclick="jumpToUnit('${esc(u.key)}')">${esc(u.label)}</strong>
          <div class="thin-track"><div class="thin-fill" style="width:${u.fillPct}%;background:${u.color};"></div></div>
          <span class="mono muted" style="text-align:right;">${u.done}/${u.total} (${u.valid} valid)</span>
        </div>
        <div class="muted" style="font-size:11px;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:2px;">
          <span>Realisasi: ${u.done}/${u.total} &bull; Bukti: ${uEvOk}/${u.total} &bull; Uraian: ${uUraianOk}/${u.total}</span>
          <span style="color:${totalKurangUnit > 0 ? 'var(--kpu-red)' : 'var(--ok-fg)'};font-weight:600;cursor:pointer;" onclick="setDashGapUnit('${esc(u.key)}')">${kurangTxt}</span>
        </div>
      </div>`;
    }).join('')}
  `;

  renderDashGapTable(per);

  let html = `<tr><th>Kode</th><th>Indikator Lembaga</th><th>Realisasi (${esc(per)})</th><th>Status</th><th>Evidence</th><th></th></tr>`;
  lem.forEach((l) => {
    const cap = getCap(l.kode, per);
    const perf = computePerformance(l, cap);
    const childList = getDescendants(l.kode);
    const evTotal = getEvs(l.kode, 'ALL').length + childList.reduce((a, c) => a + getEvs(c.kode, 'ALL').length, 0);
    html += `<tr>
      <td class="mono td-nowrap"><strong>${esc(l.kode)}</strong></td>
      <td title="${esc(l.indikator)}">${esc(l.indikator.length > 48 ? l.indikator.slice(0, 48) + '...' : l.indikator)}</td>
      <td class="mono td-nowrap">${cap ? `<strong>${esc(cap.realisasi_teks || cap.realisasi_numerik)}</strong> <span class="muted">(${esc(perf.pctDisplay)})</span>` : '<span class="muted">-</span>'}</td>
      <td class="td-nowrap">${cap ? statusInline(cap.status_verifikasi) : statusInline('BELUM')}</td>
      <td class="mono td-nowrap">${evTotal} item</td>
      <td style="text-align:right;"><button type="button" class="btn btn-sm td-nowrap" style="padding:3px 10px;" onclick="openCapaianModal('${esc(l.kode)}','${esc(per)}')">Buka</button></td>
    </tr>`;
  });
  document.getElementById('cascadingTable').innerHTML = html;
}

function setDashGapUnit(unit) {
  DASH_GAP_UNIT = unit;
  renderDashGapTable(getActivePeriode());
  const tbl = document.getElementById('dashGapTable');
  if (tbl) tbl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function openIndicatorAtStep(kode, step) {
  ACTIVE_WS_STEP = step || 1;
  openInputWorkspace(kode);
  switchWsStep(step || 1);
}

function renderDashGapTable(per) {
  const pillsEl = document.getElementById('dashGapUnitPills');
  const tblEl = document.getElementById('dashGapTable');
  if (!pillsEl || !tblEl || !STATE) return;

  const u = STATE.user;
  const allGaps = (STATE.master || [])
    .filter((m) => u.isAdmin || canUserEditIndicator(u, m))
    .map((m) => ({ m, ev: evalIndicatorCompleteness(m, per), pj: m.unit === 'LEMBAGA' ? getIndicatorPjUnit(m) : '' }))
    .filter((x) => x.ev.missing.length > 0);

  const matchesGapFilter = (x, filterKey) => {
    if (filterKey === 'ALL') return true;
    if (filterKey === 'LEMBAGA') return x.m.unit === 'LEMBAGA';
    return x.m.unit === filterKey || (x.m.unit === 'LEMBAGA' && x.pj === filterKey);
  };

  const unitDefs = [
    { key: 'ALL', label: 'Semua Kurang' },
    { key: 'RENDATIN', label: 'Rendatin (+PJ)' },
    { key: 'TEKNIS', label: 'Teknis' },
    { key: 'KUL', label: 'KUL (+PJ)' },
    { key: 'SDM', label: 'SDM' },
    { key: 'LEMBAGA', label: 'Lembaga' },
  ];
  pillsEl.innerHTML = unitDefs.map((d) => {
    const cnt = allGaps.filter((x) => matchesGapFilter(x, d.key)).length;
    return `
      <button type="button" class="pill-tab ${DASH_GAP_UNIT === d.key ? 'active' : ''}" onclick="setDashGapUnit('${d.key}')">
        <span>${d.label}</span>
        <span class="pill-count">${cnt}</span>
      </button>`;
  }).join('');

  const filtered = allGaps.filter((x) => matchesGapFilter(x, DASH_GAP_UNIT));
  if (!filtered.length) {
    tblEl.innerHTML = `<tr><td class="muted" style="padding:14px;">Semua indikator pada cakupan ini sudah terisi lengkap (Bukti, Realisasi, Uraian, dan Rencana 2027) serta siap reviu/valid.</td></tr>`;
    return;
  }

  let html = `<thead><tr><th>Kode &amp; Unit</th><th>Indikator</th><th>Bagian yang Belum Lengkap</th><th>Status</th><th style="text-align:right;">Aksi</th></tr></thead><tbody>`;
  filtered.slice(0, 12).forEach(({ m, ev, pj }) => {
    const missingBadges = ev.missing.map((lbl) => `<span class="badge b-err" style="margin-right:4px;margin-bottom:2px;">Kurang: ${esc(lbl)}</span>`).join('');
    html += `<tr>
      <td class="mono td-nowrap"><strong>${esc(m.kode)}</strong><div class="muted">${esc(m.unit)}</div>${pj ? `<span class="badge b-info" style="font-size:10px;margin-top:2px;">PJ: ${esc(pj)}</span>` : ''}</td>
      <td>${esc(m.indikator.length > 72 ? m.indikator.slice(0, 72) + '...' : m.indikator)}</td>
      <td>${missingBadges}</td>
      <td class="td-nowrap">${statusInline(ev.st)}</td>
      <td style="text-align:right;"><button type="button" class="btn btn-primary btn-sm td-nowrap" onclick="openIndicatorAtStep('${esc(m.kode)}',${ev.nextStep})">Lengkapi (Langkah ${ev.nextStep}) &rarr;</button></td>
    </tr>`;
  });
  if (filtered.length > 12) {
    html += `<tr><td colspan="5" class="muted" style="text-align:center;padding:8px;">Menampilkan 12 dari ${filtered.length} indikator yang belum lengkap. Pilih unit di atas atau klik <strong>Buka Tab Input</strong> untuk melihat seluruhnya.</td></tr>`;
  }
  html += `</tbody>`;
  tblEl.innerHTML = html;
}

// ---------------- INPUT & EVIDENCE (2-SCREEN GUIDED FLOW) ----------------
function getActivePeriode() {
  const el = document.getElementById('dashPeriode');
  return el ? el.value : 'TAHUNAN';
}

function suggestEvidenceExamples(m, per) {
  const txt = String((m && m.saran_evidence) || '').toLowerCase();
  const kodeClean = String((m && m.kode) || 'IK').replace(/[^A-Za-z0-9]/g, '');
  const list = [];
  if (txt.includes('berita acara') || txt.includes('pleno') || txt.includes('ba ')) {
    list.push(`BA Pleno dan Rekapitulasi ${per} 2026`);
  }
  if (txt.includes('sk') || txt.includes('renstra') || txt.includes('rkt') || txt.includes('pk') || txt.includes('dipa') || txt.includes('lke') || txt.includes('lhe')) {
    list.push(`Dokumen SK atau Laporan Resmi ${kodeClean} 2026`);
  }
  if (txt.includes('om-span') || txt.includes('sakti') || txt.includes('sidalih') || txt.includes('simak') || txt.includes('myintress') || txt.includes('e-monev') || txt.includes('e-ppid') || txt.includes('aplikasi')) {
    list.push(`Screenshot Aplikasi Bertanggal ${per} 2026`);
  }
  if (txt.includes('survei') || txt.includes('ikm') || txt.includes('daftar hadir') || txt.includes('sosialisasi') || txt.includes('foto') || txt.includes('pendidikan')) {
    list.push(`Laporan Kegiatan dan Daftar Hadir ${per} 2026`);
  }
  if (!list.length) {
    list.push(`Laporan Realisasi dan Bukti Dukung ${kodeClean} ${per} 2026`, `Notulen atau Rekapitulasi Aplikasi ${per} 2026`);
  }
  return list.slice(0, 2);
}

function buildEvidenceGuideHtml(m, per) {
  const raw = String((m && m.saran_evidence) || 'Laporan pelaksanaan kegiatan, Berita Acara, atau tangkapan layar aplikasi resmi KPU.');
  const parts = raw.split(/\n|,(?![^()]*\))/).map((s) => s.trim()).filter(Boolean);
  const examples = suggestEvidenceExamples(m, per);
  const isAppNeeded = /om-span|sakti|sidalih|simak|myintress|e-monev|e-ppid|aplikasi/i.test(raw);
  return `
    <div><strong>Dokumen Wajib / Bukti Dukung yang Diminta (PK 2026 &amp; LKE):</strong></div>
    <ul>${parts.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
    <div style="margin-top:6px;">
      <strong>Contoh Keterangan Evidence (cantumkan nama dokumen &amp; periode):</strong>
      ${examples.map((ex) => `<code style="background:#fff;border:1px solid #cbd5e1;padding:1px 6px;border-radius:4px;margin-right:6px;">${esc(ex)}</code>`).join('')}
      <div class="muted" style="margin-top:4px;line-height:1.45;">
        &bull; <strong>Kesesuaian Bukti:</strong> Pastikan tanggal atau periode <strong>TA 2026 / ${esc(per)}</strong> terlihat jelas pada dokumen atau foto, dan angkanya sama dengan realisasi di Langkah 2.${isAppNeeded ? ' Untuk bukti aplikasi, lampirkan <em>screenshot</em> bertanggal/berperiode jelas beserta rekap resminya.' : ''}<br/>
        &bull; Nama file asli di komputer/Drive bebas; isi saja <strong>Keterangan Nama Evidence</strong> agar otomatis dinamai rapi (<code>${esc(m.kode)}_${esc(per)}_Keterangan</code>, maks. 20 MB).
      </div>
    </div>
  `;
}

function buildRealisasiExampleHtml(m) {
  const sat = String((m && m.satuan) || '%').trim();
  const kode = String((m && m.kode) || '').toUpperCase();
  const tgt = String((m && m.target_2026) || '100%').trim();
  const tNum = Number((m && m.target_numerik) || 100) || 100;
  let exNum = String(tNum);
  let exTeks = tgt;
  let extraNote = '';
  if (sat === '%') { exNum = String(tNum); exTeks = `${tNum}% (s.d. Des 2026)`; }
  else if (sat.toLowerCase() === 'predikat') {
    exNum = '76.20';
    exTeks = '76.20 (BB)';
    extraNote = `<div style="margin-top:4px;"><strong>Skala SAKIP PermenPANRB 88/2021:</strong> Nilai <span class="mono">&gt;70,00 s.d. 80,00</span> (Predikat <strong>BB</strong>) otomatis dihitung <strong>100% Tercapai</strong> (tidak &lt;100% dan tidak &gt;100%). Hanya nilai <span class="mono">&gt;80</span> (kategori A/AA) yang dihitung &gt;100%.</div>`;
  } else if (kode === 'TKN-06') {
    exNum = '77';
    exTeks = '77 (Level 3 / Terdefinisi)';
    extraNote = `<div style="margin-top:4px;"><strong>Konversi Skala SPIP:</strong> Target menggunakan skala <span class="mono">0–100</span>. Jika nilai LHE/PK APIP memakai skala <span class="mono">1–5</span> (mis. 3,85), konversikan dulu dengan rumus <span class="mono">(skor / 5) × 100</span> (contoh: 3,85 / 5 × 100 = <strong>77</strong>).</div>`;
  } else if (kode === 'TKN-04' || kode === 'TKN-05') {
    extraNote = `<div style="margin-top:4px;"><strong>Kondisi Nihil (Surat 4421):</strong> Jika sepanjang tahun 2026 tidak ada permohonan/pengaduan masuk, isi <span class="mono">0</span>, jelaskan kondisi nihil pada uraian realisasi/hambatan, dan unggah <em>Surat Keterangan Nihil</em>.</div>`;
  } else if (sat.toLowerCase() === 'orang') { exNum = String(tNum); exTeks = `${tNum} orang (TA 2026)`; }
  else if (sat.toLowerCase() === 'lembaga') { exNum = String(tNum); exTeks = `${tNum} Lembaga (TA 2026)`; }
  else if (sat.toLowerCase() === 'laporan') { exNum = String(tNum); exTeks = `${tNum} Laporan (TA 2026)`; }
  return `
    <div><strong>Contoh Pengisian Realisasi (Target ${esc(tgt)}):</strong> Isi <em>Realisasi Angka</em> = <code style="background:#fff;border:1px solid #bfdbfe;padding:1px 5px;border-radius:4px;">${esc(exNum)}</code> dan <em>Uraian Realisasi</em> = <code style="background:#fff;border:1px solid #bfdbfe;padding:1px 5px;border-radius:4px;">${esc(exTeks)}</code>.</div>
    ${extraNote}
    <div class="muted" style="margin-top:3px;"><strong>Pembanding LHE Inspektorat (3.b.5–6):</strong> 2024: <span class="mono">${esc(m.hist_2024 || '-')}</span> &bull; 2025: <span class="mono">${esc(m.hist_2025 || '-')}</span> &bull; Standar Nasional: <span class="mono">${esc(m.benchmark_prov_ri || '-')}</span></div>
  `;
}

function renderInputList() {
  const fUnit = document.getElementById('filterUnit').value;
  const per = getActivePeriode();
  const fStatus = document.getElementById('filterStatus').value;
  const q = document.getElementById('searchInd').value.trim().toLowerCase();
  const user = STATE.user;
  const all = STATE.master || [];

  const listView = document.getElementById('inputListView');
  const wsView = document.getElementById('inputWorkspaceView');
  if (!ACTIVE_WS_KODE) {
    listView.classList.remove('hidden');
    wsView.classList.add('hidden');
  }

  const mineCount = all.filter((m) => canUserEditIndicator(user, m)).length;
  const pjLembagaCount = all.filter((m) => m.unit === 'LEMBAGA' && getIndicatorPjUnit(m) === user.unit).length;
  const unitCounts = {
    ALL: all.length,
    MINE: mineCount,
    RENDATIN: all.filter((m) => m.unit === 'RENDATIN').length,
    TEKNIS: all.filter((m) => m.unit === 'TEKNIS').length,
    KUL: all.filter((m) => m.unit === 'KUL').length,
    SDM: all.filter((m) => m.unit === 'SDM').length,
    LEMBAGA: all.filter((m) => m.unit === 'LEMBAGA').length,
  };
  const unitDefs = [
    ...(!user.isAdmin ? [{ key: 'MINE', label: 'Tugas Unit Saya' }] : []),
    { key: 'ALL', label: 'Semua Unit' },
    { key: 'RENDATIN', label: 'Rendatin' },
    { key: 'TEKNIS', label: 'Teknis' },
    { key: 'KUL', label: 'KUL' },
    { key: 'SDM', label: 'SDM' },
    { key: 'LEMBAGA', label: 'Lembaga' },
  ];
  document.getElementById('inputUnitPills').innerHTML = unitDefs.map((u) => `
    <button type="button" class="pill-tab ${fUnit === u.key ? 'active' : ''}" onclick="setInputUnitFilter('${u.key}')">
      <span>${u.label}</span>
      <span class="pill-count">${unitCounts[u.key]}</span>
    </button>`).join('');

  const unitPool = all.filter((m) => fUnit === 'ALL' || (fUnit === 'MINE' ? canUserEditIndicator(user, m) : m.unit === fUnit));
  const countBy = { ALL: unitPool.length, BELUM: 0, DRAFT: 0, SIAP_REVIU: 0, DITERIMA_VALID: 0, DITERIMA_CATATAN: 0, DIKEMBALIKAN: 0 };
  let noEvCnt = 0;

  unitPool.forEach((m) => {
    const cap = getCap(m.kode, per);
    const st = cap ? String(cap.status_verifikasi || 'DRAFT').toUpperCase() : 'BELUM';
    if (countBy[st] !== undefined) countBy[st] += 1;
    const totalEv = getEvs(m.kode, 'ALL').length + (m.level !== 'SUBBAGIAN'
      ? STATE.evidence.filter((e) => getDescendants(m.kode).map((c) => c.kode).includes(String(e.kode_ref).toUpperCase())).length
      : 0);
    if (cap && totalEv === 0) noEvCnt += 1;
  });

  const pills = [
    { key: 'ALL', label: 'Semua Status' },
    { key: 'BELUM', label: 'Belum Diisi' },
    { key: 'DRAFT', label: 'Draft' },
    { key: 'SIAP_REVIU', label: 'Siap Reviu' },
    { key: 'DITERIMA_VALID', label: 'Valid' },
    { key: 'DITERIMA_CATATAN', label: 'Catatan' },
    { key: 'DIKEMBALIKAN', label: 'Dikembalikan' },
  ];
  document.getElementById('inputPillTabs').innerHTML = pills.map((p) => `
    <button type="button" class="pill-tab ${fStatus === p.key ? 'active' : ''}" onclick="setInputStatusFilter('${p.key}')">
      <span>${p.label}</span>
      <span class="pill-count">${countBy[p.key]}</span>
    </button>`).join('');

  const unitLabel = fUnit === 'MINE' ? `Tugas & PJ ${user.unit}` : (fUnit === 'ALL' ? 'Semua Unit' : esc(fUnit));
  document.getElementById('inputInsightBanner').innerHTML = `
    <strong>Panduan Cepat (${unitLabel} &bull; ${esc(per)}):</strong>
    Klik <strong>Isi Sekarang &rarr;</strong> pada indikator yang ingin dikerjakan untuk membuka panduan dokumen wajib, unggah bukti, dan input realisasi secara bertahap.
    (${countBy.BELUM} belum diisi${noEvCnt ? `, ${noEvCnt} terisi tanpa bukti` : ''}${!user.isAdmin && pjLembagaCount > 0 ? ` &bull; termasuk <strong>${pjLembagaCount} IK Lembaga (PJ Data ${esc(user.unit)})</strong>` : ''}).
  `;

  const items = unitPool.filter((m) => {
    if (q && !(m.indikator + ' ' + m.sasaran + ' ' + m.kode + ' ' + (m.saran_evidence || '')).toLowerCase().includes(q)) return false;
    if (fStatus !== 'ALL') {
      const cap = getCap(m.kode, per);
      const st = cap ? String(cap.status_verifikasi || 'DRAFT').toUpperCase() : 'BELUM';
      if (st !== fStatus) return false;
    }
    return true;
  });

  WS_FILTERED_CODES = items.map((m) => m.kode);
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / INPUT_PAGE_SIZE));
  if (INPUT_PAGE > totalPages) INPUT_PAGE = totalPages;
  const startIdx = (INPUT_PAGE - 1) * INPUT_PAGE_SIZE;
  const pageItems = items.slice(startIdx, startIdx + INPUT_PAGE_SIZE);

  if (!totalItems) {
    document.getElementById('inputTable').innerHTML = `<tr><td colspan="6" class="muted" style="padding:18px;text-align:center;">Tidak ada indikator yang sesuai filter atau pencarian.</td></tr>`;
    document.getElementById('inputPagination').innerHTML = '';
    return;
  }

  let html = `<thead><tr><th>Kode</th><th>Indikator Kinerja &amp; Dokumen Wajib</th><th>Realisasi</th><th>Bukti</th><th>Status</th><th style="text-align:right;">Aksi</th></tr></thead><tbody>`;
  pageItems.forEach((m) => {
    const cap = getCap(m.kode, per);
    const perf = computePerformance(m, cap);
    const evs = getEvs(m.kode, 'ALL');
    const inheritedEvs = m.level !== 'SUBBAGIAN'
      ? STATE.evidence.filter((e) => getDescendants(m.kode).map((c) => c.kode).includes(String(e.kode_ref).toUpperCase()))
      : [];
    const totalEvCount = evs.length + inheritedEvs.length;
    const canEdit = canUserEditIndicator(user, m);
    const pjUnit = m.unit === 'LEMBAGA' ? getIndicatorPjUnit(m) : '';

    const evBadgeCls = totalEvCount > 0 ? (cap && isVerifiedStatus(cap.status_verifikasi) ? 'b-ok' : 'b-info') : 'b-muted';
    const docHint = String(m.saran_evidence || '-').replace(/\s+/g, ' ');
    const docShort = docHint.length > 72 ? docHint.slice(0, 72) + '...' : docHint;

    const st = cap ? String(cap.status_verifikasi || 'DRAFT').toUpperCase() : 'BELUM';
    let btnLabel = 'Lihat';
    let btnClass = 'btn btn-sm td-nowrap';
    if (canEdit) {
      if (st === 'BELUM') { btnLabel = 'Isi Sekarang &rarr;'; btnClass = 'btn btn-primary btn-sm td-nowrap'; }
      else if (st === 'DRAFT' || st === 'DIKEMBALIKAN') { btnLabel = 'Lanjutkan &rarr;'; }
      else { btnLabel = 'Kelola &rarr;'; }
    }

    html += `<tr>
      <td class="mono td-nowrap"><strong>${esc(m.kode)}</strong><div class="muted">${esc(m.unit)}</div>${pjUnit ? `<div style="margin-top:2px;"><span class="badge b-info" style="font-size:10px;">PJ: ${esc(pjUnit)}</span></div>` : ''}</td>
      <td>
        <strong style="color:var(--ink-strong);">${esc(m.indikator)}</strong>
        <div class="muted">Target: <span class="mono">${esc(m.target_2026)}</span> &bull; Wajib: ${esc(docShort)}</div>
      </td>
      <td class="mono td-nowrap">${cap ? `<strong>${esc(cap.realisasi_teks || cap.realisasi_numerik)}</strong><div class="muted">${esc(perf.pctDisplay)}</div>` : '<span class="muted">-</span>'}</td>
      <td class="td-nowrap">
        <span class="badge ${evBadgeCls}">${totalEvCount} file</span>
        ${(totalEvCount > 0 && getIndicatorDriveFolderUrl(m.kode, m.unit)) ? `<div><a href="${safeHref(getIndicatorDriveFolderUrl(m.kode, m.unit))}" target="_blank" rel="noopener noreferrer" style="font-size:11px;color:var(--kpu-red);text-decoration:none;font-weight:600;">Folder Drive &nearr;</a></div>` : ''}
      </td>
      <td class="td-nowrap">${cap ? statusInline(cap.status_verifikasi) : statusInline('BELUM')}</td>
      <td style="text-align:right;"><button type="button" class="${btnClass}" onclick="openInputWorkspace('${esc(m.kode)}')">${btnLabel}</button></td>
    </tr>`;
  });
  html += `</tbody>`;
  document.getElementById('inputTable').innerHTML = html;

  const endIdx = Math.min(totalItems, startIdx + pageItems.length);
  document.getElementById('inputPagination').innerHTML = `
    <span class="muted">Menampilkan <strong>${startIdx + 1}&ndash;${endIdx}</strong> dari <strong>${totalItems}</strong> indikator</span>
    <div style="display:flex;gap:6px;">
      <button type="button" class="btn btn-sm" ${INPUT_PAGE <= 1 ? 'disabled' : ''} onclick="changeInputPage(-1)">&larr; Sebelumnya</button>
      <button type="button" class="btn btn-sm" ${INPUT_PAGE >= totalPages ? 'disabled' : ''} onclick="changeInputPage(1)">Berikutnya &rarr;</button>
    </div>
  `;
}

function openInputWorkspace(kode) {
  if (ACTIVE_WS_KODE !== kode) ACTIVE_WS_STEP = 1;
  ACTIVE_WS_KODE = kode;
  const btn = document.querySelector('.nav-item[data-tab="input"]');
  switchTab('input', btn);
  document.getElementById('inputListView').classList.add('hidden');
  document.getElementById('inputWorkspaceView').classList.remove('hidden');
  renderWorkspaceDetail(kode);
  switchWsStep(ACTIVE_WS_STEP);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function switchWsStep(stepNum) {
  ACTIVE_WS_STEP = stepNum;
  [1, 2, 3].forEach((n) => {
    const card = document.getElementById('wsStep' + n);
    const tab = document.getElementById('wsTab' + n);
    if (card) card.classList.toggle('hidden', n !== stepNum);
    if (tab) tab.classList.toggle('active', n === stepNum);
  });
}

function updateWsStepTabs() {
  if (!ACTIVE_WS_KODE || !STATE) return;
  const m = (STATE.master || []).find((x) => x.kode === ACTIVE_WS_KODE);
  if (!m) return;
  const per = getActivePeriode();
  const cap = getCap(ACTIVE_WS_KODE, per);
  const directEvs = getEvs(ACTIVE_WS_KODE, 'ALL');
  const descEvs = m.level !== 'SUBBAGIAN'
    ? STATE.evidence.filter((e) => getDescendants(ACTIVE_WS_KODE).map((c) => c.kode).includes(String(e.kode_ref).toUpperCase()))
    : [];
  const evTotal = directEvs.length + descEvs.length;

  const val = document.getElementById('wsRealNum').value;
  const teksVal = (document.getElementById('wsRealTeks').value || '').trim();
  const upayaVal = (document.getElementById('wsUpaya').value || '').trim();
  const solusiVal = (document.getElementById('wsSolusi').value || '').trim();
  const perf = val !== '' ? computePerformance(m, { realisasi_numerik: Number(val) }) : computePerformance(m, cap);

  const p1 = document.getElementById('wsTab1Pill');
  const p2 = document.getElementById('wsTab2Pill');
  const p3 = document.getElementById('wsTab3Pill');
  if (p1) p1.textContent = evTotal > 0 ? `${evTotal} file` : 'Wajib bukti';
  if (p2) p2.textContent = (val !== '' || teksVal) ? (perf.pct !== null ? perf.pctDisplay : 'Terisi') : 'Wajib isi';
  if (p3) {
    const miss3 = (!upayaVal || !solusiVal);
    p3.textContent = miss3 ? 'Wajib uraian' : (cap ? String(cap.status_verifikasi || 'DRAFT').replace('_', ' ') : 'Siap simpan');
  }
}

async function closeInputWorkspace() {
  if (!(await guardUnsavedWorkspace())) return;
  ACTIVE_WS_KODE = null;
  setWsDirty(false);
  document.getElementById('inputWorkspaceView').classList.add('hidden');
  document.getElementById('inputListView').classList.remove('hidden');
  renderInputList();
}

async function navigateWorkspace(delta) {
  if (!WS_FILTERED_CODES.length || !ACTIVE_WS_KODE) return;
  if (!(await guardUnsavedWorkspace())) return;
  const idx = WS_FILTERED_CODES.indexOf(ACTIVE_WS_KODE);
  if (idx === -1) return;
  const nextIdx = idx + delta;
  if (nextIdx >= 0 && nextIdx < WS_FILTERED_CODES.length) {
    openInputWorkspace(WS_FILTERED_CODES[nextIdx]);
  }
}

function renderWorkspaceDetail(kode) {
  const m = (STATE.master || []).find((x) => x.kode === kode);
  if (!m) return closeInputWorkspace();

  const per = getActivePeriode();
  const cap = getCap(kode, per) || {};
  const user = STATE.user;
  const canEdit = canUserEditIndicator(user, m);
  ACTIVE_WS_CAN_EDIT = canEdit;
  const pjUnit = m.unit === 'LEMBAGA' ? getIndicatorPjUnit(m) : '';

  document.getElementById('wsUnitBadge').textContent = pjUnit ? `${m.unit} • PJ ${pjUnit}` : m.unit;
  document.getElementById('wsKodeBadge').textContent = m.kode;
  document.getElementById('wsStatusBadge').innerHTML = cap.status_verifikasi ? statusInline(cap.status_verifikasi) : statusInline('BELUM');
  document.getElementById('wsPeriodeBadge').textContent = per;

  const idx = WS_FILTERED_CODES.indexOf(kode);
  document.getElementById('btnWsPrev').disabled = (idx <= 0);
  document.getElementById('btnWsNext').disabled = (idx === -1 || idx >= WS_FILTERED_CODES.length - 1);

  document.getElementById('wsTitle').textContent = m.indikator;
  document.getElementById('wsSasaran').textContent = `Sasaran: ${m.sasaran}`;
  document.getElementById('wsTarget').textContent = m.target_2026;
  document.getElementById('wsSatuan').textContent = m.satuan;
  document.getElementById('wsKarakter').textContent = getKarakteristik(m);
  document.getElementById('wsDO').textContent = m.definisi_operasional || '-';
  document.getElementById('wsFormulasi').textContent = m.formulasi || '-';
  document.getElementById('wsHistRow').innerHTML = `<strong>Historis &amp; Renstra:</strong> 2024: ${esc(m.hist_2024 || '-')} &bull; 2025: ${esc(m.hist_2025 || '-')} &bull; Target Renstra 2029: ${esc(m.target_renstra || '-')} &bull; Standar KPU RI: ${esc(m.benchmark_prov_ri || '-')}`;

  let assistHtml = '';
  if (per === 'TAHUNAN') {
    const qList = ['TW1', 'TW2', 'TW3', 'TW4'].map((q) => {
      const qc = getCap(kode, q);
      return `${q}: <strong>${qc ? esc(qc.realisasi_teks || qc.realisasi_numerik) : '-'}</strong>`;
    }).join(' &bull; ');
    const hasAnyQ = ['TW1', 'TW2', 'TW3', 'TW4'].some((q) => !!getCap(kode, q));
    if (hasAnyQ) {
      assistHtml += `<div class="alert alert-info">
        <div><strong>Rekap Triwulan Tersedia:</strong> ${qList}</div>
        ${canEdit ? `<button type="button" class="btn btn-sm" onclick="pullWsFromQuarters('${esc(kode)}')">Tarik Data TW1&ndash;TW4</button>` : ''}
      </div>`;
    }
  }
  if (m.level !== 'SUBBAGIAN') {
    const descSum = summarizeDescendants(kode, per);
    const estBits = [];
    if (descSum.avgPct !== null) {
      estBits.push(`Estimasi rata-rata capaian pendukung: <strong>${descSum.avgPct}%</strong>`);
    }
    if (descSum.sumPagu > 0) {
      estBits.push(`Total anggaran pendukung: Pagu <strong>${fmtRp(descSum.sumPagu)}</strong> &bull; Realisasi <strong>${fmtRp(descSum.sumRealAngg)}</strong>`);
    }
    assistHtml += `<div class="alert alert-info">
      <div>
        <div><strong>Dukungan Subbagian Indikator Induk (${esc(per)}):</strong> ${descSum.filled.length} dari ${descSum.children.length} indikator pendukung sudah terisi.</div>
        ${estBits.length ? `<div class="muted" style="margin-top:3px;color:#1e3a8a;">${estBits.join(' &bull; ')}</div>` : ''}
      </div>
      ${canEdit && descSum.filled.length > 0 ? `
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          ${descSum.avgPct !== null && m.satuan === '%' ? `<button type="button" class="btn btn-sm" onclick="applyDescendantEstimate('${esc(kode)}',${descSum.avgPct})">Gunakan Estimasi (${descSum.avgPct}%)</button>` : ''}
          <button type="button" class="btn btn-primary btn-sm" onclick="pullWsFromDescendants('${esc(kode)}','${esc(per)}')">Tarik Ringkasan &amp; Anggaran</button>
        </div>` : ''}
    </div>`;
  }
  document.getElementById('wsAssistWrap').innerHTML = assistHtml;

  // Step 1: Evidence guide & list
  document.getElementById('wsEvGuide').innerHTML = buildEvidenceGuideHtml(m, per);
  const evs = getEvs(kode, 'ALL');
  document.getElementById('wsEvList').innerHTML = evs.length
    ? evs.map((ev) => `
      <div class="ev-chip">
        <span class="badge b-muted">${esc(ev.jenis_evidence)}</span>
        <a href="${safeHref(ev.url_asli)}" target="_blank" rel="noopener noreferrer">${esc(ev.judul_file)}</a>
        <span class="muted">(${esc(ev.periode)} &bull; ${esc(ev.uploaded_by)})</span>
        ${(user.isAdmin || String(ev.uploaded_by).toLowerCase() === user.email)
          ? `<button type="button" class="btn btn-secondary btn-sm" style="padding:1px 6px;" onclick="removeEvidence('${esc(ev.id_evidence)}')" aria-label="Hapus">&times;</button>`
          : ''}
      </div>`).join('')
    : '<span class="muted">Belum ada bukti dukung yang diunggah langsung pada indikator ini.</span>';

  let inheritedEvs = [];
  if (m.level !== 'SUBBAGIAN') {
    const childCodes = getDescendants(kode).map((c) => c.kode);
    inheritedEvs = STATE.evidence.filter((e) => childCodes.includes(String(e.kode_ref).toUpperCase()));
  }
  document.getElementById('wsInheritedEvList').innerHTML = inheritedEvs.length
    ? `<div class="muted" style="margin-bottom:5px;"><strong>Evidence Turunan dari Subbagian Pendukung (${inheritedEvs.length}):</strong></div>
       <div class="ev-list" style="margin-top:0;">${inheritedEvs.map((ev) => `
         <div class="ev-chip inherited">
           <span class="badge b-unit mono">${esc(ev.unit)}/${esc(ev.kode_ref)}</span>
           <a href="${safeHref(ev.url_asli)}" target="_blank" rel="noopener noreferrer">${esc(ev.judul_file)}</a>
         </div>`).join('')}</div>`
    : '';
  document.getElementById('wsEvActions').classList.toggle('hidden', !canEdit);
  const wsFolderUrl = getIndicatorDriveFolderUrl(kode, m.unit);
  const evBtnsWrap = document.querySelector('#wsEvActions > div:last-child');
  if (evBtnsWrap) {
    evBtnsWrap.innerHTML = `
      <button type="button" class="btn btn-primary btn-sm" onclick="openWsEvidence('UPLOAD')">+ Upload File ke Drive</button>
      <button type="button" class="btn btn-sm" onclick="openWsEvidence('LINK')">+ Tempel Link Drive</button>
      ${wsFolderUrl ? `<a class="btn btn-sm" target="_blank" rel="noopener noreferrer" href="${safeHref(wsFolderUrl)}">Buka Folder Drive &nearr;</a>` : ''}
    `;
  }

  // Step 2: Realisasi & Anggaran
  document.getElementById('wsContohRealisasi').innerHTML = buildRealisasiExampleHtml(m);
  document.getElementById('wsRealNum').value = cap.realisasi_numerik !== undefined ? cap.realisasi_numerik : '';
  document.getElementById('wsRealTeks').value = cap.realisasi_teks || '';
  document.getElementById('wsPagu').value = cap.pagu_anggaran || '';
  document.getElementById('wsRealAngg').value = cap.realisasi_anggaran || '';
  document.getElementById('wsAnggaranDetails').open = !!(cap.pagu_anggaran || cap.realisasi_anggaran);

  // Step 3: Uraian & Aksi
  document.getElementById('wsUpaya').value = cap.upaya_kegiatan || '';
  document.getElementById('wsKendala').value = cap.kendala_hambatan || '';
  document.getElementById('wsSolusi').value = cap.solusi_rtl || '';
  document.getElementById('wsCatatanReviu').value = cap.catatan_reviu || '';

  const noteBox = document.getElementById('wsReviuNoteAlert');
  if (cap.catatan_reviu) {
    noteBox.innerHTML = `<div><strong>Catatan Verifikator:</strong> ${esc(cap.catatan_reviu)}</div>`;
    noteBox.classList.remove('hidden');
  } else {
    noteBox.classList.add('hidden');
  }

  ['wsRealNum', 'wsRealTeks', 'wsPagu', 'wsRealAngg', 'wsUpaya', 'wsKendala', 'wsSolusi'].forEach((id) => {
    document.getElementById(id).disabled = !canEdit;
  });
  document.getElementById('wsActionBar').classList.toggle('hidden', !canEdit);
  document.getElementById('wsAdminBar').classList.toggle('hidden', !user.isAdmin);
  const btnStep2Draft = document.getElementById('btnSaveDraftStep2');
  if (btnStep2Draft) btnStep2Draft.classList.toggle('hidden', !canEdit);

  setWsDirty(false);
  previewWsPct();
  previewWsEfficiency();
  updateWsStepTabs();
}

function openWsEvidence(mode) {
  if (!ACTIVE_WS_KODE) return;
  const m = STATE.master.find((x) => x.kode === ACTIVE_WS_KODE);
  if (!m) return;
  openEvModal(m.kode, m.unit, getActivePeriode());
  switchEvMode(mode);
}

function onWsRealNumInput() {
  const m = (STATE.master || []).find((x) => x.kode === ACTIVE_WS_KODE);
  const val = document.getElementById('wsRealNum').value;
  const teksEl = document.getElementById('wsRealTeks');
  if (m && val !== '' && (!teksEl.value || teksEl.dataset.auto === '1')) {
    const sat = String(m.satuan || '');
    if (sat === 'Predikat') {
      const g = findSakipGradeByScore(Number(val));
      teksEl.value = g ? `${val} (${g.grade})` : val;
    } else {
      teksEl.value = sat === '%' ? `${val}%` : (sat === 'Nilai' ? val : `${val} ${sat}`.trim());
    }
    teksEl.dataset.auto = '1';
  }
  markWsDirty();
  previewWsPct();
  previewWsEfficiency();
  updateWsStepTabs();
}

function previewWsPct() {
  const m = (STATE.master || []).find((x) => x.kode === ACTIVE_WS_KODE);
  const val = document.getElementById('wsRealNum').value;
  const box = document.getElementById('wsPredikatBox');
  const overBox = document.getElementById('wsOver110Alert');
  if (!m || val === '') {
    box.className = 'predikat-live';
    box.innerHTML = `<div><div class="muted">Estimasi Capaian Kinerja</div><strong style="font-size:15px;">Belum diisi</strong></div><span class="badge b-muted">-</span>`;
    overBox.classList.add('hidden');
    return;
  }
  const perf = computePerformance(m, { realisasi_numerik: Number(val) });
  const tone = perf.badgeClass.replace('b-', 'is-');
  box.className = `predikat-live ${tone}`;
  box.innerHTML = `
    <div>
      <div class="muted">Estimasi Capaian Kinerja${perf.sakipGrade ? ' &bull; Predikat SAKIP: <strong>' + esc(perf.sakipGrade) + '</strong>' : ''}</div>
      <strong style="font-size:17px;">${esc(perf.pctDisplay)} &mdash; ${esc(perf.predikat)}</strong>
    </div>
    <span class="badge ${perf.badgeClass}">${esc(perf.predikat)}${perf.sakipGrade ? ' (' + esc(perf.sakipGrade) + ')' : ''}</span>
  `;
  if (perf.over110) {
    overBox.innerHTML = `<div><strong>Perhatian Surat 4421 (&gt;110%):</strong> Capaian melebihi 110% (${esc(perf.pctDisplay)}). Mohon jelaskan rasional ketepatan penetapan target awal pada kolom <em>Upaya / Faktor Keberhasilan</em> di bawah.</div>`;
    overBox.classList.remove('hidden');
  } else {
    overBox.classList.add('hidden');
  }
}

function previewWsEfficiency() {
  const pagu = Number(document.getElementById('wsPagu').value || 0);
  const real = Number(document.getElementById('wsRealAngg').value || 0);
  const m = (STATE.master || []).find((x) => x.kode === ACTIVE_WS_KODE);
  const val = document.getElementById('wsRealNum').value;
  const el = document.getElementById('wsEffPreview');
  if (pagu <= 0) { el.textContent = ''; return; }
  const perf = val !== '' ? computePerformance(m, { realisasi_numerik: Number(val) }) : { pct: 100 };
  const eff = computeEfficiencyPMK([{ pagu: pagu, realAngg: real, pct: perf.pct }]);
  el.innerHTML = eff.effPct !== null
    ? `Serapan: <strong>${eff.serapanPct}%</strong> &bull; Efisiensi (PMK 214): <strong>${eff.effPct}% (${eff.kategori})</strong>${eff.anomali ? ' <span style="color:var(--err-fg);">Anomali (&gt;90% serapan, &lt;85% capaian)</span>' : ''}`
    : '';
}

function pullWsFromQuarters(kode) {
  const m = STATE.master.find((x) => x.kode === kode);
  const qData = ['TW1', 'TW2', 'TW3', 'TW4'].map((q) => ({ q: q, c: getCap(kode, q) })).filter((x) => !!x.c);
  if (!qData.length) return showToast('Belum ada data pada TW1-TW4.');
  const nums = qData.map((x) => Number(x.c.realisasi_numerik)).filter((n) => !isNaN(n) && n !== 0);
  const isCount = ['Laporan', 'Orang', 'Lembaga'].includes(m.satuan);
  if (nums.length) {
    const val = isCount ? nums.reduce((a, b) => a + b, 0) : nums[nums.length - 1];
    document.getElementById('wsRealNum').value = val;
    if (!document.getElementById('wsRealTeks').value) {
      document.getElementById('wsRealTeks').value = m.satuan === '%' ? val + '%' : `${val} ${m.satuan}`;
    }
    previewWsPct();
  }
  const joinField = (f) => qData.filter((x) => x.c[f]).map((x) => `[${x.q}] ${x.c[f]}`).join('\n');
  document.getElementById('wsUpaya').value = joinField('upaya_kegiatan');
  document.getElementById('wsKendala').value = joinField('kendala_hambatan');
  document.getElementById('wsSolusi').value = joinField('solusi_rtl');
  markWsDirty();
  updateWsStepTabs();
  showToast('Data TW1-TW4 berhasil ditarik (klik Simpan Draft untuk menyimpan).');
}

function applyDescendantEstimate(kode, estVal) {
  const m = (STATE.master || []).find((x) => x.kode === kode);
  if (!m) return;
  const numEl = document.getElementById('wsRealNum');
  const teksEl = document.getElementById('wsRealTeks');
  if (numEl) numEl.value = estVal;
  if (teksEl) {
    teksEl.value = m.satuan === '%' ? `${estVal}%` : `${estVal} ${m.satuan}`.trim();
    teksEl.dataset.auto = '1';
  }
  switchWsStep(2);
  markWsDirty();
  previewWsPct();
  previewWsEfficiency();
  updateWsStepTabs();
  showToast(`Estimasi ${estVal}% diterapkan ke Langkah 2 (klik Simpan Draft setelah cocok).`, 4500);
}

function pullWsFromDescendants(kode, periode) {
  const summary = summarizeDescendants(kode, periode);
  const filled = summary.filled;
  if (!filled.length) return showToast('Belum ada indikator pendukung yang terisi pada periode ini.');
  document.getElementById('wsUpaya').value = filled.map((x) => `- [${x.m.unit}/${x.m.kode}] Realisasi: ${x.c.realisasi_teks || x.c.realisasi_numerik}. ${x.c.upaya_kegiatan || ''}`.trim()).join('\n');
  const kends = filled.filter((x) => x.c.kendala_hambatan).map((x) => `- [${x.m.unit}/${x.m.kode}] ${x.c.kendala_hambatan}`);
  const rtls = filled.filter((x) => x.c.solusi_rtl).map((x) => `- [${x.m.unit}/${x.m.kode}] ${x.c.solusi_rtl}`);
  if (kends.length) document.getElementById('wsKendala').value = kends.join('\n');
  if (rtls.length) document.getElementById('wsSolusi').value = rtls.join('\n');

  if (summary.sumPagu > 0 || summary.sumRealAngg > 0) {
    document.getElementById('wsPagu').value = summary.sumPagu;
    document.getElementById('wsRealAngg').value = summary.sumRealAngg;
    const det = document.getElementById('wsAnggaranDetails');
    if (det) det.open = true;
  }
  markWsDirty();
  previewWsPct();
  previewWsEfficiency();
  updateWsStepTabs();

  const notes = [`Ringkasan ${filled.length} pendukung ditarik`];
  if (summary.sumPagu > 0) notes.push(`Pagu ${fmtRp(summary.sumPagu)}`);
  if (summary.avgPct !== null) notes.push(`Estimasi rata-rata ${summary.avgPct}%`);
  showToast(notes.join(' • ') + ' (klik Simpan Draft untuk menyimpan).', 4500);
}

function openVerifFromWorkspace() {
  if (!ACTIVE_WS_KODE) return;
  openVerifModal(ACTIVE_WS_KODE, getActivePeriode());
}

async function saveWorkspaceCapaian(targetStatus, opts) {
  const kode = ACTIVE_WS_KODE;
  const per = getActivePeriode();
  const m = STATE.master.find((x) => x.kode === kode);
  if (!m) return false;

  const directEvs = getEvs(kode, 'ALL');
  const descEvs = m.level !== 'SUBBAGIAN'
    ? STATE.evidence.filter((e) => getDescendants(kode).map((c) => c.kode).includes(String(e.kode_ref).toUpperCase()))
    : [];
  const totalEv = directEvs.length + descEvs.length;

  const realNum = document.getElementById('wsRealNum').value;
  const realTeks = document.getElementById('wsRealTeks').value.trim();
  const paguVal = document.getElementById('wsPagu').value;
  const realAnggVal = document.getElementById('wsRealAngg').value;
  const upaya = document.getElementById('wsUpaya').value.trim();
  const kendala = document.getElementById('wsKendala').value.trim();
  const solusi = document.getElementById('wsSolusi').value.trim();

  if (targetStatus === 'DRAFT') {
    if (realNum === '' && !realTeks && !upaya && !solusi && !kendala && !paguVal && !realAnggVal && totalEv === 0) {
      showToast('Isi minimal satu kolom atau unggah bukti dukung sebelum menyimpan Draft.', 4000);
      return false;
    }
  } else {
    if (totalEv === 0) {
      switchWsStep(1);
      showToast(
        targetStatus === 'DITERIMA_VALID'
          ? 'Ditolak: Sesuai Surat 4421 poin 7d, indikator tanpa bukti dukung tidak dapat disahkan VALID.'
          : 'Kolom wajib kurang: Unggah minimal 1 bukti dukung di Langkah 1 sebelum mengajukan verifikasi.',
        5000
      );
      return false;
    }
    if (realNum === '' || !realTeks) {
      switchWsStep(2);
      setTimeout(() => document.getElementById(realNum === '' ? 'wsRealNum' : 'wsRealTeks').focus(), 80);
      showToast('Kolom wajib kurang: Lengkapi Realisasi Angka dan Uraian Realisasi pada Langkah 2.', 4500);
      return false;
    }
    if (!upaya || !solusi) {
      switchWsStep(3);
      setTimeout(() => document.getElementById(!upaya ? 'wsUpaya' : 'wsSolusi').focus(), 80);
      showToast('Kolom wajib kurang: Lengkapi Upaya Nyata dan Rencana Perbaikan 2027 pada Langkah 3.', 4500);
      return false;
    }
    const perfCheck = computePerformance(m, { realisasi_numerik: Number(realNum) });
    if (perfCheck.over110 && upaya.length < 25) {
      switchWsStep(3);
      setTimeout(() => document.getElementById('wsUpaya').focus(), 80);
      showToast('Capaian >110%: Jelaskan rasional ketepatan penetapan target awal di kolom Upaya Nyata.', 5000);
      return false;
    }
  }

  showToast('Menyimpan capaian ke Google Sheets...');
  try {
    await apiCall('saveCapaian', {
      kode: kode,
      periode: per,
      realisasi_teks: realTeks,
      realisasi_numerik: realNum,
      pagu_anggaran: paguVal,
      realisasi_anggaran: realAnggVal,
      upaya_kegiatan: upaya,
      kendala_hambatan: kendala,
      solusi_rtl: solusi,
      status_verifikasi: targetStatus,
      catatan_reviu: document.getElementById('wsCatatanReviu').value,
    });
    setWsDirty(false);
    await reloadData();
    if (opts && opts.keepOpen && ACTIVE_WS_KODE) {
      switchWsStep(ACTIVE_WS_STEP);
    }
    showToast(targetStatus === 'DRAFT' ? 'Draft berhasil disimpan ke Google Sheets.' : `Status diperbarui: ${targetStatus}`);
    return true;
  } catch (err) {
    showToast('Gagal: ' + err.message, 5000);
    return false;
  }
}

function openCapaianModal(kode, periode) {
  openInputWorkspace(kode);
}

// ---------------- LEMBAR VERIFIKASI (LAMPIRAN II SURAT 4421) ----------------
function renderVerifTab() {
  const per = getActivePeriode();
  const fUnit = VERIF_FILTER_UNIT;
  const q = (document.getElementById('verifSearch').value || '').trim().toLowerCase();
  const all = STATE.master || [];

  const unitCounts = {
    ALL: all.length,
    RENDATIN: all.filter((m) => m.unit === 'RENDATIN').length,
    TEKNIS: all.filter((m) => m.unit === 'TEKNIS').length,
    KUL: all.filter((m) => m.unit === 'KUL').length,
    SDM: all.filter((m) => m.unit === 'SDM').length,
    LEMBAGA: all.filter((m) => m.unit === 'LEMBAGA').length,
  };
  const vUnits = [
    { key: 'ALL', label: 'Semua Unit' },
    { key: 'RENDATIN', label: 'Rendatin' },
    { key: 'TEKNIS', label: 'Teknis' },
    { key: 'KUL', label: 'KUL' },
    { key: 'SDM', label: 'SDM' },
    { key: 'LEMBAGA', label: 'Lembaga' },
  ];
  document.getElementById('verifUnitPills').innerHTML = vUnits.map((u) => `
    <button type="button" class="pill-tab ${fUnit === u.key ? 'active' : ''}" onclick="setVerifUnitFilter('${u.key}')">
      <span>${u.label}</span>
      <span class="pill-count">${unitCounts[u.key]}</span>
    </button>`).join('');

  const baseList = all.filter((m) => fUnit === 'ALL' || m.unit === fUnit);
  const counts = { ALL: baseList.length, SIAP_REVIU: 0, DITERIMA_VALID: 0, DITERIMA_CATATAN: 0, DIKEMBALIKAN: 0, BELUM: 0 };
  baseList.forEach((m) => {
    const cap = getCap(m.kode, per);
    const st = cap ? String(cap.status_verifikasi || 'DRAFT').toUpperCase() : 'BELUM';
    if (counts[st] !== undefined) counts[st] += 1;
    else if (st === 'DRAFT') counts.BELUM += 1;
  });

  const vPills = [
    { key: 'ALL', label: 'Semua Status' },
    { key: 'SIAP_REVIU', label: 'Siap Reviu' },
    { key: 'DITERIMA_VALID', label: 'Valid' },
    { key: 'DITERIMA_CATATAN', label: 'Dengan Catatan' },
    { key: 'DIKEMBALIKAN', label: 'Dikembalikan' },
    { key: 'BELUM', label: 'Draft / Belum' },
  ];
  document.getElementById('verifPillTabs').innerHTML = vPills.map((p) => `
    <button type="button" class="pill-tab ${VERIF_FILTER_STATUS === p.key ? 'active' : ''}" onclick="setVerifStatusFilter('${p.key}')">
      <span>${p.label}</span>
      <span class="pill-count">${counts[p.key]}</span>
    </button>`).join('');

  document.getElementById('verifInsight').innerHTML = `<strong>Pengendalian Kualitas (${fUnit === 'ALL' ? 'Semua Unit' : esc(fUnit)} &bull; ${esc(per)}):</strong> ${counts.SIAP_REVIU} indikator menunggu cross-check 5 kriteria &bull; ${counts.DITERIMA_VALID} sudah disahkan Valid &bull; ${counts.BELUM} masih draft/belum diisi. Data tanpa bukti dukung tidak dapat disahkan VALID.`;

  const list = baseList.filter((m) => {
    if (q && !(m.kode + ' ' + m.indikator + ' ' + m.unit).toLowerCase().includes(q)) return false;
    if (VERIF_FILTER_STATUS !== 'ALL') {
      const cap = getCap(m.kode, per);
      const st = cap ? String(cap.status_verifikasi || 'DRAFT').toUpperCase() : 'BELUM';
      if (VERIF_FILTER_STATUS === 'BELUM') return st === 'BELUM' || st === 'DRAFT';
      return st === VERIF_FILTER_STATUS;
    }
    return true;
  });

  const totalItems = list.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / VERIF_PAGE_SIZE));
  if (VERIF_PAGE > totalPages) VERIF_PAGE = totalPages;
  const startIdx = (VERIF_PAGE - 1) * VERIF_PAGE_SIZE;
  const pageItems = list.slice(startIdx, startIdx + VERIF_PAGE_SIZE);

  if (!totalItems) {
    document.getElementById('verifTable').innerHTML = `<tr><td colspan="6" class="muted" style="padding:18px;text-align:center;">Tidak ada indikator pada filter verifikasi ini.</td></tr>`;
    document.getElementById('verifPagination').innerHTML = '';
    return;
  }

  let html = `<thead><tr><th>Kode &amp; Unit</th><th>Indikator</th><th>Realisasi &amp; Predikat</th><th>Evidence</th><th>Status Verifikasi</th><th style="text-align:right;">Aksi</th></tr></thead><tbody>`;
  pageItems.forEach((m) => {
    const cap = getCap(m.kode, per);
    const perf = computePerformance(m, cap);
    const evCount = getEvs(m.kode, 'ALL').length + (m.level !== 'SUBBAGIAN'
      ? STATE.evidence.filter((e) => getDescendants(m.kode).map((c) => c.kode).includes(String(e.kode_ref).toUpperCase())).length
      : 0);
    html += `<tr>
      <td class="td-nowrap"><span class="badge b-unit">${esc(m.unit)}</span><div class="mono" style="margin-top:4px;"><strong>${esc(m.kode)}</strong></div></td>
      <td>${esc(m.indikator)}<div class="muted">Target: <span class="mono">${esc(m.target_2026)}</span></div></td>
      <td class="td-nowrap">${cap ? `<strong>${esc(cap.realisasi_teks || cap.realisasi_numerik)}</strong><div><span class="badge ${perf.badgeClass}">${esc(perf.predikat)} (${esc(perf.pctDisplay)})</span></div>` : '<span class="muted">Belum diisi</span>'}</td>
      <td class="td-nowrap">
        <span class="mono">${evCount} item</span>
        ${(evCount > 0 && getIndicatorDriveFolderUrl(m.kode, m.unit)) ? `<div><a href="${safeHref(getIndicatorDriveFolderUrl(m.kode, m.unit))}" target="_blank" rel="noopener noreferrer" style="font-size:11px;color:var(--kpu-red);text-decoration:none;font-weight:600;">Folder Drive &nearr;</a></div>` : ''}
      </td>
      <td class="td-nowrap">${cap ? statusInline(cap.status_verifikasi) : statusInline('BELUM')}</td>
      <td style="text-align:right;">${cap ? `<button type="button" class="btn btn-sm td-nowrap" onclick="openVerifModal('${esc(m.kode)}','${esc(per)}')">Periksa</button>` : '<span class="muted">-</span>'}</td>
    </tr>`;
  });
  html += `</tbody>`;
  document.getElementById('verifTable').innerHTML = html;

  const endIdx = Math.min(totalItems, startIdx + pageItems.length);
  document.getElementById('verifPagination').innerHTML = `
    <span class="muted">Menampilkan <strong>${startIdx + 1}&ndash;${endIdx}</strong> dari <strong>${totalItems}</strong> indikator</span>
    <div style="display:flex;gap:6px;">
      <button type="button" class="btn btn-sm" ${VERIF_PAGE <= 1 ? 'disabled' : ''} onclick="changeVerifPage(-1)">&larr; Sebelumnya</button>
      <button type="button" class="btn btn-sm" ${VERIF_PAGE >= totalPages ? 'disabled' : ''} onclick="changeVerifPage(1)">Berikutnya &rarr;</button>
    </div>
  `;
}

function openVerifModal(kode, periode) {
  const m = STATE.master.find((x) => x.kode === kode);
  const cap = getCap(kode, periode);
  if (!cap) return showToast('Indikator belum diisi pada periode ' + periode);

  const perf = computePerformance(m, cap);
  const directEvs = getEvs(kode, 'ALL');
  const descEvs = m.level !== 'SUBBAGIAN'
    ? STATE.evidence.filter((e) => getDescendants(kode).map((c) => c.kode).includes(String(e.kode_ref).toUpperCase()))
    : [];
  const allModalEvs = [...directEvs, ...descEvs];
  const evCount = allModalEvs.length;
  const folderUrl = getIndicatorDriveFolderUrl(kode, m.unit);

  let detail = {};
  if (cap.verif_detail_json) {
    try { detail = JSON.parse(cap.verif_detail_json); } catch (e) {}
  }

  document.getElementById('vKode').value = kode;
  document.getElementById('vPeriode').value = periode;
  document.getElementById('vTitle').textContent = `Lembar Verifikasi Data Kinerja (${kode} - ${periode})`;
  document.getElementById('vSub').textContent = `${m.unit} | ${m.indikator}`;
  const evLinksHtml = allModalEvs.length
    ? `<div style="margin-top:6px;display:flex;flex-wrap:wrap;gap:6px;">${allModalEvs.map((e) => `<a class="ev-chip" style="padding:2px 8px;text-decoration:none;color:var(--kpu-red);font-weight:600;" target="_blank" rel="noopener noreferrer" href="${safeHref(e.url_asli)}">${esc(e.judul_file)} &nearr;</a>`).join('')}</div>`
    : `<div class="muted" style="margin-top:4px;color:var(--err-fg);">Belum ada bukti dukung terunggah.</div>`;
  document.getElementById('vSummaryBox').innerHTML = `
    <div style="width:100%;">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
        <div><strong>Target:</strong> ${esc(m.target_2026)} &bull; <strong>Realisasi:</strong> ${esc(cap.realisasi_teks || cap.realisasi_numerik)} &bull; <strong>Capaian:</strong> ${esc(perf.pctDisplay)} (${esc(perf.predikat)}) &bull; <strong>Bukti:</strong> ${evCount} item</div>
        ${folderUrl ? `<a class="btn btn-sm" target="_blank" rel="noopener noreferrer" href="${safeHref(folderUrl)}">Buka Folder Drive &nearr;</a>` : ''}
      </div>
      ${evLinksHtml}
    </div>`;

  document.getElementById('vc1').value = detail.c1_definisi || 'Sesuai';
  document.getElementById('vc2').value = detail.c2_bukti || (evCount > 0 ? 'Lengkap' : 'Tidak Ada');
  document.getElementById('vc3').value = detail.c3_konsistensi_angka || 'Konsisten';
  document.getElementById('vc4').value = detail.c4_konsistensi_anggaran || 'Selaras';
  document.getElementById('vc5').value = detail.c5_analisis || (cap.upaya_kegiatan ? 'Tersedia' : 'Belum Tersedia');
  document.getElementById('vTemuan').value = detail.temuan || cap.catatan_reviu || '';
  document.getElementById('vRekom').value = detail.rekomendasi || '';
  document.getElementById('vStatus').value = ['DITERIMA_VALID', 'DITERIMA_CATATAN', 'DIKEMBALIKAN'].includes(cap.status_verifikasi)
    ? cap.status_verifikasi
    : (evCount > 0 ? 'DITERIMA_VALID' : 'DIKEMBALIKAN');

  document.getElementById('verifModal').classList.add('open');
  enhanceCustomSelects(document.getElementById('verifModal'));
  syncCustomSelects(document.getElementById('verifModal'));
}

function submitVerifDecision(statusVal) {
  document.getElementById('vStatus').value = statusVal;
  submitVerifModal();
}

async function submitVerifModal() {
  const status = document.getElementById('vStatus').value;
  const payload = {
    kode: document.getElementById('vKode').value,
    periode: document.getElementById('vPeriode').value,
    status_verifikasi: status,
    catatan_reviu: document.getElementById('vTemuan').value,
    verif_detail: {
      c1_definisi: document.getElementById('vc1').value,
      c2_bukti: document.getElementById('vc2').value,
      c3_konsistensi_angka: document.getElementById('vc3').value,
      c4_konsistensi_anggaran: document.getElementById('vc4').value,
      c5_analisis: document.getElementById('vc5').value,
      temuan: document.getElementById('vTemuan').value,
      rekomendasi: document.getElementById('vRekom').value,
    },
  };
  showToast('Menyimpan Lembar Verifikasi...');
  try {
    const res = await apiCall('verifyCapaian', payload);
    closeModal('verifModal');
    showToast(res.message);
    await reloadData();
  } catch (err) {
    showToast('Gagal: ' + err.message, 5000);
  }
}

function copyLembarVerifikasi() {
  const kode = document.getElementById('vKode').value;
  const periode = document.getElementById('vPeriode').value;
  const m = STATE.master.find((x) => x.kode === kode);
  const cap = getCap(kode, periode);
  const perf = computePerformance(m, cap);
  const html = `
    <div style="font-family:Calibri,sans-serif;font-size:11pt;">
      <h3 style="text-align:center;margin-bottom:4px;">LEMBAR VERIFIKASI DATA KINERJA (PENGENDALIAN KUALITAS TINGKAT PERTAMA)</h3>
      <p style="text-align:center;margin-top:0;">Lampiran II Surat Dinas Sekjen KPU RI Nomor 4421/PR.03.1-SD/01/2026</p>
      <p><strong>Satuan Kerja:</strong> KPU Kota Singkawang<br/>
      <strong>Unit Pengampu IK:</strong> Sub Bagian ${esc(m.unit)}<br/>
      <strong>Sasaran:</strong> ${esc(m.sasaran)}<br/>
      <strong>Kode &amp; Nama IK:</strong> ${esc(m.kode)} &mdash; ${esc(m.indikator)}<br/>
      <strong>Definisi Operasional:</strong> ${esc(m.definisi_operasional)}<br/>
      <strong>Karakteristik Indikator:</strong> ${esc(getKarakteristik(m))}</p>
      <table border="1" cellspacing="0" cellpadding="6" style="border-collapse:collapse;width:100%;">
        <tr><th>Target PK 2026</th><th>Realisasi (${esc(periode)})</th><th>Capaian (%)</th><th>Predikat Capaian</th><th>Pagu / Realisasi Anggaran</th></tr>
        <tr><td>${esc(m.target_2026)}</td><td>${esc(cap ? (cap.realisasi_teks || cap.realisasi_numerik) : '-')}</td><td>${esc(perf.pctDisplay)}</td><td>${esc(perf.predikat)}</td><td>${fmtRp(cap && cap.pagu_anggaran)} / ${fmtRp(cap && cap.realisasi_anggaran)}</td></tr>
      </table><br/>
      <table border="1" cellspacing="0" cellpadding="6" style="border-collapse:collapse;width:100%;">
        <tr><th>No</th><th>Kriteria Pemeriksaan / Validasi</th><th>Status</th></tr>
        <tr><td>1</td><td>Kesesuaian Definisi &amp; Formula</td><td>${esc(document.getElementById('vc1').value)}</td></tr>
        <tr><td>2</td><td>Ketersediaan Bukti Dukung Sah</td><td>${esc(document.getElementById('vc2').value)}</td></tr>
        <tr><td>3</td><td>Konsistensi Angka &amp; Dokumen</td><td>${esc(document.getElementById('vc3').value)}</td></tr>
        <tr><td>4</td><td>Konsistensi Data Anggaran</td><td>${esc(document.getElementById('vc4').value)}</td></tr>
        <tr><td>5</td><td>Kelengkapan Analisis Awal</td><td>${esc(document.getElementById('vc5').value)}</td></tr>
      </table>
      <p><strong>Temuan:</strong> ${esc(document.getElementById('vTemuan').value || '-')}<br/>
      <strong>Rekomendasi:</strong> ${esc(document.getElementById('vRekom').value || '-')}<br/>
      <strong>Kesimpulan Status Verifikasi:</strong> ${esc(document.getElementById('vStatus').value)}</p>
      <table style="width:100%;margin-top:20px;border:none;">
        <tr>
          <td style="width:50%;border:none;text-align:center;">Pihak Pengampu IK<br/>Kepala Subbagian ${esc(m.unit)}<br/><br/><br/>(....................................)</td>
          <td style="width:50%;border:none;text-align:center;">Pihak Verifikator<br/>Kepala Subbagian Rendatin<br/><br/><br/>(....................................)</td>
        </tr>
      </table>
    </div>`;
  copyHtmlToClipboard(html, 'Lembar Verifikasi berhasil disalin! Silakan Paste (Ctrl+V) di Word.');
}

// ---------------- EVIDENCE MODAL ----------------
function openEvModal(kodeRef, unit, periode) {
  document.getElementById('evKode').value = kodeRef;
  document.getElementById('evUnit').value = unit;
  document.getElementById('evPeriode').value = periode;
  document.getElementById('evTitle').textContent = `Tambah Evidence (${kodeRef})`;
  document.getElementById('evSub').textContent = `Unit: ${unit} | Periode: ${periode}`;
  document.getElementById('evJudul').value = '';
  document.getElementById('evUrl').value = '';
  document.getElementById('evFile').value = '';
  switchEvMode('UPLOAD');
  previewEvFileName();
  enhanceCustomSelects(document.getElementById('evModal'));
  syncCustomSelects(document.getElementById('evModal'));
  document.getElementById('evModal').classList.add('open');
}

function previewEvFileName() {
  const kode = document.getElementById('evKode').value || 'IK';
  const per = document.getElementById('evPeriode').value || 'TAHUNAN';
  const judulRaw = document.getElementById('evJudul').value.trim();
  const safeJudul = (judulRaw || 'Keterangan_Evidence').replace(/[^A-Za-z0-9 _.-]/g, '_').replace(/\s+/g, '_').slice(0, 60);
  const el = document.getElementById('evPreviewName');
  const fileInput = document.getElementById('evFile');
  const file = fileInput && fileInput.files ? fileInput.files[0] : null;

  const dz = document.getElementById('evDropzone');
  const dzTitle = document.getElementById('evFileTitle');
  const dzMeta = document.getElementById('evFileMeta');
  const dzBtn = document.getElementById('evFileBtn');
  if (dz && dzTitle && dzMeta && dzBtn) {
    if (file) {
      const sizeStr = file.size >= 1048576
        ? (file.size / 1048576).toFixed(2) + ' MB'
        : Math.max(1, Math.round(file.size / 1024)) + ' KB';
      dz.classList.add('has-file');
      dzTitle.textContent = file.name;
      dzMeta.textContent = `${sizeStr} • Siap diunggah ke Drive`;
      dzBtn.textContent = 'Ganti File';
    } else {
      dz.classList.remove('has-file');
      dzTitle.textContent = 'Pilih file atau seret ke sini';
      dzMeta.textContent = 'Belum ada file dipilih • Maksimal 20 MB';
      dzBtn.textContent = 'Pilih File';
    }
  }

  if (!el) return;
  if (EV_MODE === 'UPLOAD') {
    const extMatch = file ? file.name.match(/(\.[a-zA-Z0-9]+)$/) : null;
    const ext = extMatch ? extMatch[1] : '.pdf';
    el.textContent = `${kode}_${per}_${safeJudul}${safeJudul.endsWith(ext) ? '' : ext}`;
  } else {
    el.textContent = `[SHORTCUT] ${kode}_${per}_${safeJudul}`;
  }
}

function onEvDragOver(e) {
  e.preventDefault();
  const dz = document.getElementById('evDropzone');
  if (dz) dz.classList.add('is-drag');
}

function onEvDragLeave(e) {
  e.preventDefault();
  const dz = document.getElementById('evDropzone');
  if (dz) dz.classList.remove('is-drag');
}

function onEvDrop(e) {
  e.preventDefault();
  onEvDragLeave(e);
  const files = e.dataTransfer && e.dataTransfer.files;
  const input = document.getElementById('evFile');
  if (files && files.length && input) {
    input.files = files;
    previewEvFileName();
  }
}

function switchEvMode(mode) {
  EV_MODE = mode;
  document.getElementById('pillUpload').classList.toggle('active', mode === 'UPLOAD');
  document.getElementById('pillLink').classList.toggle('active', mode === 'LINK');
  document.getElementById('evUploadBox').classList.toggle('hidden', mode !== 'UPLOAD');
  document.getElementById('evLinkBox').classList.toggle('hidden', mode !== 'LINK');
  previewEvFileName();
}

function submitUploadEvidence() {
  const judul = document.getElementById('evJudul').value.trim();
  if (judul.length < 3) {
    document.getElementById('evJudul').focus();
    return showToast('Wajib isi Keterangan / Nama Dokumen Evidence (min. 3 karakter).', 4500);
  }
  const fileInput = document.getElementById('evFile');
  const file = fileInput.files[0];
  if (!file) return showToast('Pilih file terlebih dahulu.', 4000);
  if (file.size > 20 * 1024 * 1024) {
    return showToast('Ukuran file > 20 MB. Unggah manual ke Drive lalu tempel link di Mode B.', 6000);
  }
  const reader = new FileReader();
  reader.onload = async function (e) {
    const base64 = e.target.result.split(',')[1];
    showToast('Mengunggah file ke Google Drive...');
    try {
      await apiCall('uploadEvidenceFile', {
        kode_ref: document.getElementById('evKode').value,
        unit: document.getElementById('evUnit').value,
        periode: document.getElementById('evPeriode').value,
        jenis_evidence: document.getElementById('evJenis').value,
        judul_file: judul,
        fileName: file.name,
        mimeType: file.type,
        base64Data: base64,
      });
      closeModal('evModal');
      await reloadData();
      showToast('File berhasil diunggah dan dinamai sesuai aturan Drive!');
    } catch (err) {
      showToast('Gagal upload: ' + err.message, 5000);
    }
  };
  reader.readAsDataURL(file);
}

async function submitLinkEvidence() {
  const judul = document.getElementById('evJudul').value.trim();
  if (judul.length < 3) {
    document.getElementById('evJudul').focus();
    return showToast('Wajib isi Keterangan / Nama Dokumen Evidence (min. 3 karakter).', 4500);
  }
  const url = document.getElementById('evUrl').value.trim();
  if (!url) return showToast('Masukkan URL Google Drive / website.', 4000);
  showToast('Menyimpan tautan & membuat shortcut Drive...');
  try {
    const res = await apiCall('saveDriveLinkShortcut', {
      kode_ref: document.getElementById('evKode').value,
      unit: document.getElementById('evUnit').value,
      periode: document.getElementById('evPeriode').value,
      jenis_evidence: document.getElementById('evJenis').value,
      judul_file: judul,
      drive_url: url,
    });
    closeModal('evModal');
    showToast(res.shortcutCreated ? 'Shortcut Drive dibuat dengan nama standar!' : 'Tautan evidence disimpan!');
    await reloadData();
  } catch (err) {
    showToast('Gagal: ' + err.message, 5000);
  }
}

async function removeEvidence(idEv) {
  const ok = await openAppConfirm({
    title: 'Hapus Evidence',
    msg: 'Hapus catatan evidence ini dari portal?',
    detail: 'Tindakan ini menghapus tautan/catatan evidence pada indikator terkait.',
    confirmText: 'Ya, Hapus',
    cancelText: 'Batal',
    danger: true,
  });
  if (!ok) return;
  try {
    await apiCall('deleteEvidence', { id_evidence: idEv });
    await reloadData();
  } catch (err) {
    showToast('Gagal: ' + err.message, 5000);
  }
}

// ---------------- BANTU ISI LAPKIN (LAMPIRAN III + I.B SURAT 4421 + LHE INSPEKTORAT) ----------------
function getFilteredLapkinItems() {
  const level = valOf('lapkinLevel', 'LEMBAGA');
  const subSel = document.getElementById('lapkinSubFilter');
  if (subSel) subSel.classList.toggle('hidden', level !== 'SUBBAGIAN');
  const subFilter = valOf('lapkinSubFilter', 'ALL');
  return STATE.master.filter((m) => {
    if (m.level !== level) return false;
    if (level === 'SUBBAGIAN' && subFilter !== 'ALL' && m.unit !== subFilter) return false;
    return true;
  });
}

function buildMatrixHtml(type, list, per) {
  if (type === 'A') {
    let pctSum = 0; let pctCnt = 0;
    const rows = list.map((m, i) => {
      const cap = getCap(m.kode, per);
      const perf = computePerformance(m, cap);
      if (perf.pct !== null) { pctSum += perf.pct; pctCnt += 1; }
      return `<tr>
        <td>${i + 1}</td>
        <td>${esc(m.sasaran)}</td>
        <td>${esc(m.indikator)}</td>
        <td>${esc(m.satuan)}</td>
        <td>${esc(getKarakteristik(m))}</td>
        <td>${esc(m.target_2026)}</td>
        <td>${esc(cap ? (cap.realisasi_teks || cap.realisasi_numerik || '-') : '-')}</td>
        <td>${esc(perf.pctDisplay)}</td>
        <td>${esc(perf.predikat)}</td>
      </tr>`;
    }).join('');
    const avg = pctCnt > 0 ? (Math.round((pctSum / pctCnt) * 100) / 100) + '%' : '-';
    return `<table border="1" cellspacing="0" cellpadding="5" style="border-collapse:collapse;width:100%;font-family:Calibri,sans-serif;font-size:10pt;">
      <tr style="background:#8b1e24;color:#ffffff;font-weight:bold;">
        <th>No</th><th>Sasaran Program / Kegiatan</th><th>Indikator Kinerja</th><th>Satuan</th><th>Karakteristik</th><th>Target 2026</th><th>Realisasi 2026</th><th>Capaian (%)</th><th>Predikat Capaian</th>
      </tr>${rows}
      <tr style="background:#f8fafc;font-weight:bold;"><td colspan="7">Rata-Rata Capaian Kinerja Organisasi (%)</td><td>${avg}</td><td>-</td></tr>
    </table>`;
  }

  if (type === 'B') {
    const rows = list.map((m, i) => {
      const cap = getCap(m.kode, per);
      const perf = computePerformance(m, cap);
      const r26Num = cap ? (cap.realisasi_numerik !== '' && cap.realisasi_numerik !== undefined ? Number(cap.realisasi_numerik) : parseNumericFromText(cap.realisasi_teks)) : NaN;
      const renNum = parseNumericFromText(m.target_renstra);
      const progRen = (!isNaN(r26Num) && !isNaN(renNum) && renNum > 0) ? (Math.round((r26Num / renNum) * 10000) / 100) + '%' : '-';
      const h24 = String(m.hist_2024 || '').trim() || '-';
      const h25 = String(m.hist_2025 || '').trim() || '-';
      const benchTarget = String(m.benchmark_prov_ri || '').trim() || '-';
      return `<tr>
        <td>${i + 1}</td>
        <td>${esc(m.indikator)}</td>
        <td>${esc(h24)}</td>
        <td>${esc(h25)}</td>
        <td>${esc(m.target_2026)}</td>
        <td>${esc(cap ? (cap.realisasi_teks || cap.realisasi_numerik || '-') : '-')}</td>
        <td>${esc(perf.pctDisplay)}</td>
        <td>${esc(m.target_renstra || '-')}</td>
        <td>${progRen}</td>
        <td>Standar Nasional: ${esc(benchTarget)}<br/>Realisasi Nasional: [isi realisasi LKjIP KPU RI]</td>
      </tr>`;
    }).join('');
    return `<table border="1" cellspacing="0" cellpadding="5" style="border-collapse:collapse;width:100%;font-family:Calibri,sans-serif;font-size:10pt;">
      <tr style="background:#8b1e24;color:#ffffff;font-weight:bold;">
        <th>No</th><th>Indikator Kinerja</th><th>Realisasi 2024</th><th>Realisasi 2025</th><th>Target 2026</th><th>Realisasi 2026</th><th>Capaian (%)</th><th>Target Renstra (2029)</th><th>Kemajuan s.d. 2026 (%)</th><th>Benchmark Kinerja Nasional / KPU RI</th>
      </tr>${rows}
    </table>`;
  }

  // Tabel C: Efisiensi PMK 214/PMK.02/2017 dikelompokkan per Sasaran
  const groups = {};
  list.forEach((m) => {
    const key = m.sasaran;
    if (!groups[key]) groups[key] = [];
    const cap = getCap(m.kode, per);
    const perf = computePerformance(m, cap);
    groups[key].push({
      pagu: cap ? cap.pagu_anggaran : 0,
      realAngg: cap ? cap.realisasi_anggaran : 0,
      pct: perf.pct,
    });
  });

  const allEntries = [];
  const rows = Object.keys(groups).map((sas, i) => {
    const arr = groups[sas];
    arr.forEach((x) => allEntries.push(x));
    const eff = computeEfficiencyPMK(arr);
    return `<tr>
      <td>${i + 1}</td>
      <td>${esc(sas)}</td>
      <td>${fmtRp(eff.pagu)}</td>
      <td>${fmtRp(eff.real)}</td>
      <td>${eff.serapanPct !== null ? eff.serapanPct + '%' : '-'}</td>
      <td>${eff.avgPct !== null ? eff.avgPct + '%' : '-'}</td>
      <td>${eff.effPct !== null ? eff.effPct + '%' : '-'}</td>
      <td>${esc(eff.kategori)}${eff.anomali ? ' (Anomali)' : ''}</td>
    </tr>`;
  }).join('');
  const tot = computeEfficiencyPMK(allEntries);
  return `<table border="1" cellspacing="0" cellpadding="5" style="border-collapse:collapse;width:100%;font-family:Calibri,sans-serif;font-size:10pt;">
    <tr style="background:#8b1e24;color:#ffffff;font-weight:bold;">
      <th>No</th><th>Sasaran Program / Kegiatan</th><th>Pagu Anggaran</th><th>Realisasi Anggaran</th><th>Penyerapan (%)</th><th>Rata-Rata Capaian (%)</th><th>Efisiensi PMK 214 (%)</th><th>Kategori</th>
    </tr>${rows}
    <tr style="background:#f8fafc;font-weight:bold;">
      <td colspan="2">TOTAL / RATA-RATA</td><td>${fmtRp(tot.pagu)}</td><td>${fmtRp(tot.real)}</td><td>${tot.serapanPct !== null ? tot.serapanPct + '%' : '-'}</td><td>${tot.avgPct !== null ? tot.avgPct + '%' : '-'}</td><td>${tot.effPct !== null ? tot.effPct + '%' : '-'}</td><td>${esc(tot.kategori)}</td>
    </tr>
  </table>`;
}

function buildNarrativeDraft(m, cap, perf, children, allEvs, per) {
  const realStr = cap ? (cap.realisasi_teks || cap.realisasi_numerik || '[isi realisasi]') : '[belum diisi]';
  const eff = cap && cap.pagu_anggaran
    ? computeEfficiencyPMK([{ pagu: cap.pagu_anggaran, realAngg: cap.realisasi_anggaran, pct: perf.pct }])
    : null;
  const subSummaries = children.map((ch) => {
    const cc = getCap(ch.kode, per);
    const cp = computePerformance(ch, cc);
    return `- [${ch.unit}/${ch.kode}] ${ch.indikator}: Target ${ch.target_2026}, Realisasi ${cc ? (cc.realisasi_teks || cc.realisasi_numerik) : 'belum diinput'} (${cp.predikat}). Upaya: ${(cc && cc.upaya_kegiatan) || '-'}`;
  });
  const kendalaList = [cap && cap.kendala_hambatan, ...children.map((ch) => {
    const cc = getCap(ch.kode, per);
    return cc && cc.kendala_hambatan ? `[${ch.unit}] ${cc.kendala_hambatan}` : '';
  })].filter(Boolean);
  const rtlList = [cap && cap.solusi_rtl, ...children.map((ch) => {
    const cc = getCap(ch.kode, per);
    return cc && cc.solusi_rtl ? `[${ch.unit}] ${cc.solusi_rtl}` : '';
  })].filter(Boolean);
  const evLines = allEvs.map((e, i) => `${i + 1}. [${e.kode_ref} - ${e.jenis_evidence}] ${e.judul_file} (${e.url_asli})`);

  const h24 = String(m.hist_2024 || '').trim();
  const h25 = String(m.hist_2025 || '').trim();
  const r26Num = cap ? (cap.realisasi_numerik !== '' && cap.realisasi_numerik !== undefined ? Number(cap.realisasi_numerik) : parseNumericFromText(cap.realisasi_teks)) : NaN;
  const h25Num = parseNumericFromText(h25);
  let trendNote = '';
  if (!h25 || h25 === '-') {
    trendNote = 'Indikator ini merupakan indikator hasil penyelarasan PK 2026 (SE KPU RI No. 26/2026), sehingga baseline pengukuran terstandar dimulai pada TA 2026 (lengkapi realisasi TA 2025 apabila tersedia pada LKjIP 2025).';
  } else if (/serapan|ipkp/i.test(h25)) {
    trendNote = `Pada TA 2024 tercatat ${h24 || '-'} dan TA 2025 tercatat ${h25}; pada TA 2026 satuan/metode pengukuran diselaraskan mengikuti PK 2026 (${m.target_2026}).`;
  } else if (!isNaN(r26Num) && !isNaN(h25Num)) {
    const diff = Math.round((r26Num - h25Num) * 100) / 100;
    const arah = diff > 0 ? `meningkat +${diff}` : (diff < 0 ? `menurun ${diff}` : 'stabil');
    trendNote = `Dibandingkan realisasi TA 2024 (${h24 || '-'}) dan TA 2025 (${h25}), capaian TA 2026 (${realStr}) menunjukkan tren ${arah} (${m.satuan}).`;
  } else {
    trendNote = `Realisasi historis TA 2024 (${h24 || '-'}) dan TA 2025 (${h25}) menjadi pembanding tren tahunan menuju target TA 2026 (${m.target_2026}).`;
  }

  const renNum = parseNumericFromText(m.target_renstra);
  const progRen = (!isNaN(r26Num) && !isNaN(renNum) && renNum > 0)
    ? `${Math.round((r26Num / renNum) * 10000) / 100}%`
    : '[hitung setelah realisasi diisi]';

  const smartTimeNote = per === 'TAHUNAN'
    ? 'Kurun waktu pengukuran (Time-bound): Tahun Anggaran 2026 (1 Januari s.d. 31 Desember 2026), dipantau berkala per triwulan.'
    : `Kurun waktu pengukuran (Time-bound): Periode ${per} TA 2026 sebagai bagian pemantauan triwulanan berkelanjutan.`;

  const targetRational = String(m.kode).toUpperCase() === 'LMB-04'
    ? ' Penetapan target BB (>70–80) tahun 2026 ditingkatkan lebih menantang dibanding kategori B sebelumnya dengan mempertimbangkan capaian historis 2023 (76,85/BB), 2024 (77,25/BB), dan 2025 (76,20/BB) (Tindak Lanjut Catatan LHE 1.b.7).'
    : '';

  const verifLabel = cap && cap.status_verifikasi ? cap.status_verifikasi : 'BELUM_DIVERIFIKASI';

  return [
    `Analisis Capaian Kinerja: ${m.indikator} (${m.kode})`,
    `Karakteristik Indikator: ${getKarakteristik(m)} | Predikat: ${perf.predikat} (${perf.pctDisplay}) | Verifikasi (Surat 4421): ${verifLabel}`,
    ``,
    `1. Definisi Operasional, Formula & Kriteria SMART (Tindak Lanjut LHE 1.b.5):`,
    `${m.definisi_operasional} Formulasi: ${m.formulasi}`,
    `${smartTimeNote}${targetRational}`,
    ``,
    `2. Analisis Perbandingan Target, Tren Antarwaktu, Renstra & Benchmark Realisasi Nasional (LHE 3.b.3–3.b.6):`,
    `- Target vs Realisasi 2026: Pada periode ${per} TA 2026, indikator "${m.indikator}" ditargetkan ${m.target_2026} dan terealisasi ${realStr} (capaian ${perf.pctDisplay}, kategori "${perf.predikat}").`,
    `- Tren Antarwaktu (2024–2026): ${trendNote}`,
    `- Kemajuan Renstra 2025–2029: Dibandingkan target akhir Renstra 2029 (${m.target_renstra || '-'}), tingkat kemajuan s.d. tahun 2026 mencapai ${progRen}.`,
    `- Benchmark Kinerja Level Nasional (KPU RI): Target/standar nasional acuan sebesar "${m.benchmark_prov_ri || '-'}". Dibandingkan dengan realisasi kinerja level nasional (KPU RI) TA 2026 sebesar [ISI ANGKA REALISASI NASIONAL dari LKjIP KPU RI / e-Lapkin Nasional TA 2026], capaian KPU Kota Singkawang sebesar ${realStr} menunjukkan posisi [di atas / setara / perlu akselerasi terhadap capaian nasional]. (Catatan: LHE 2025 menyoroti kewajiban membandingkan realisasi satker dengan realisasi level nasional, bukan hanya target nasional).`,
    ``,
    `3. Analisis Penyebab Keberhasilan / Kinerja Program Pendukung:`,
    (cap && cap.upaya_kegiatan) || '(Uraikan faktor strategis/inovasi tata kelola. Catatan Surat 4421: apabila capaian > 110%, wajib jelaskan rasional ketepatan penetapan target awal.)',
    subSummaries.length ? `\nKontribusi Subbagian Pendukung (Cascading):\n` + subSummaries.join('\n') : '',
    ``,
    `4. Analisis Efisiensi Penggunaan Sumber Daya (PMK 214/PMK.02/2017):`,
    eff && eff.effPct !== null
      ? `Pagu anggaran ${fmtRp(eff.pagu)}, realisasi ${fmtRp(eff.real)} (${eff.serapanPct}%), dengan tingkat efisiensi sebesar ${eff.effPct}% (${eff.kategori}).${eff.anomali ? ' [Anomali: serapan >90% dengan capaian <85% - jelaskan penyebabnya].' : ''}`
      : 'Didukung efisiensi belanja operasional lintas subbagian pada DIPA TA 2026.',
    ``,
    `5. Analisis Hambatan & Rencana Aksi Perbaikan Tahun 2027:`,
    `Hambatan (Internal/Eksternal): ${kendalaList.length ? kendalaList.join('; ') : 'Tidak terdapat hambatan signifikan.'}`,
    `Rencana Aksi 2027: ${rtlList.length ? rtlList.join('; ') : 'Mempertahankan konsistensi monitoring berkala dan kelengkapan bukti dukung.'}`,
    ``,
    `6. Pengendalian Kualitas (Surat 4421) & Bukti Dukung Terverifikasi (${allEvs.length} item):`,
    `Status Verifikasi Rendatin: ${verifLabel}${(cap && cap.catatan_reviu) ? ' — Catatan: ' + cap.catatan_reviu : ''}.`,
    evLines.length ? evLines.join('\n') : '- (Belum ada evidence yang diunggah)',
  ].filter((x) => x !== undefined).join('\n');
}

function buildLheFollowUpSummary(per) {
  return [
    `RINGKASAN TINDAK LANJUT REKOMENDASI LHE AKIP INSPEKTORAT UTAMA TAHUN 2025 (Untuk Bab I / Subbab Evaluasi AKIP LKjIP 2026 - Periode ${per})`,
    `Acuan: LHE AKIP KPU Kota Singkawang Tahun 2025 (Nilai 76,20 / BB, Tanggal 17 Juli 2026)`,
    ``,
    `1. Rekomendasi 1 — Menyusun dokumen perencanaan sesuai tugas pokok dan fungsi:`,
    `   Tindak lanjut: Telah menyusun dan menyelaraskan Renstra 2025-2029, IKU, RKT 2026, RAK 2026, dan PK 2026 (Ketua, Sekretaris, serta 4 Subbagian: 49 IK aktif) selaras SE KPU RI No. 26/2026, Pohon Kinerja, dan Matriks Peran Hasil (MPH).`,
    ``,
    `2. Rekomendasi 2 — Menyusun indikator kinerja sesuai kriteria SMART (khususnya Time-bound & target menantang):`,
    `   Tindak lanjut: Setiap indikator dalam Kamus PK 2026 telah menegaskan batas waktu pengukuran (Time-bound: Tahun Anggaran 2026 s.d. 31 Desember 2026 / triwulanan), dan target nilai AKIP ditingkatkan menjadi BB (>70–80) berbasis data historis 2023-2025 (1.b.5 & 1.b.7).`,
    ``,
    `3. Rekomendasi 3 — Menyusun Laporan Kinerja dengan membandingkan realisasi terhadap realisasi level nasional (Benchmark Kinerja) & tren historis:`,
    `   Tindak lanjut: Matriks Lampiran III (Tabel B) dan narasi Bab III LKjIP 2026 kini menyajikan perbandingan tren realisasi antarwaktu (2024-2026), target jangka menengah Renstra 2029, serta perbandingan eksplisit dengan realisasi dan target level nasional/KPU RI (3.b.5 & 3.b.6).`,
    ``,
    `4. Rekomendasi 4 — Peningkatan kompetensi SDM Evaluator Internal (pelatihan & knowledge sharing) dan penguatan reviu internal:`,
    `   Tindak lanjut: Membentuk Tim Reviu Internal LKjIP 2026 (dilengkapi Pernyataan Telah Direviu dan Paraf Koordinasi sesuai LKE 3.a.4), melaksanakan knowledge sharing / pendampingan LKE mengacu Kpt Sekjen 993/2025 & SE Sekjen 1/2026, serta mengoperasikan Portal Pengumpulan Evidence & Verifikasi 5 Kriteria (Surat 4421/2026).`,
  ].join('\n');
}

function switchLapkinTab(tabKey) {
  ACTIVE_LAPKIN_TAB = tabKey;
  renderLapkinComposer();
}

function setLapkinLevel(lvl) {
  document.getElementById('lapkinLevel').value = lvl;
  ACTIVE_LAPKIN_IDX = 0;
  renderLapkinComposer();
}

function setLapkinSub(sub) {
  document.getElementById('lapkinSubFilter').value = sub;
  ACTIVE_LAPKIN_IDX = 0;
  renderLapkinComposer();
}

function setLapkinNarasiIdx(idx) {
  ACTIVE_LAPKIN_IDX = idx;
  renderLapkinComposer();
}

function renderLapkinComposer() {
  const per = getActivePeriode();
  const level = document.getElementById('lapkinLevel').value;
  const subFilter = document.getElementById('lapkinSubFilter').value;
  const list = getFilteredLapkinItems();

  document.getElementById('lapkinLevelPills').innerHTML = `
    <button type="button" class="pill-tab ${level === 'LEMBAGA' ? 'active' : ''}" onclick="setLapkinLevel('LEMBAGA')">LKjIP Lembaga <span class="pill-count">7</span></button>
    <button type="button" class="pill-tab ${level === 'SUBBAGIAN' ? 'active' : ''}" onclick="setLapkinLevel('SUBBAGIAN')">Sekretariat / 4 Subbagian <span class="pill-count">42</span></button>
  `;

  const subPillsEl = document.getElementById('lapkinSubPills');
  if (level === 'SUBBAGIAN') {
    const subs = [
      { key: 'ALL', label: 'Semua', cnt: 42 },
      { key: 'RENDATIN', label: 'Rendatin', cnt: 8 },
      { key: 'TEKNIS', label: 'Teknis', cnt: 6 },
      { key: 'KUL', label: 'KUL', cnt: 20 },
      { key: 'SDM', label: 'SDM', cnt: 8 },
    ];
    subPillsEl.innerHTML = subs.map((s) => `
      <button type="button" class="pill-tab ${subFilter === s.key ? 'active' : ''}" onclick="setLapkinSub('${s.key}')">${s.label} <span class="pill-count">${s.cnt}</span></button>`).join('');
    subPillsEl.classList.remove('hidden');
  } else {
    subPillsEl.innerHTML = '';
    subPillsEl.classList.add('hidden');
  }

  document.getElementById('lapkinNarasiCount').textContent = list.length;
  document.querySelectorAll('#lapkinTabs .ws-step-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.ltab === ACTIVE_LAPKIN_TAB);
  });

  const matWrap = document.getElementById('lapkinMatricesPreview');
  const narWrap = document.getElementById('lapkinList');

  if (ACTIVE_LAPKIN_TAB === 'A' || ACTIVE_LAPKIN_TAB === 'B' || ACTIVE_LAPKIN_TAB === 'C') {
    const titles = {
      A: 'Tabel A: Pengukuran Capaian Indikator Kinerja (Lampiran III Surat 4421)',
      B: 'Tabel B: Perbandingan Antarwaktu (2024–2026) & Kemajuan Target Renstra 2029',
      C: 'Tabel C: Realisasi Anggaran & Efisiensi per Sasaran (PMK 214/PMK.02/2017)',
    };
    matWrap.innerHTML = `
      <div class="card-head" style="margin-bottom:10px;">
        <div>
          <strong style="font-size:13.5px;color:var(--ink-strong);">${titles[ACTIVE_LAPKIN_TAB]}</strong>
          <div class="muted">Periode ${esc(per)} &bull; ${list.length} indikator terpilih</div>
        </div>
        <button type="button" class="btn btn-primary btn-sm" onclick="copyMatrixBaku('${ACTIVE_LAPKIN_TAB}')">Salin Tabel ${ACTIVE_LAPKIN_TAB} ke Word/Excel</button>
      </div>
      <div class="table-wrap" style="max-height:480px;overflow-y:auto;">${buildMatrixHtml(ACTIVE_LAPKIN_TAB, list, per)}</div>
    `;
    matWrap.classList.remove('hidden');
    narWrap.innerHTML = '';
    narWrap.classList.add('hidden');
    return;
  }

  matWrap.innerHTML = '';
  matWrap.classList.add('hidden');
  narWrap.classList.remove('hidden');

  if (!list.length) {
    narWrap.innerHTML = '<div class="muted">Tidak ada indikator pada filter ini.</div>';
    return;
  }
  if (ACTIVE_LAPKIN_IDX >= list.length) ACTIVE_LAPKIN_IDX = 0;

  const m = list[ACTIVE_LAPKIN_IDX];
  const cap = getCap(m.kode, per);
  const perf = computePerformance(m, cap);
  const children = getDescendants(m.kode);
  const allCodes = [m.kode, ...children.map((c) => c.kode)];
  const allEvs = STATE.evidence.filter((e) => allCodes.includes(String(e.kode_ref).toUpperCase()));
  const draftText = buildNarrativeDraft(m, cap, perf, children, allEvs, per);

  narWrap.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px;">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <select onchange="setLapkinNarasiIdx(Number(this.value))" aria-label="Pilih Indikator Narasi" style="max-width:420px;">
          ${list.map((it, i) => `<option value="${i}" ${i === ACTIVE_LAPKIN_IDX ? 'selected' : ''}>${esc(it.kode)} &mdash; ${esc(it.indikator.length > 55 ? it.indikator.slice(0, 55) + '...' : it.indikator)}</option>`).join('')}
        </select>
        <button type="button" class="btn btn-sm" ${ACTIVE_LAPKIN_IDX <= 0 ? 'disabled' : ''} onclick="setLapkinNarasiIdx(${ACTIVE_LAPKIN_IDX - 1})">&larr;</button>
        <button type="button" class="btn btn-sm" ${ACTIVE_LAPKIN_IDX >= list.length - 1 ? 'disabled' : ''} onclick="setLapkinNarasiIdx(${ACTIVE_LAPKIN_IDX + 1})">&rarr;</button>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn btn-sm" onclick="copyLheFollowUp()">Salin Tindak Lanjut LHE 2025</button>
        <button type="button" class="btn btn-sm" onclick="copyAllNarratives()">Salin Semua (${list.length} IK)</button>
        <button type="button" class="btn btn-primary btn-sm" onclick="copyTextarea('draftArea_active')">Salin Narasi ${esc(m.kode)}</button>
      </div>
    </div>
    <div class="insight-box" style="margin-top:0;margin-bottom:10px;">
      <span class="badge b-unit">${esc(m.unit)}</span>
      <strong class="mono">${esc(m.kode)}</strong> &bull;
      <span>${esc(m.indikator)}</span> &bull;
      <span class="badge ${perf.badgeClass}">${esc(perf.predikat)} (${esc(perf.pctDisplay)})</span> &bull;
      <span class="muted">Pendukung: ${children.length ? children.map((c) => c.kode).join(', ') : '-'} | Evidence: ${allEvs.length} item</span>
    </div>
    <textarea id="draftArea_active" style="min-height:320px;line-height:1.55;">${esc(draftText)}</textarea>
  `;
  enhanceCustomSelects(narWrap);
  syncCustomSelects(narWrap);
}

function copyLheFollowUp() {
  const per = getActivePeriode();
  navigator.clipboard.writeText(buildLheFollowUpSummary(per))
    .then(() => showToast('Ringkasan Tindak Lanjut 4 Rekomendasi LHE 2025 berhasil disalin!'));
}

function copyAllNarratives() {
  const per = getActivePeriode();
  const list = getFilteredLapkinItems();
  const fullText = list.map((m) => {
    const cap = getCap(m.kode, per);
    const perf = computePerformance(m, cap);
    const children = getDescendants(m.kode);
    const allCodes = [m.kode, ...children.map((c) => c.kode)];
    const allEvs = STATE.evidence.filter((e) => allCodes.includes(String(e.kode_ref).toUpperCase()));
    return buildNarrativeDraft(m, cap, perf, children, allEvs, per);
  }).join('\n\n============================================================\n\n');
  navigator.clipboard.writeText(fullText)
    .then(() => showToast(`Seluruh draf narasi (${list.length} indikator) berhasil disalin!`));
}

function copyHtmlToClipboard(html, successMsg) {
  const plain = html.replace(/<\/tr>/gi, '\n').replace(/<\/t[dh]>/gi, '\t').replace(/<[^>]+>/g, '');
  if (navigator.clipboard && window.ClipboardItem) {
    navigator.clipboard.write([new ClipboardItem({
      'text/html': new Blob([html], { type: 'text/html' }),
      'text/plain': new Blob([plain], { type: 'text/plain' }),
    })]).then(() => showToast(successMsg));
  } else {
    navigator.clipboard.writeText(plain).then(() => showToast(successMsg));
  }
}

function copyMatrixBaku(type) {
  const per = getActivePeriode();
  const list = getFilteredLapkinItems();
  const html = buildMatrixHtml(type, list, per);
  copyHtmlToClipboard(html, `Tabel ${type} berhasil disalin! Silakan Paste (Ctrl+V) di Word/Excel.`);
}

function copyTextarea(id) {
  navigator.clipboard.writeText(document.getElementById(id).value)
    .then(() => showToast('Draf narasi Bab III berhasil disalin!'));
}

// ---------------- CHECKLIST LKE ----------------
function parseLkePics(picStr) {
  return String(picStr || '').toUpperCase().split(/[,\s/]+/).map((s) => s.trim()).filter(Boolean);
}

function getVisibleLkeItems() {
  const all = (STATE && STATE.lke) || [];
  const u = STATE && STATE.user;
  if (!u || u.isAdmin) {
    if (LKE_PIC_FILTER === 'ALL') return all;
    return all.filter((l) => parseLkePics(l.pic_unit).includes(LKE_PIC_FILTER));
  }
  const unit = String(u.unit || '').toUpperCase();
  return all.filter((l) => {
    const pics = parseLkePics(l.pic_unit);
    return pics.includes(unit) || pics.includes('SEMUA') || pics.includes('ALL');
  });
}

function setLkePicFilter(pic) {
  LKE_PIC_FILTER = pic;
  renderLke();
}

function renderLke() {
  const u = STATE && STATE.user;
  const allLke = (STATE && STATE.lke) || [];
  const list = getVisibleLkeItems();
  const doneCnt = list.filter((l) => ['LENGKAP', 'TERVERIFIKASI'].includes(String(l.status).toUpperCase())).length;
  const procCnt = list.filter((l) => String(l.status).toUpperCase() === 'PROSES').length;

  const picPills = document.getElementById('lkePicPills');
  if (picPills && u && u.isAdmin) {
    const defs = [
      { key: 'ALL', label: 'Semua PIC', cnt: allLke.length },
      { key: 'RENDATIN', label: 'Rendatin', cnt: allLke.filter((l) => parseLkePics(l.pic_unit).includes('RENDATIN')).length },
      { key: 'SDM', label: 'SDM', cnt: allLke.filter((l) => parseLkePics(l.pic_unit).includes('SDM')).length },
      { key: 'KUL', label: 'KUL', cnt: allLke.filter((l) => parseLkePics(l.pic_unit).includes('KUL')).length },
      { key: 'TEKNIS', label: 'Teknis', cnt: allLke.filter((l) => parseLkePics(l.pic_unit).includes('TEKNIS')).length },
    ];
    picPills.innerHTML = defs.map((d) => `
      <button type="button" class="pill-tab ${LKE_PIC_FILTER === d.key ? 'active' : ''}" onclick="setLkePicFilter('${d.key}')">
        <span>${d.label}</span>
        <span class="pill-count">${d.cnt}</span>
      </button>`).join('');
  }

  const banner = document.getElementById('lkeLheBanner');
  if (banner) {
    if (u && !u.isAdmin) {
      banner.innerHTML = `<strong>Checklist LKE Khusus Subbagian ${esc(u.unit)} (${doneCnt}/${list.length} Lengkap, ${procCnt} Proses):</strong> Hanya item LKE yang menjadi tanggung jawab (PIC) unit Anda yang ditampilkan agar lebih fokus.`;
    } else {
      banner.innerHTML = `<strong>Progres Kesiapan LKE (${doneCnt}/${list.length} Lengkap, ${procCnt} Proses):</strong> Fokus penutupan nilai lemah LHE 2025: <strong>LKE-02</strong> (SMART Time-bound), <strong>LKE-09</strong> (Benchmark Realisasi Nasional), <strong>LKE-11</strong> (Kompetensi &amp; <em>Knowledge Sharing</em> Evaluator Internal), dan <strong>LKE-12</strong> (Matriks &amp; Upload Tindak Lanjut di e-Lapkin).`;
    }
  }

  if (!list.length) {
    document.getElementById('lkeTable').innerHTML = `<tr><td colspan="7" class="muted" style="padding:18px;text-align:center;">Tidak ada item Checklist LKE yang ditugaskan kepada unit Anda.</td></tr>`;
    return;
  }

  let html = `<thead><tr><th>Kode</th><th>Komponen LKE</th><th>Kriteria &amp; Dokumen Wajib</th><th>PIC</th><th>Status</th><th>Evidence</th><th style="text-align:right;">Aksi</th></tr></thead><tbody>`;
  list.forEach((l) => {
    const evs = getEvs(l.kode_lke, 'ALL');
    const linkDirect = l.link_evidence ? `<div><a href="${safeHref(l.link_evidence)}" target="_blank" rel="noopener noreferrer">Link Utama &nearr;</a></div>` : '';
    const evChips = evs.map((e) => `<div><a href="${safeHref(e.url_asli)}" target="_blank" rel="noopener noreferrer">${esc(e.judul_file)} &nearr;</a></div>`).join('');
    const docText = String(l.dokumen_wajib || '').replace(/\s*\|\s*/g, '\n');
    html += `<tr>
      <td class="mono td-nowrap"><strong>${esc(l.kode_lke)}</strong></td>
      <td>${esc(l.komponen_lke)}</td>
      <td><strong>${esc(l.kriteria_lke)}</strong><div class="muted" style="white-space:pre-line;margin-top:4px;line-height:1.45;">${esc(docText)}</div>${l.catatan ? `<div style="margin-top:4px;font-size:12px;"><em>Catatan: ${esc(l.catatan)}</em></div>` : ''}</td>
      <td class="td-nowrap"><span class="badge b-unit">${esc(l.pic_unit)}</span></td>
      <td class="td-nowrap">${statusInline(l.status)}</td>
      <td>${linkDirect}${evChips || '<span class="muted">-</span>'}</td>
      <td style="text-align:right;">
        <div style="display:flex;flex-direction:column;gap:5px;align-items:flex-end;">
          <button type="button" class="btn btn-primary btn-sm td-nowrap" onclick="openLkeModal('${esc(l.kode_lke)}')">Update</button>
          <button type="button" class="btn btn-sm td-nowrap" onclick="openEvModal('${esc(l.kode_lke)}','LKE','TAHUNAN')">+ File/Link</button>
        </div>
      </td>
    </tr>`;
  });
  html += `</tbody>`;
  document.getElementById('lkeTable').innerHTML = html;
}

function openLkeModal(kode) {
  const item = STATE.lke.find((x) => x.kode_lke === kode);
  document.getElementById('lkeKode').value = kode;
  document.getElementById('lkeModalTitle').textContent = `Update ${kode}: ${item.kriteria_lke}`;
  document.getElementById('lkeStatus').value = item.status || 'BELUM';
  document.getElementById('lkeLink').value = item.link_evidence || '';
  document.getElementById('lkeCatatan').value = item.catatan || '';
  document.getElementById('lkeModal').classList.add('open');
  enhanceCustomSelects(document.getElementById('lkeModal'));
  syncCustomSelects(document.getElementById('lkeModal'));
}

async function submitLkeUpdate() {
  showToast('Menyimpan status LKE...');
  try {
    await apiCall('updateChecklistLke', {
      kode_lke: document.getElementById('lkeKode').value,
      status: document.getElementById('lkeStatus').value,
      link_evidence: document.getElementById('lkeLink').value,
      catatan: document.getElementById('lkeCatatan').value,
    });
    closeModal('lkeModal');
    await reloadData();
  } catch (err) {
    showToast('Gagal: ' + err.message, 5000);
  }
}

// ---------------- ADMIN ----------------
async function runInitDrive() {
  showToast('Menginisialisasi folder Drive...');
  try {
    await apiCall('initDriveFolders', {});
    await reloadData();
  } catch (err) {
    showToast('Gagal: ' + err.message, 5000);
  }
}

function renderAdmin() {
  const usrs = STATE.users || [];
  const activeEmails = new Set(usrs.map((u) => String(u.email || '').trim().toLowerCase()));
  const reqs = STATE.requests || [];
  const allReqs = reqs.slice().reverse();
  const pendingReqs = allReqs.filter((r) => String(r.status || '').toUpperCase() === 'PENDING');
  const historyReqs = allReqs.filter((r) => String(r.status || '').toUpperCase() !== 'PENDING');

  const pendingHtml = pendingReqs.length
    ? pendingReqs.map((r, i) => `
      <div style="border-bottom:1px solid var(--border);padding:10px 0;">
        <div><strong>${esc(r.nama)}</strong> (${esc(r.email)}) ${statusBadge(r.status)}</div>
        <div class="muted">Diminta: ${esc(r.unit_diminta)} &bull; ${esc(r.keterangan || '-')} &bull; ${esc(r.timestamp)}</div>
        <div style="display:flex;gap:6px;margin-top:6px;align-items:center;">
          <select id="appUnit_${i}" style="padding:4px 8px;">
            ${['RENDATIN', 'TEKNIS', 'KUL', 'SDM', 'ADMIN'].map((u) =>
              `<option value="${u}" ${u === String(r.unit_diminta).toUpperCase() ? 'selected' : ''}>${u}</option>`
            ).join('')}
          </select>
          <button type="button" class="btn btn-ok btn-sm" onclick="decideReq('${escJs(r.email)}','${escJs(r.nama)}','appUnit_${i}','APPROVED')">Approve</button>
          <button type="button" class="btn btn-danger btn-sm" onclick="decideReq('${escJs(r.email)}','${escJs(r.nama)}','appUnit_${i}','REJECTED')">Tolak</button>
        </div>
      </div>`).join('')
    : '<div class="muted" style="padding:6px 0;">Tidak ada permintaan akses yang menunggu persetujuan.</div>';

  const historyHtml = historyReqs.length
    ? `<details style="margin-top:10px;border-top:1px dashed var(--border);padding-top:8px;">
        <summary class="muted" style="cursor:pointer;font-size:12px;font-weight:500;">Riwayat permintaan sebelumnya (${historyReqs.length})</summary>
        <div style="margin-top:6px;">
          ${historyReqs.map((r) => {
            const st = String(r.status || '').toUpperCase();
            const isDeleted = st === 'APPROVED' && !activeEmails.has(String(r.email || '').trim().toLowerCase());
            return `
              <div style="border-bottom:1px solid var(--border);padding:8px 0;opacity:0.85;">
                <div><strong>${esc(r.nama)}</strong> (${esc(r.email)}) ${statusBadge(isDeleted ? 'DIHAPUS' : st)}</div>
                <div class="muted">Diminta: ${esc(r.unit_diminta)} &bull; ${esc(r.keterangan || '-')} &bull; ${esc(r.timestamp)}</div>
              </div>`;
          }).join('')}
        </div>
      </details>`
    : '';

  document.getElementById('reqList').innerHTML = pendingHtml + historyHtml;

  const me = String((STATE.user && STATE.user.email) || '').toLowerCase();
  document.getElementById('usersList').innerHTML = usrs.map((u, i) => {
    const emailNorm = String(u.email || '').toLowerCase();
    const curUnit = String(u.unit || '').toUpperCase();
    const isSelf = emailNorm === me;
    const isOwnerAdmin = curUnit === 'ADMIN' && isSelf;
    const unitOpts = ['RENDATIN', 'TEKNIS', 'KUL', 'SDM', 'ADMIN'];
    if (curUnit && !unitOpts.includes(curUnit)) unitOpts.push(curUnit);
    return `
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;font-size:12.5px;padding:10px 0;border-bottom:1px solid var(--border);">
        <div style="min-width:180px;">
          <div>
            <strong>${esc(u.nama)}</strong>
            <span class="badge b-unit">${esc(u.unit)}</span>
            ${u.isDefaultPin ? '<span class="badge b-warn">PIN Default</span>' : statusBadge(u.status)}
          </div>
          <div class="muted mono">${esc(u.email)}</div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          ${!(isOwnerAdmin || isSelf) ? `
            <select id="roleUnit_${i}" aria-label="Ubah Subbagian ${esc(u.nama)}" style="padding:4px 8px;font-size:12px;">
              ${unitOpts.map((opt) => `<option value="${opt}" ${opt === curUnit ? 'selected' : ''}>${opt}</option>`).join('')}
            </select>
            <button type="button" class="btn btn-sm" onclick="changeUserUnit('${escJs(u.email)}','${escJs(u.nama)}','roleUnit_${i}','${escJs(curUnit)}')">Ubah Role</button>
          ` : ''}
          <button type="button" class="btn btn-sm" onclick="resetUserPin('${escJs(u.email)}','${escJs(u.nama)}','${escJs(u.unit)}')">Reset PIN (123456)</button>
          ${isOwnerAdmin || isSelf
            ? '<span class="muted" style="font-size:11px;padding:4px 6px;">Akun Anda</span>'
            : `<button type="button" class="btn btn-danger btn-sm" onclick="deleteUserAccount('${escJs(u.email)}','${escJs(u.nama)}','${escJs(u.unit)}')">Hapus</button>`}
        </div>
      </div>`;
  }).join('') || '<div class="muted">Belum ada operator.</div>';

  const af = (document.getElementById('auditFilter').value || '').toLowerCase();
  const logs = STATE.audit.filter((a) =>
    !af || (a.email + ' ' + a.unit + ' ' + a.aksi + ' ' + a.target_kode + ' ' + a.detail).toLowerCase().includes(af)
  );
  let aHtml = `<tr><th>Waktu</th><th>Email Gmail</th><th>Unit</th><th>Aksi</th><th>Kode</th><th>Periode</th><th>Detail</th></tr>`;
  logs.forEach((a) => {
    aHtml += `<tr>
      <td class="mono">${esc(a.timestamp)}</td>
      <td><strong>${esc(a.email)}</strong></td>
      <td><span class="badge b-unit">${esc(a.unit)}</span></td>
      <td>${esc(a.aksi)}</td>
      <td class="mono">${esc(a.target_kode)}</td>
      <td>${esc(a.periode)}</td>
      <td>${esc(a.detail)}</td>
    </tr>`;
  });
  document.getElementById('auditTable').innerHTML = aHtml;
  enhanceCustomSelects(document.getElementById('tab-admin'));
  syncCustomSelects(document.getElementById('tab-admin'));
}

async function decideReq(email, nama, selectId, decision) {
  const unit = document.getElementById(selectId).value;
  showToast('Memproses persetujuan...');
  try {
    const res = await apiCall('processAccessRequest', { email: email, nama: nama, unit: unit, decision: decision });
    showToast(res.message);
    await reloadData();
  } catch (err) {
    showToast('Gagal: ' + err.message, 5000);
  }
}

function setAddUserFeedback(type, msg) {
  const box = document.getElementById('addUserFeedback');
  if (!box) return;
  if (!msg) {
    box.className = 'hidden';
    box.textContent = '';
    return;
  }
  box.className = `alert ${type === 'ok' ? 'alert-ok' : 'alert-err'}`;
  box.textContent = msg;
}

async function saveManualUser() {
  const email = document.getElementById('addEmail').value.trim().toLowerCase();
  const nama = document.getElementById('addNama').value.trim();
  const unit = document.getElementById('addUnit').value;
  setAddUserFeedback('', '');
  if (!email) {
    setAddUserFeedback('err', 'Email Gmail wajib diisi.');
    return showToast('Email Gmail wajib diisi.', 4000);
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    setAddUserFeedback('err', 'Format email Gmail tidak valid.');
    return showToast('Format email Gmail tidak valid.', 4000);
  }

  const existingUser = (STATE && STATE.users ? STATE.users : []).find(
    (u) => String(u.email || '').trim().toLowerCase() === email
  );
  if (existingUser) {
    const msg = `Email ${email} sudah terdaftar atas nama ${existingUser.nama} (${existingUser.unit}). Gunakan tombol Ubah Role pada Daftar Akun jika ingin memindahkan subbagian.`;
    setAddUserFeedback('err', msg);
    return showToast(msg, 5500);
  }

  const existingPending = (STATE && STATE.requests ? STATE.requests : []).find(
    (r) => String(r.email || '').trim().toLowerCase() === email && String(r.status || '').toUpperCase() === 'PENDING'
  );
  if (existingPending) {
    const msg = `Email ${email} sudah ada di antrean Persetujuan Request Akses (PENDING). Silakan klik Approve atau Tolak di kotak sebelah kiri.`;
    setAddUserFeedback('err', msg);
    return showToast(msg, 5500);
  }

  showToast('Menyimpan akun...');
  try {
    const res = await apiCall('saveUserManual', { email: email, nama: nama || email, unit: unit, requireNew: true });
    setAddUserFeedback('ok', res.message);
    showToast(res.message, 5000);
    document.getElementById('addEmail').value = '';
    document.getElementById('addNama').value = '';
    await reloadData();
  } catch (err) {
    setAddUserFeedback('err', err.message);
    showToast('Gagal: ' + err.message, 5000);
  }
}

async function changeUserUnit(email, nama, selectId, currentUnit) {
  const newUnit = document.getElementById(selectId).value;
  if (!newUnit || newUnit === currentUnit) {
    return showToast('Pilih Unit / Role baru yang berbeda terlebih dahulu.', 3500);
  }
  const ok = await openAppConfirm({
    title: 'Konfirmasi Ubah Role Operator',
    msg: `Pindahkan ${nama} (${email}) dari ${currentUnit} menjadi ${newUnit}?`,
    detail: 'PIN login pengguna tetap sama dan hak akses folder Drive subbagian baru akan dibagikan otomatis.',
    confirmText: `Ubah ke ${newUnit}`,
    cancelText: 'Batal',
  });
  if (!ok) return;
  showToast(`Mengubah role ke ${newUnit}...`);
  try {
    const res = await apiCall('saveUserManual', { email: email, nama: nama, unit: newUnit });
    showToast(res.message, 5000);
    await reloadData();
  } catch (err) {
    showToast('Gagal mengubah role: ' + err.message, 5000);
  }
}

async function resetUserPin(email, nama, unit) {
  const ok = await openAppConfirm({
    title: 'Reset PIN ke Default (123456)',
    msg: `Reset PIN akun ${nama} (${email}) ke PIN default 123456?`,
    detail: 'Saat login berikutnya, sistem langsung meminta operator membuat PIN pribadi baru.',
    confirmText: 'Ya, Reset PIN',
    cancelText: 'Batal',
    danger: true,
  });
  if (!ok) return;
  showToast('Mereset PIN ke 123456...');
  try {
    const res = await apiCall('saveUserManual', { email: email, nama: nama, unit: unit, resetPin: true });
    showToast(res.message, 5000);
    await reloadData();
  } catch (err) {
    showToast('Gagal reset PIN: ' + err.message, 5000);
  }
}

function deleteUserAccount(email, nama, unit) {
  document.getElementById('delUserEmail').value = email || '';
  document.getElementById('delUserDetail').innerHTML = `<strong>${esc(nama || email)}</strong> &bull; <span class="badge b-unit">${esc(unit || '-')}</span><br/><span class="mono">${esc(email)}</span>`;
  document.getElementById('deleteUserModal').classList.add('open');
  setTimeout(() => {
    const cancelBtn = document.getElementById('btnCancelDeleteUser');
    if (cancelBtn) cancelBtn.focus();
  }, 60);
}

async function confirmDeleteUserAccount() {
  const email = (document.getElementById('delUserEmail').value || '').trim();
  if (!email) return;
  const btn = document.getElementById('btnConfirmDeleteUser');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Menghapus...';
  }
  showToast('Menghapus akun operator...');
  try {
    const res = await apiCall('deleteUser', { email: email });
    closeModal('deleteUserModal');
    showToast(res.message, 4500);
    await reloadData();
  } catch (err) {
    showToast('Gagal menghapus: ' + err.message, 5000);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Ya, Hapus Akun';
    }
  }
}

function openPinModal(forceDefaultChange) {
  const isForced = !!forceDefaultChange || !!(STATE && STATE.user && STATE.user.mustChangePin);
  const oldEl = document.getElementById('oldPin');
  const newEl = document.getElementById('newPin');
  const oldGroup = document.getElementById('oldPinGroup');
  const alertEl = document.getElementById('pinDefaultAlert');
  const closeBtn = document.getElementById('btnClosePinModal');
  const titleEl = document.getElementById('pinModalTitle');

  const isAdminUser = !!(STATE && STATE.user && STATE.user.isAdmin);
  newEl.value = '';
  if (isForced) {
    oldEl.value = isAdminUser ? '' : '123456';
    if (oldGroup) oldGroup.classList.toggle('hidden', !isAdminUser);
    if (closeBtn) closeBtn.classList.add('hidden');
    if (titleEl) titleEl.textContent = isAdminUser ? 'Wajib Ganti PIN Admin' : 'Wajib Ganti PIN Default (123456)';
    if (alertEl) {
      alertEl.innerHTML = isAdminUser
        ? '<div><strong>Keamanan Admin:</strong> Demi keamanan portal publik, akun Admin wajib mengganti PIN awal dengan PIN pribadi baru yang kuat.</div>'
        : '<div><strong>Keamanan Akun:</strong> Anda masih memakai PIN default (<code class="mono">123456</code>). Silakan buat PIN pribadi baru Anda sekarang.</div>';
      alertEl.classList.remove('hidden');
    }
  } else {
    oldEl.value = '';
    if (oldGroup) oldGroup.classList.remove('hidden');
    if (closeBtn) closeBtn.classList.remove('hidden');
    if (titleEl) titleEl.textContent = 'Ubah PIN Akun';
    if (alertEl) alertEl.classList.add('hidden');
  }
  document.getElementById('pinModal').classList.add('open');
  setTimeout(() => newEl.focus(), 100);
}

async function submitChangePin() {
  const oldPin = document.getElementById('oldPin').value.trim();
  const newPin = document.getElementById('newPin').value.trim();
  if (newPin.length < 4) return showToast('PIN baru minimal 4 karakter.', 4000);
  if (newPin === '123456') return showToast('Gunakan PIN pribadi selain 123456.', 4000);
  try {
    const res = await apiCall('changeMyPin', { old_pin: oldPin, new_pin: newPin });
    if (STATE && STATE.user) STATE.user.mustChangePin = false;
    closeModal('pinModal');
    showToast(res.message);
  } catch (err) {
    showToast('Gagal: ' + err.message, 5000);
  }
}

function closeModal(id) {
  closeAllCustomSelects();
  document.getElementById(id).classList.remove('open');
}

// ---------------- MODERN CUSTOM SELECT & CONFIRM ----------------
let APP_CONFIRM_RESOLVER = null;

function openAppConfirm(opts) {
  const modal = document.getElementById('appConfirmModal');
  if (!modal) return Promise.resolve(true);
  document.getElementById('appConfirmTitle').textContent = (opts && opts.title) || 'Konfirmasi';
  document.getElementById('appConfirmMsg').textContent = (opts && opts.msg) || 'Lanjutkan tindakan ini?';
  document.getElementById('appConfirmDetail').textContent = (opts && opts.detail) || '';
  const alertEl = document.getElementById('appConfirmAlert');
  const okBtn = document.getElementById('btnAppConfirmOk');
  const cancelBtn = document.getElementById('btnAppConfirmCancel');
  const isDanger = !!(opts && opts.danger);
  if (alertEl) alertEl.className = `alert ${isDanger ? 'alert-err' : 'alert-info'}`;
  if (okBtn) {
    okBtn.className = `btn ${isDanger ? 'btn-danger' : 'btn-primary'}`;
    okBtn.textContent = (opts && opts.confirmText) || 'Ya, Lanjutkan';
  }
  if (cancelBtn) cancelBtn.textContent = (opts && opts.cancelText) || 'Batal';
  modal.classList.add('open');
  setTimeout(() => { if (cancelBtn) cancelBtn.focus(); }, 60);
  return new Promise((resolve) => {
    APP_CONFIRM_RESOLVER = resolve;
  });
}

function resolveAppConfirm(val) {
  const modal = document.getElementById('appConfirmModal');
  if (modal) modal.classList.remove('open');
  const res = APP_CONFIRM_RESOLVER;
  APP_CONFIRM_RESOLVER = null;
  if (typeof res === 'function') res(!!val);
}

function closeAllCustomSelects(exceptWrap) {
  document.querySelectorAll('.csel.is-open').forEach((wrap) => {
    if (wrap !== exceptWrap) {
      wrap.classList.remove('is-open');
      const trig = wrap.querySelector('.csel-trigger');
      if (trig) trig.setAttribute('aria-expanded', 'false');
    }
  });
  document.querySelectorAll('.csel-menu').forEach((m) => m.remove());
}

function syncCustomSelects(root) {
  const scope = root || document;
  const wraps = [];
  if (scope.classList && scope.classList.contains('csel')) wraps.push(scope);
  scope.querySelectorAll('.csel').forEach((w) => wraps.push(w));
  wraps.forEach((wrap) => {
    const sel = wrap.querySelector('select');
    const lbl = wrap.querySelector('.csel-label');
    if (!sel || !lbl) return;
    const chosen = sel.options[sel.selectedIndex] || sel.options[0];
    lbl.textContent = chosen ? chosen.textContent : '-';
  });
}

function enhanceCustomSelects(root) {
  const scope = root || document;
  const selects = [];
  if (scope.tagName === 'SELECT') selects.push(scope);
  scope.querySelectorAll('select').forEach((s) => selects.push(s));
  selects.forEach((sel) => {
    if (sel.classList.contains('hidden')) return;
    if (sel.parentElement && sel.parentElement.classList.contains('csel')) {
      syncCustomSelects(sel.parentElement);
      return;
    }

    const wrap = document.createElement('div');
    const inlineStyle = sel.getAttribute('style') || '';
    const isCompact = inlineStyle.includes('4px') || inlineStyle.includes('12px') || !!sel.closest('td, .admin-only, #reqList, #usersList');
    wrap.className = `csel${isCompact ? ' is-compact' : ''}`;
    if (sel.style.maxWidth) wrap.style.maxWidth = sel.style.maxWidth;

    sel.parentNode.insertBefore(wrap, sel);
    wrap.appendChild(sel);
    sel.classList.add('csel-native');

    const trig = document.createElement('button');
    trig.type = 'button';
    trig.className = 'csel-trigger';
    trig.setAttribute('aria-haspopup', 'listbox');
    trig.setAttribute('aria-expanded', 'false');
    if (sel.getAttribute('aria-label')) trig.setAttribute('aria-label', sel.getAttribute('aria-label'));

    const lbl = document.createElement('span');
    lbl.className = 'csel-label';
    const chosen = sel.options[sel.selectedIndex] || sel.options[0];
    lbl.textContent = chosen ? chosen.textContent : '-';

    trig.appendChild(lbl);
    trig.insertAdjacentHTML('beforeend', `<svg class="csel-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="6 9 12 15 18 9"/></svg>`);
    wrap.appendChild(trig);

    trig.addEventListener('click', (e) => {
      e.stopPropagation();
      const wasOpen = wrap.classList.contains('is-open');
      closeAllCustomSelects(wasOpen ? null : wrap);
      if (wasOpen) return;

      wrap.classList.add('is-open');
      trig.setAttribute('aria-expanded', 'true');

      const menu = document.createElement('div');
      menu.className = 'csel-menu';
      menu.setAttribute('role', 'listbox');

      Array.from(sel.options).forEach((opt) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = `csel-opt${opt.value === sel.value ? ' is-selected' : ''}`;
        item.setAttribute('role', 'option');
        item.innerHTML = `<span>${esc(opt.textContent)}</span>${opt.value === sel.value ? '<span class="csel-opt-check">&#10003;</span>' : ''}`;
        item.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const changed = sel.value !== opt.value;
          sel.value = opt.value;
          syncCustomSelects(wrap);
          closeAllCustomSelects();
          trig.focus();
          if (changed) sel.dispatchEvent(new Event('change', { bubbles: true }));
        });
        menu.appendChild(item);
      });

      document.body.appendChild(menu);
      const rect = trig.getBoundingClientRect();
      const menuW = Math.max(rect.width, 160);
      const maxH = Math.min(260, menu.scrollHeight + 10);
      const spaceBelow = window.innerHeight - rect.bottom - 12;
      const openUp = spaceBelow < maxH && rect.top > spaceBelow;

      menu.style.minWidth = menuW + 'px';
      menu.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - menuW - 8)) + 'px';
      if (openUp) {
        menu.style.top = Math.max(8, rect.top - maxH - 4) + 'px';
      } else {
        menu.style.top = Math.min(window.innerHeight - 60, rect.bottom + 4) + 'px';
      }
    });
  });
}

document.addEventListener('click', () => closeAllCustomSelects());
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAllCustomSelects(); });
window.addEventListener('resize', () => closeAllCustomSelects());

// ---------------- BOOTSTRAP ----------------
window.addEventListener('DOMContentLoaded', async () => {
  enhanceCustomSelects();
  syncCustomSelects();
  const saved = loadSessionLocal();
  if (saved && saved.email && saved.token) {
    AUTH = saved;
    try {
      const res = await apiCall('resumeSession', {});
      STATE = res.data;
      if (STATE.boot) BOOT_INFO = STATE.boot;
      enterApp();
      return;
    } catch (e) {
      clearSessionLocal();
    }
  }

  renderLandingView();
  document.getElementById('landingView').classList.remove('hidden');
  try {
    BOOT_INFO = await apiCall('boot', {});
    renderLandingView();
  } catch (err) {
    // Public landing remains accessible even if backend API is temporarily offline
  }
});

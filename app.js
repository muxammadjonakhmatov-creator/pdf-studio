import { DBService } from './db.js';
import { ImageProcessor } from './imageProcessor.js';
import { PdfEngine } from './pdfEngine.js';

if (window.pdfjsLib) {
  window.pdfjsLib.GlobalWorkerOptions.workerSrc =
    'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
}

const state = {
  activeTab: 'create',
  projects: [],
  activeProjectId: null,
  photos: [],
  pendingActionAfterName: null,
  compressTarget: null,
  compressPreset: 'balanced',
  compressGrayscale: false,
  cameraStream: null,
  compressTimer: null,
  undoItem: null,
  confirmCallback: null
};

function getActiveProject() {
  return state.projects.find(p => p.id === state.activeProjectId) || null;
}

function formatMB(mb) {
  if (!mb || mb <= 0) return '0 KB';
  return mb < 1 ? `${Math.max(1, Math.round(mb * 1024))} KB` : `${mb.toFixed(1)} MB`;
}

function formatDate(ts) {
  try {
    return new Date(ts).toLocaleString('uz-UZ', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function showToast(msg, undoFn = null) {
  const el = document.getElementById('toast');
  const textEl = document.getElementById('toastText');
  const undoBtn = document.getElementById('toastUndoBtn');
  textEl.textContent = msg;
  if (undoFn) {
    state.undoItem = undoFn;
    undoBtn.classList.remove('hidden');
  } else {
    state.undoItem = null;
    undoBtn.classList.add('hidden');
  }
  el.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => {
    el.classList.add('hidden');
    state.undoItem = null;
  }, undoFn ? 5000 : 2800);
}

document.getElementById('toastUndoBtn').addEventListener('click', async () => {
  if (state.undoItem) {
    const fn = state.undoItem;
    state.undoItem = null;
    document.getElementById('toast').classList.add('hidden');
    await fn();
  }
});

function askConfirm(title, message, onOk) {
  document.getElementById('confirmTitle').textContent = title;
  document.getElementById('confirmMessage').textContent = message;
  state.confirmCallback = onOk;
  document.getElementById('confirmModal').classList.remove('hidden');
}

document.getElementById('btnConfirmCancel').addEventListener('click', () => {
  document.getElementById('confirmModal').classList.add('hidden');
  state.confirmCallback = null;
});

document.getElementById('btnConfirmOk').addEventListener('click', async () => {
  document.getElementById('confirmModal').classList.add('hidden');
  if (state.confirmCallback) {
    const fn = state.confirmCallback;
    state.confirmCallback = null;
    await fn();
  }
});

function resolveUniqueProjectName(rawName) {
  const base = rawName.trim();
  const existingLower = new Set(state.projects.map(p => p.name.toLowerCase()));
  if (!existingLower.has(base.toLowerCase())) {
    return { finalName: base, wasRenamed: false };
  }
  let counter = 1;
  while (existingLower.has(`${base}${counter}`.toLowerCase())) counter++;
  return { finalName: `${base}${counter}`, wasRenamed: true };
}

function openNameModal(nextAction = null) {
  state.pendingActionAfterName = nextAction;
  const input = document.getElementById('projectNameInput');
  input.value = '';
  document.getElementById('projectNameError').classList.add('hidden');
  document.getElementById('nameModal').classList.remove('hidden');
  setTimeout(() => input.focus(), 50);
}

function closeNameModal() {
  document.getElementById('nameModal').classList.add('hidden');
  state.pendingActionAfterName = null;
}

async function createAndActivateProject(rawName) {
  const { finalName, wasRenamed } = resolveUniqueProjectName(rawName);
  const newProject = {
    id: 'proj_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    name: finalName,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    pageFormat: 'original',
    scanFilter: false,
    photoCount: 0,
    originalPdf: null,
    compressedPdf: null
  };
  await DBService.saveProject(newProject);
  state.projects = await DBService.getAllProjects();
  await selectActiveProject(newProject.id);

  if (wasRenamed) showToast(`«${rawName.trim()}» mavjudligi sababli «${finalName}» yaratildi`);
  else showToast(`«${finalName}» loyihasi ochildi`);
}

async function selectActiveProject(projectId) {
  state.activeProjectId = projectId;
  state.photos = projectId ? await DBService.getPhotosByProject(projectId) : [];
  renderActiveProjectUI();
}

document.getElementById('btnCloseNameModal').addEventListener('click', closeNameModal);
document.getElementById('btnCancelNameModal').addEventListener('click', closeNameModal);
document.getElementById('projectNameInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') document.getElementById('btnConfirmNameModal').click();
});

document.getElementById('btnConfirmNameModal').addEventListener('click', async () => {
  const input = document.getElementById('projectNameInput');
  const val = input.value.trim();
  if (!val) {
    document.getElementById('projectNameError').classList.remove('hidden');
    input.focus();
    return;
  }
  const nextAction = state.pendingActionAfterName;
  document.getElementById('nameModal').classList.add('hidden');
  state.pendingActionAfterName = null;

  await createAndActivateProject(val);

  if (nextAction === 'camera') openCamera();
  else if (nextAction === 'gallery') document.getElementById('fileInputImages').click();
  else if (nextAction === 'demo') await addDemoPhotos(10);
});

function switchTab(tab) {
  state.activeTab = tab;
  const tabs = { create: 'tabCreate', compress: 'tabCompress', projects: 'tabProjects' };
  const pages = { create: 'pageCreate', compress: 'pageCompress', projects: 'pageProjects' };

  for (const key of Object.keys(tabs)) {
    const btn = document.getElementById(tabs[key]);
    const page = document.getElementById(pages[key]);
    if (key === tab) {
      page.classList.remove('hidden');
      btn.className = 'flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all bg-white text-blue-600 shadow-sm';
    } else {
      page.classList.add('hidden');
      btn.className = 'flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all text-slate-600 hover:text-slate-900';
    }
  }
  if (tab === 'projects') renderProjectsTab();
  updateStickyBar();
}

document.getElementById('tabCreate').addEventListener('click', () => switchTab('create'));
document.getElementById('tabCompress').addEventListener('click', () => switchTab('compress'));
document.getElementById('tabProjects').addEventListener('click', () => switchTab('projects'));

function updateStickyBar() {
  const sticky = document.getElementById('stickyCreateBar');
  sticky.classList.toggle('hidden', !(state.activeTab === 'create' && state.photos.length > 0));
}

function updateFormatButtons(fmt) {
  const btnOrig = document.getElementById('fmtOriginal');
  const btnA4 = document.getElementById('fmtA4');
  if (fmt === 'original') {
    btnOrig.className = 'px-2.5 py-1 rounded-md bg-white text-slate-900 shadow-xs font-semibold';
    btnA4.className = 'px-2.5 py-1 rounded-md text-slate-600 hover:text-slate-900';
  } else {
    btnA4.className = 'px-2.5 py-1 rounded-md bg-white text-slate-900 shadow-xs font-semibold';
    btnOrig.className = 'px-2.5 py-1 rounded-md text-slate-600 hover:text-slate-900';
  }
}

function renderActiveProjectUI() {
  const proj = getActiveProject();
  const banner = document.getElementById('activeProjectBanner');
  if (proj) {
    banner.classList.remove('hidden');
    document.getElementById('activeProjectNameLabel').textContent = proj.name;
    document.getElementById('scanFilterToggle').checked = !!proj.scanFilter;
    updateFormatButtons(proj.pageFormat || 'original');
  } else {
    banner.classList.add('hidden');
  }

  const count = state.photos.length;
  const totalMB = state.photos.reduce((sum, p) => sum + ((p.sizeBytes || 0) / (1024 * 1024)), 0);
  const estMB = totalMB * (proj && proj.scanFilter ? 0.6 : 0.9);

  document.getElementById('photoCountLabel').textContent = `${count} ta rasm`;
  document.getElementById('mobileHeaderStat').textContent = `${count} rasm`;
  document.getElementById('estPdfSizeLabel').textContent = `Taxminiy: ${formatMB(estMB)}`;
  document.getElementById('stickyCountText').textContent = `${count} ta rasm`;
  document.getElementById('stickySizeText').textContent = `~${formatMB(estMB)} PDF`;
  document.getElementById('camCountBadge').textContent = count;

  const emptyEl = document.getElementById('emptyCreateState');
  const gridEl = document.getElementById('photoGrid');
  const clearBtn = document.getElementById('btnClearPhotos');

  if (count === 0) {
    emptyEl.classList.remove('hidden');
    gridEl.classList.add('hidden');
    clearBtn.classList.add('hidden');
    gridEl.innerHTML = '';
  } else {
    emptyEl.classList.add('hidden');
    gridEl.classList.remove('hidden');
    clearBtn.classList.remove('hidden');
    const scanClass = proj && proj.scanFilter ? 'scan-filter' : '';

    gridEl.innerHTML = state.photos.map((photo, idx) => `
      <div class="group relative bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs animate-pop">
        <div class="aspect-[3/4] bg-slate-100 overflow-hidden flex items-center justify-center">
          <img src="${photo.thumbDataUrl}" alt="${photo.name}" class="w-full h-full object-cover ${scanClass}" />
        </div>
        <span class="absolute top-2 left-2 w-6 h-6 rounded-lg bg-slate-900/80 text-white text-xs font-bold flex items-center justify-center">
          ${idx + 1}
        </span>
        <div class="absolute top-2 right-2 flex items-center gap-1">
          <button type="button" data-action="crop" data-id="${photo.id}"
            class="w-7 h-7 rounded-lg bg-white/90 hover:bg-blue-600 hover:text-white text-slate-700 flex items-center justify-center shadow-xs transition-colors" title="Qirqish (Crop)">
            <i data-lucide="crop" class="w-3.5 h-3.5"></i>
          </button>
          <button type="button" data-action="delete" data-id="${photo.id}"
            class="w-7 h-7 rounded-lg bg-white/90 hover:bg-rose-500 hover:text-white text-rose-600 flex items-center justify-center shadow-xs transition-colors" title="O‘chirish">
            <i data-lucide="x" class="w-3.5 h-3.5"></i>
          </button>
        </div>
        <div class="px-2.5 py-1.5 flex items-center justify-between bg-white border-t border-slate-100">
          <span class="text-[11px] text-slate-500 truncate max-w-[90px]">${photo.name}</span>
          <div class="flex items-center gap-0.5">
            <button type="button" data-action="left" data-id="${photo.id}" ${idx === 0 ? 'disabled' : ''}
              class="p-1 rounded text-slate-400 hover:text-slate-700 disabled:opacity-30" title="Chapga">
              <i data-lucide="chevron-left" class="w-3.5 h-3.5"></i>
            </button>
            <button type="button" data-action="right" data-id="${photo.id}" ${idx === count - 1 ? 'disabled' : ''}
              class="p-1 rounded text-slate-400 hover:text-slate-700 disabled:opacity-30" title="O‘ngga">
              <i data-lucide="chevron-right" class="w-3.5 h-3.5"></i>
            </button>
          </div>
        </div>
      </div>
    `).join('');
  }

  document.getElementById('projectsCountBadge').textContent = state.projects.length;
  document.getElementById('projectsCountBadge').classList.toggle('hidden', state.projects.length === 0);

  renderCameraFilmstrip();
  updateStickyBar();
  window.lucide?.createIcons();
}

document.getElementById('fmtOriginal').addEventListener('click', async () => {
  const proj = getActiveProject();
  if (!proj) return;
  proj.pageFormat = 'original';
  await DBService.saveProject(proj);
  updateFormatButtons('original');
});

document.getElementById('fmtA4').addEventListener('click', async () => {
  const proj = getActiveProject();
  if (!proj) return;
  proj.pageFormat = 'a4';
  await DBService.saveProject(proj);
  updateFormatButtons('a4');
});

document.getElementById('scanFilterToggle').addEventListener('change', async (e) => {
  const proj = getActiveProject();
  if (!proj) return;
  proj.scanFilter = e.target.checked;
  await DBService.saveProject(proj);
  renderActiveProjectUI();
});

document.getElementById('btnOpenCamera').addEventListener('click', () => {
  if (!getActiveProject()) openNameModal('camera');
  else openCamera();
});

document.getElementById('btnOpenGallery').addEventListener('click', () => {
  if (!getActiveProject()) openNameModal('gallery');
  else document.getElementById('fileInputImages').click();
});

document.getElementById('btnNewProject').addEventListener('click', () => openNameModal(null));
document.getElementById('btnCreateProjectFromList').addEventListener('click', () => {
  switchTab('create');
  openNameModal(null);
});

document.getElementById('btnAddDemoPhotos').addEventListener('click', async () => {
  if (!getActiveProject()) openNameModal('demo');
  else await addDemoPhotos(10);
});

document.getElementById('btnEmptyDemo').addEventListener('click', async () => {
  if (!getActiveProject()) openNameModal('demo');
  else await addDemoPhotos(10);
});

document.getElementById('photoGrid').addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;
  const id = btn.dataset.id;
  const idx = state.photos.findIndex(p => p.id === id);
  if (idx === -1) return;

  if (action === 'delete') {
    const deletedPhoto = state.photos[idx];
    state.photos.splice(idx, 1);
    await DBService.deletePhoto(id);
    await syncProjectPhotoCount();
    renderActiveProjectUI();

    showToast(`«${deletedPhoto.name}» o‘chirildi`, async () => {
      await DBService.savePhoto(deletedPhoto);
      state.photos = await DBService.getPhotosByProject(state.activeProjectId);
      await syncProjectPhotoCount();
      renderActiveProjectUI();
    });
  } else if (action === 'crop') {
    openCropModal(state.photos[idx]);
  } else if (action === 'left' && idx > 0) {
    await swapPhotoOrder(idx, idx - 1);
  } else if (action === 'right' && idx < state.photos.length - 1) {
    await swapPhotoOrder(idx, idx + 1);
  }
});

async function swapPhotoOrder(i, j) {
  const a = state.photos[i];
  const b = state.photos[j];
  const tmpOrder = a.order;
  a.order = b.order;
  b.order = tmpOrder;
  state.photos[i] = b;
  state.photos[j] = a;
  await Promise.all([DBService.savePhoto(a), DBService.savePhoto(b)]);
  renderActiveProjectUI();
}

async function syncProjectPhotoCount() {
  const proj = getActiveProject();
  if (!proj) return;
  proj.photoCount = state.photos.length;
  await DBService.saveProject(proj);
  state.projects = await DBService.getAllProjects();
}

document.getElementById('btnClearPhotos').addEventListener('click', () => {
  const proj = getActiveProject();
  if (!proj) return;
  askConfirm(
    'Barcha rasmlarni o‘chirish',
    `«${proj.name}» loyihasidagi barcha ${state.photos.length} ta rasm o‘chiriladi. Davom etasizmi?`,
    async () => {
      await Promise.all(state.photos.map(p => DBService.deletePhoto(p.id)));
      state.photos = [];
      await syncProjectPhotoCount();
      renderActiveProjectUI();
      showToast('Barcha rasmlar tozalandi');
    }
  );
});

async function addPhotoToActiveProject(rawDataUrl, name) {
  const proj = getActiveProject();
  if (!proj) return;
  const norm = await ImageProcessor.normalizeDataUrl(rawDataUrl);
  const maxOrder = state.photos.length ? Math.max(...state.photos.map(p => p.order)) : 0;
  const photo = {
    id: 'ph_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
    projectId: proj.id,
    order: maxOrder + 1,
    name,
    fullDataUrl: norm.fullDataUrl,
    thumbDataUrl: norm.thumbDataUrl,
    width: norm.width,
    height: norm.height,
    sizeBytes: norm.sizeBytes
  };
  await DBService.savePhoto(photo);
  state.photos.push(photo);
}

async function addDemoPhotos(batch = 10) {
  const start = state.photos.length + 1;
  for (let i = 0; i < batch; i++) {
    const num = start + i;
    await addPhotoToActiveProject(ImageProcessor.createSamplePageDataUrl(num, 'Varaq'), `varaq_${num}.jpg`);
  }
  await syncProjectPhotoCount();
  renderActiveProjectUI();
  showToast(`${batch} ta namuna rasm qo‘shildi`);
}

document.getElementById('fileInputImages').addEventListener('change', async (e) => {
  const files = Array.from(e.target.files || []);
  if (!files.length) return;
  showToast(`${files.length} ta rasm qayta ishlanmoqda...`);
  for (const file of files) {
    try {
      const dataUrl = await ImageProcessor.fileToDataUrl(file);
      await addPhotoToActiveProject(dataUrl, file.name);
    } catch {
      // skip invalid file
    }
  }
  e.target.value = '';
  await syncProjectPhotoCount();
  renderActiveProjectUI();
  showToast(`${files.length} ta rasm loyihaga qo‘shildi`);
});

// Crop & Rotate
const cropState = { photo: null, img: null, rotation: 0, rect: { x: 0.05, y: 0.05, w: 0.9, h: 0.9 } };

function openCropModal(photo) {
  cropState.photo = photo;
  cropState.rotation = 0;
  cropState.rect = { x: 0.05, y: 0.05, w: 0.9, h: 0.9 };
  const img = new Image();
  img.onload = () => {
    cropState.img = img;
    document.getElementById('cropModal').classList.remove('hidden');
    drawCropCanvas();
  };
  img.src = photo.fullDataUrl;
}

function drawCropCanvas() {
  const canvas = document.getElementById('cropCanvas');
  const ctx = canvas.getContext('2d');
  const img = cropState.img;
  if (!img) return;

  const swap = cropState.rotation === 90 || cropState.rotation === 270;
  const rw = swap ? img.height : img.width;
  const rh = swap ? img.width : img.height;

  const maxW = Math.min(window.innerWidth - 40, 720);
  const maxH = Math.min(window.innerHeight - 170, 560);
  const scale = Math.min(maxW / rw, maxH / rh, 1);

  canvas.width = Math.round(rw * scale);
  canvas.height = Math.round(rh * scale);

  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((cropState.rotation * Math.PI) / 180);
  ctx.drawImage(img, -(img.width * scale) / 2, -(img.height * scale) / 2, img.width * scale, img.height * scale);
  ctx.restore();

  const rx = cropState.rect.x * canvas.width;
  const ry = cropState.rect.y * canvas.height;
  const rWidth = cropState.rect.w * canvas.width;
  const rHeight = cropState.rect.h * canvas.height;

  ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
  ctx.fillRect(0, 0, canvas.width, ry);
  ctx.fillRect(0, ry + rHeight, canvas.width, canvas.height - (ry + rHeight));
  ctx.fillRect(0, ry, rx, rHeight);
  ctx.fillRect(rx + rWidth, ry, canvas.width - (rx + rWidth), rHeight);

  ctx.strokeStyle = '#3B82F6';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(rx, ry, rWidth, rHeight);
}

document.getElementById('cropModal').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-crop-preset]');
  if (!btn) return;
  const preset = btn.dataset.cropPreset;
  if (preset === 'full') cropState.rect = { x: 0, y: 0, w: 1, h: 1 };
  else if (preset === 'trim') cropState.rect = { x: 0.08, y: 0.08, w: 0.84, h: 0.84 };
  else if (preset === 'a4') {
    const canvas = document.getElementById('cropCanvas');
    const targetRatio = 1 / 1.414;
    const curRatio = canvas.width / canvas.height;
    if (curRatio > targetRatio) {
      const w = targetRatio / curRatio;
      cropState.rect = { x: (1 - w) / 2, y: 0.03, w, h: 0.94 };
    } else {
      const h = curRatio / targetRatio;
      cropState.rect = { x: 0.03, y: (1 - h) / 2, w: 0.94, h };
    }
  }
  drawCropCanvas();
});

document.getElementById('btnCropRotate').addEventListener('click', () => {
  cropState.rotation = (cropState.rotation + 90) % 360;
  drawCropCanvas();
});

document.getElementById('btnCloseCrop').addEventListener('click', () => {
  document.getElementById('cropModal').classList.add('hidden');
});

document.getElementById('btnSaveCrop').addEventListener('click', async () => {
  const img = cropState.img;
  const photo = cropState.photo;
  if (!img || !photo) return;

  const swap = cropState.rotation === 90 || cropState.rotation === 270;
  const rw = swap ? img.height : img.width;
  const rh = swap ? img.width : img.height;

  const fullC = document.createElement('canvas');
  fullC.width = rw;
  fullC.height = rh;
  const fctx = fullC.getContext('2d');
  fctx.translate(rw / 2, rh / 2);
  fctx.rotate((cropState.rotation * Math.PI) / 180);
  fctx.drawImage(img, -img.width / 2, -img.height / 2);

  const sx = Math.round(cropState.rect.x * rw);
  const sy = Math.round(cropState.rect.y * rh);
  const sw = Math.max(20, Math.round(cropState.rect.w * rw));
  const sh = Math.max(20, Math.round(cropState.rect.h * rh));

  const outC = document.createElement('canvas');
  outC.width = sw;
  outC.height = sh;
  outC.getContext('2d').drawImage(fullC, sx, sy, sw, sh, 0, 0, sw, sh);

  const norm = await ImageProcessor.normalizeDataUrl(outC.toDataURL('image/jpeg', 0.88));
  photo.fullDataUrl = norm.fullDataUrl;
  photo.thumbDataUrl = norm.thumbDataUrl;
  photo.width = norm.width;
  photo.height = norm.height;
  photo.sizeBytes = norm.sizeBytes;

  await DBService.savePhoto(photo);
  document.getElementById('cropModal').classList.add('hidden');
  renderActiveProjectUI();
  showToast('Rasm muvaffaqiyatli qirqildi');
});

// Camera Modal
const cameraModal = document.getElementById('cameraModal');
const cameraVideo = document.getElementById('cameraVideo');
const cameraSimOverlay = document.getElementById('cameraSimOverlay');

function renderCameraFilmstrip() {
  const strip = document.getElementById('cameraFilmstrip');
  if (state.photos.length === 0) {
    strip.innerHTML = '<span class="text-xs text-slate-400 mx-auto">Olingan rasmlar shu yerda ketma-ket ko‘rinadi</span>';
    return;
  }
  strip.innerHTML = state.photos.slice(-15).map(p => `
    <div class="relative w-11 h-14 rounded-lg overflow-hidden border border-white/30 shrink-0">
      <img src="${p.thumbDataUrl}" class="w-full h-full object-cover" />
    </div>
  `).join('');
  strip.scrollLeft = strip.scrollWidth;
}

async function openCamera() {
  const proj = getActiveProject();
  document.getElementById('cameraProjectBadge').textContent = proj ? `Loyiha: ${proj.name}` : 'Uzluksiz suratga olish';
  cameraModal.classList.remove('hidden');
  renderCameraFilmstrip();
  try {
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      state.cameraStream = stream;
      cameraVideo.srcObject = stream;
      cameraVideo.classList.remove('hidden');
      cameraSimOverlay.classList.add('hidden');
    }
  } catch {
    cameraVideo.classList.add('hidden');
    cameraSimOverlay.classList.remove('hidden');
  }
}

function closeCamera() {
  cameraModal.classList.add('hidden');
  if (state.cameraStream) {
    state.cameraStream.getTracks().forEach(t => t.stop());
    state.cameraStream = null;
  }
}

document.getElementById('btnCloseCamera').addEventListener('click', closeCamera);
document.getElementById('btnCameraDone').addEventListener('click', closeCamera);

document.getElementById('btnShutter').addEventListener('click', async () => {
  const flash = document.getElementById('cameraFlash');
  flash.classList.remove('opacity-0');
  flash.classList.add('opacity-70');
  setTimeout(() => { flash.classList.remove('opacity-70'); flash.classList.add('opacity-0'); }, 120);

  let dataUrl;
  if (state.cameraStream && cameraVideo.videoWidth > 0) {
    const c = document.createElement('canvas');
    c.width = cameraVideo.videoWidth;
    c.height = cameraVideo.videoHeight;
    c.getContext('2d').drawImage(cameraVideo, 0, 0);
    dataUrl = c.toDataURL('image/jpeg', 0.88);
  } else {
    dataUrl = ImageProcessor.createSamplePageDataUrl(state.photos.length + 1, 'Kamera');
  }

  await addPhotoToActiveProject(dataUrl, `kamera_${state.photos.length + 1}.jpg`);
  await syncProjectPhotoCount();
  renderActiveProjectUI();
});

// Build PDF
document.getElementById('btnGeneratePdf').addEventListener('click', async () => {
  const proj = getActiveProject();
  if (!proj || state.photos.length === 0) return;

  const btn = document.getElementById('btnGeneratePdf');
  const label = document.getElementById('btnGeneratePdfLabel');
  btn.disabled = true;

  try {
    const buffer = await PdfEngine.buildFromPhotos(state.photos, {
      pageFormat: proj.pageFormat || 'original',
      scanFilter: !!proj.scanFilter,
      onProgress: (cur, total) => { label.textContent = `${cur} / ${total} yig‘ilmoqda...`; }
    });

    proj.originalPdf = {
      data: buffer,
      sizeBytes: buffer.byteLength,
      pageCount: state.photos.length,
      createdAt: Date.now()
    };
    await DBService.saveProject(proj);
    state.projects = await DBService.getAllProjects();

    const mb = buffer.byteLength / (1024 * 1024);
    document.getElementById('pdfReadyDesc').textContent =
      `«${proj.name}» loyihasi uchun ${state.photos.length} sahifalik Asl PDF saqlandi (${formatMB(mb)}).`;
    document.getElementById('pdfReadyModal').classList.remove('hidden');
  } catch {
    showToast('PDF yaratishda xatolik yuz berdi');
  } finally {
    btn.disabled = false;
    label.textContent = 'PDF yaratish';
  }
});

function triggerDownloadBuffer(arrayBuffer, filename) {
  const blob = new Blob([arrayBuffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

document.getElementById('btnDownloadCreatedPdf').addEventListener('click', () => {
  const proj = getActiveProject();
  if (proj && proj.originalPdf) triggerDownloadBuffer(proj.originalPdf.data, `${proj.name}_asl.pdf`);
});

document.getElementById('btnCloseReadyModal').addEventListener('click', () => {
  document.getElementById('pdfReadyModal').classList.add('hidden');
});

document.getElementById('btnSendToCompress').addEventListener('click', () => {
  document.getElementById('pdfReadyModal').classList.add('hidden');
  const proj = getActiveProject();
  if (proj && proj.originalPdf) {
    loadPdfIntoCompress({
      projectId: proj.id,
      name: `${proj.name}.pdf`,
      pages: proj.originalPdf.pageCount,
      sizeMB: proj.originalPdf.sizeBytes / (1024 * 1024),
      arrayBuffer: proj.originalPdf.data,
      isSample: false
    });
    switchTab('compress');
  }
});

// Compress Tab
function loadPdfIntoCompress(target) {
  state.compressTarget = target;
  document.getElementById('pdfDropzone').classList.add('hidden');
  document.getElementById('compressWorkspace').classList.remove('hidden');
  document.getElementById('compressResultBox').classList.add('hidden');
  document.getElementById('compressProgressBox').classList.add('hidden');
  document.getElementById('compressActionBox').classList.remove('hidden');

  document.getElementById('pdfFileName').textContent = target.name;
  document.getElementById('pdfFileMeta').textContent = `${target.pages} sahifa · Asl hajm: ${formatMB(target.sizeMB)}`;
  updatePresetEstimates();
}

function updatePresetEstimates() {
  if (!state.compressTarget) return;
  const orig = state.compressTarget.sizeMB;
  const gMult = state.compressGrayscale ? 0.68 : 1;
  document.querySelector('[data-est="high"]').textContent = `~${formatMB(orig * 0.45 * gMult)}`;
  document.querySelector('[data-est="balanced"]').textContent = `~${formatMB(orig * 0.24 * gMult)}`;
  document.querySelector('[data-est="max"]').textContent = `~${formatMB(orig * 0.11 * gMult)}`;
}

document.getElementById('btnSelectPdf').addEventListener('click', (e) => {
  e.stopPropagation();
  document.getElementById('fileInputPdf').click();
});
document.getElementById('pdfDropzone').addEventListener('click', () => {
  document.getElementById('fileInputPdf').click();
});

document.getElementById('fileInputPdf').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  try {
    const buffer = await file.arrayBuffer();
    let pageCount = Math.max(1, Math.round((file.size / (1024 * 1024)) * 1.1));
    if (window.pdfjsLib) {
      const doc = await window.pdfjsLib.getDocument({ data: buffer.slice(0) }).promise;
      pageCount = doc.numPages;
    }
    loadPdfIntoCompress({
      projectId: null,
      name: file.name,
      pages: pageCount,
      sizeMB: file.size / (1024 * 1024),
      arrayBuffer: buffer,
      isSample: false
    });
  } catch {
    showToast('PDF faylni o‘qib bo‘lmadi');
  }
  e.target.value = '';
});

document.getElementById('btnLoadSamplePdf').addEventListener('click', (e) => {
  e.stopPropagation();
  loadPdfIntoCompress({
    projectId: null,
    name: 'fizika_maruza_100_sahifa.pdf',
    pages: 100,
    sizeMB: 92.4,
    arrayBuffer: null,
    isSample: true
  });
});

document.getElementById('btnRemovePdf').addEventListener('click', () => {
  clearInterval(state.compressTimer);
  state.compressTarget = null;
  document.getElementById('compressWorkspace').classList.add('hidden');
  document.getElementById('pdfDropzone').classList.remove('hidden');
});

document.getElementById('presetCardsContainer').addEventListener('click', (e) => {
  const card = e.target.closest('.preset-card');
  if (!card) return;
  state.compressPreset = card.dataset.preset;
  document.querySelectorAll('.preset-card').forEach(c => {
    c.className = c.dataset.preset === state.compressPreset
      ? 'preset-card text-left p-4 rounded-2xl border-2 border-blue-600 bg-blue-50/40 transition-all relative'
      : 'preset-card text-left p-4 rounded-2xl border-2 border-slate-200 bg-white hover:border-blue-300 transition-all';
  });
});

document.getElementById('compressGrayscaleToggle').addEventListener('change', (e) => {
  state.compressGrayscale = e.target.checked;
  updatePresetEstimates();
});

document.getElementById('btnRecompress').addEventListener('click', () => {
  document.getElementById('compressResultBox').classList.add('hidden');
  document.getElementById('compressActionBox').classList.remove('hidden');
});

document.getElementById('btnStartCompress').addEventListener('click', async () => {
  const target = state.compressTarget;
  if (!target) return;

  document.getElementById('compressActionBox').classList.add('hidden');
  document.getElementById('compressResultBox').classList.add('hidden');
  document.getElementById('compressProgressBox').classList.remove('hidden');

  const bar = document.getElementById('compressProgressBar');
  const text = document.getElementById('compressProgressText');
  const pct = document.getElementById('compressProgressPct');

  if (!target.isSample && target.arrayBuffer && window.pdfjsLib && window.PDFLib) {
    try {
      const outBuffer = await PdfEngine.compressPdf(target.arrayBuffer, {
        preset: state.compressPreset,
        grayscale: state.compressGrayscale,
        onProgress: (i, total) => {
          const percent = Math.round((i / total) * 100);
          bar.style.width = `${percent}%`;
          text.textContent = `${i} / ${total} sahifa siqilmoqda...`;
          pct.textContent = `${percent}%`;
        }
      });

      target.compressedBuffer = outBuffer;
      const finalMB = outBuffer.byteLength / (1024 * 1024);
      const savedPct = Math.max(0, Math.round((1 - finalMB / target.sizeMB) * 100));

      if (target.projectId) {
        const proj = state.projects.find(p => p.id === target.projectId);
        if (proj) {
          proj.compressedPdf = {
            data: outBuffer,
            sizeBytes: outBuffer.byteLength,
            preset: state.compressPreset,
            grayscale: state.compressGrayscale,
            createdAt: Date.now()
          };
          await DBService.saveProject(proj);
          state.projects = await DBService.getAllProjects();
        }
      }

      document.getElementById('compressProgressBox').classList.add('hidden');
      document.getElementById('compressResultBox').classList.remove('hidden');
      document.getElementById('compressResultSummary').textContent =
        `${formatMB(target.sizeMB)} → ${formatMB(finalMB)} (${savedPct}% tejaldi)`;
      return;
    } catch {
      showToast('Siqishda xatolik yuz berdi');
      document.getElementById('compressProgressBox').classList.add('hidden');
      document.getElementById('compressActionBox').classList.remove('hidden');
      return;
    }
  }

  let cur = 0;
  const total = target.pages;
  clearInterval(state.compressTimer);
  state.compressTimer = setInterval(() => {
    cur = Math.min(total, cur + Math.max(1, Math.ceil(total / 16)));
    const percent = Math.round((cur / total) * 100);
    bar.style.width = `${percent}%`;
    text.textContent = `${cur} / ${total} sahifa siqilmoqda...`;
    pct.textContent = `${percent}%`;

    if (cur >= total) {
      clearInterval(state.compressTimer);
      const ratio = state.compressPreset === 'high' ? 0.45 : state.compressPreset === 'balanced' ? 0.24 : 0.11;
      const gMult = state.compressGrayscale ? 0.68 : 1;
      const finalMB = target.sizeMB * ratio * gMult;
      const savedPct = Math.round((1 - finalMB / target.sizeMB) * 100);
      document.getElementById('compressProgressBox').classList.add('hidden');
      document.getElementById('compressResultBox').classList.remove('hidden');
      document.getElementById('compressResultSummary').textContent =
        `${formatMB(target.sizeMB)} → ${formatMB(finalMB)} (${savedPct}% tejaldi)`;
    }
  }, 55);
});

document.getElementById('btnDownloadCompressed').addEventListener('click', () => {
  const t = state.compressTarget;
  if (!t) return;
  if (t.compressedBuffer) {
    triggerDownloadBuffer(t.compressedBuffer, t.name.replace(/\.pdf$/i, '') + '_siqilgan.pdf');
  } else {
    showToast('Namuna fayl siqish muvaffaqiyatli yakunlandi!');
  }
});

// Projects Tab
function renderProjectsTab() {
  const emptyEl = document.getElementById('emptyProjectsState');
  const listEl = document.getElementById('projectsList');

  if (state.projects.length === 0) {
    emptyEl.classList.remove('hidden');
    listEl.innerHTML = '';
    return;
  }
  emptyEl.classList.add('hidden');

  listEl.innerHTML = state.projects.map(p => {
    const origBadge = p.originalPdf
      ? `<span class="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 text-[11px] font-semibold">Asl: ${formatMB(p.originalPdf.sizeBytes / (1024 * 1024))}</span>`
      : `<span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 text-[11px]">Asl PDF yo‘q</span>`;

    const compBadge = p.compressedPdf
      ? `<span class="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[11px] font-semibold">Siqilgan: ${formatMB(p.compressedPdf.sizeBytes / (1024 * 1024))}</span>`
      : '';

    return `
      <div class="bg-white p-4 rounded-2xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="space-y-1">
          <div class="flex items-center gap-2">
            <span class="text-sm font-bold text-slate-900">${p.name}</span>
            <span class="text-xs text-slate-400">· ${p.photoCount || 0} ta rasm</span>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="text-[11px] text-slate-400 mr-1">${formatDate(p.updatedAt)}</span>
            ${origBadge}
            ${compBadge}
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          <button type="button" data-proj-action="open" data-id="${p.id}"
            class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold transition-colors">
            Rasmlarni ochish
          </button>
          ${p.originalPdf ? `
            <button type="button" data-proj-action="compress" data-id="${p.id}"
              class="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold transition-colors">
              Siqish
            </button>
            <button type="button" data-proj-action="dl-orig" data-id="${p.id}"
              class="px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold">
              Asl PDF
            </button>
          ` : ''}
          ${p.compressedPdf ? `
            <button type="button" data-proj-action="dl-comp" data-id="${p.id}"
              class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold">
              Siqilgan PDF
            </button>
          ` : ''}
          <button type="button" data-proj-action="delete" data-id="${p.id}"
            class="p-1.5 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors" title="Loyihani o‘chirish">
            <i data-lucide="trash-2" class="w-4 h-4"></i>
          </button>
        </div>
      </div>
    `;
  }).join('');

  window.lucide?.createIcons();
}

document.getElementById('projectsList').addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-proj-action]');
  if (!btn) return;
  const action = btn.dataset.projAction;
  const id = btn.dataset.id;
  const proj = state.projects.find(p => p.id === id);
  if (!proj) return;

  if (action === 'open') {
    await selectActiveProject(proj.id);
    switchTab('create');
  } else if (action === 'compress' && proj.originalPdf) {
    loadPdfIntoCompress({
      projectId: proj.id,
      name: `${proj.name}.pdf`,
      pages: proj.originalPdf.pageCount,
      sizeMB: proj.originalPdf.sizeBytes / (1024 * 1024),
      arrayBuffer: proj.originalPdf.data,
      isSample: false
    });
    switchTab('compress');
  } else if (action === 'dl-orig' && proj.originalPdf) {
    triggerDownloadBuffer(proj.originalPdf.data, `${proj.name}_asl.pdf`);
  } else if (action === 'dl-comp' && proj.compressedPdf) {
    triggerDownloadBuffer(proj.compressedPdf.data, `${proj.name}_siqilgan.pdf`);
  } else if (action === 'delete') {
    askConfirm(
      'Loyihani o‘chirish',
      `«${proj.name}» loyihasi va uning ichidagi barcha rasmlar hamda PDF fayllar o‘chiriladi.`,
      async () => {
        await DBService.deleteProject(proj.id);
        state.projects = await DBService.getAllProjects();
        if (state.activeProjectId === proj.id) {
          await selectActiveProject(state.projects[0]?.id || null);
        }
        renderProjectsTab();
        renderActiveProjectUI();
        showToast(`«${proj.name}» o‘chirildi`);
      }
    );
  }
});

// Bootstrap
(async function bootstrap() {
  const hasIDB = await DBService.init();
  document.getElementById('storageStatusText').textContent = hasIDB ? 'IndexedDB · Saqlash faol' : 'Vaqtinchalik xotira';
  state.projects = await DBService.getAllProjects();
  if (state.projects.length > 0) await selectActiveProject(state.projects[0].id);
  else renderActiveProjectUI();
  window.lucide?.createIcons();
})();

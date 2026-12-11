document.addEventListener('DOMContentLoaded', () => {
    let appReady = false;   // set once every const below exists; guards early renderPending() calls
    const dropZone = document.getElementById('drop-zone');
    const fileInput = document.getElementById('file-input');
    const folderInput = document.getElementById('folder-input');
    const uploadRootSelect = document.getElementById('upload-root-select');
    let sharedRoots = [];
    let activeUploadRoot = '';
    const destCard = document.getElementById('dest-card');
    const destName = document.getElementById('dest-name');
    const destChange = document.getElementById('dest-change');
    const destOverlay = document.getElementById('dest-overlay');
    const destOptions = document.getElementById('dest-options');
    function closeDest() { destOverlay.classList.remove('active'); destOverlay.setAttribute('aria-hidden', 'true'); }
    function syncDest() {
        destName.textContent = activeUploadRoot || 'No shared folder';
        const many = sharedRoots.length > 1;
        destChange.hidden = !many;
        destCard.disabled = !many;
        destOptions.replaceChildren();
        sharedRoots.forEach(root => {
            const on = root.name === activeUploadRoot;
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'sheet-item' + (on ? ' is-current' : '');
            item.innerHTML = '<span class="sheet-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/></svg></span><span class="dest-opt-name"></span><svg class="dest-tick" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
            item.querySelector('.dest-opt-name').textContent = root.name;
            item.addEventListener('click', () => {
                activeUploadRoot = root.name;
                uploadRootSelect.value = root.name;
                syncDest();
                closeDest();
            });
            destOptions.appendChild(item);
        });
    }
    destCard.addEventListener('click', () => { destOverlay.classList.add('active'); destOverlay.setAttribute('aria-hidden', 'false'); });
    destOverlay.addEventListener('click', e => { if (e.target === destOverlay) closeDest(); });

    async function loadSharedRoots() {
        try {
            const response = await fetch('/api/roots');
            if (!response.ok) throw new Error('Could not load shared folders');
            sharedRoots = await response.json();
            uploadRootSelect.replaceChildren();
            sharedRoots.forEach(root => {
                const option = document.createElement('option');
                option.value = root.name;
                option.textContent = root.name;
                uploadRootSelect.appendChild(option);
            });
            activeUploadRoot = sharedRoots[0]?.name || '';
            uploadRootSelect.value = activeUploadRoot;
            uploadRootSelect.disabled = sharedRoots.length < 2;
            syncDest();
        } catch (error) { console.error('Shared folders:', error); }
    }
    uploadRootSelect?.addEventListener('change', () => { activeUploadRoot = uploadRootSelect.value; });
    loadSharedRoots();
    const uploadProgressContainer = document.getElementById('upload-progress-container');
    const noFilesMessage = document.getElementById('no-files-message');
    const themeToggleButton = document.getElementById('theme-toggle');
    const themeIcon = document.getElementById('theme-icon');
    const pasteButton = document.getElementById('paste-button');
    const downloadAllZipButton = document.getElementById('download-all-zip-button');
    const mainNavButtons = [...document.querySelectorAll('.main-nav-button')];
    const streamTabs = document.getElementById('stream-tabs');
    const streamTabButtons = [...document.querySelectorAll('.stream-tab')];
    const streamSectionIds = ['photo-section', 'video-section', 'music-section'];
    const spotcastSectionIds = ['upload-section', 'files-section'];

    const spotcastTabsEl = document.getElementById('spotcast-tabs');
    const spotcastTabButtons = [...document.querySelectorAll('.spotcast-tab')];
    let spotcastTab = 'upload-section';
    let streamSelect = null;     // Stream tab currently in select mode: 'photo' | 'video' | 'music' | null
    let selectMode = false;      // Files tab select mode
    function setspotcastTab(id) {
        if (selectMode && id !== 'files-section') setSelectMode(false);
        spotcastTab = id;
        spotcastSectionIds.forEach(sid => document.getElementById(sid).classList.toggle('view-section-hidden', sid !== id));
        spotcastTabButtons.forEach(b => {
            const on = b.dataset.spotcastTab === id;
            b.classList.toggle('active', on);
            b.setAttribute('aria-selected', String(on));
        });
        renderPending();
    }
    spotcastTabButtons.forEach(b => b.addEventListener('click', () => setspotcastTab(b.dataset.spotcastTab)));

    function setMainView(view) {
        const isStream = view === 'stream';
        document.body.classList.toggle('stream-view', isStream);
        mainNavButtons.forEach(button => {
            const active = button.dataset.view === view;
            button.classList.toggle('active', active);
            button.setAttribute('aria-pressed', String(active));
        });
        streamTabs.hidden = !isStream;
        spotcastTabsEl.hidden = isStream;
        spotcastSectionIds.forEach(id => {
            document.getElementById(id).classList.toggle('view-section-hidden', isStream || id !== spotcastTab);
        });
        streamSectionIds.forEach(id => {
            const section = document.getElementById(id);
            section.classList.toggle('view-section-hidden', !isStream || !section.classList.contains('stream-section-active'));
        });
        if (streamSelect && !isStream) setStreamSelect(null);
        if (selectMode && isStream) setSelectMode(false);
        if (isStream) setStreamTab('photo-section');
        renderPending();
    }

    function setStreamTab(sectionId) {
        if (streamSelect && STREAM_SELECT[streamSelect].id !== sectionId) setStreamSelect(null);
        streamSectionIds.forEach(id => {
            const section = document.getElementById(id);
            const active = id === sectionId;
            section.classList.toggle('stream-section-active', active);
            section.classList.toggle('view-section-hidden', !active);
        });
        streamTabButtons.forEach(button => {
            const active = button.dataset.streamTab === sectionId;
            button.classList.toggle('active', active);
            button.setAttribute('aria-selected', String(active));
        });
        renderPending();
    }

    mainNavButtons.forEach(button => button.addEventListener('click', () => setMainView(button.dataset.view)));
    streamTabButtons.forEach(button => button.addEventListener('click', () => setStreamTab(button.dataset.streamTab)));
    // spotcast is the default landing page; Stream opens on Photos.
    setMainView('spotcast');

    const selectAllCheckbox = document.getElementById('select-all-checkbox');
    const videoGrid = document.getElementById('video-grid');
    const videoCount = document.getElementById('video-count');
    const noVideosMessage = document.getElementById('no-videos-message');
    const videoPlayerOverlay = document.getElementById('video-player-overlay');
    const videoPlayer = document.getElementById('network-video-player');
    const videoPlayerTitle = document.getElementById('video-player-title');
    const videoPlayerClose = document.getElementById('video-player-close');
    const photoGrid = document.getElementById('photo-grid');
    const photoCount = document.getElementById('photo-count');
    const noPhotosMessage = document.getElementById('no-photos-message');
    const musicList = document.getElementById('music-list');
    const musicCount = document.getElementById('music-count');
    const noMusicMessage = document.getElementById('no-music-message');
    const photoViewerOverlay = document.getElementById('photo-viewer-overlay');
    const photoViewerImage = document.getElementById('photo-viewer-image');
    const photoViewerTitle = document.getElementById('photo-viewer-title');
    const photoViewerClose = document.getElementById('photo-viewer-close');

    const VIDEO_EXTENSIONS = new Set([
        'mp4', 'm4v', 'mkv', 'webm', 'mov', 'avi', '3gp', '3g2',
        'ts', 'm2ts', 'mts', 'mpg', 'mpeg', 'mpe', 'mpv', 'm4v',
        'ogv', 'ogg', 'wmv', 'flv', 'f4v', 'vob', 'divx'
    ]);

    function isVideoFile(file) {
        if (file._v === undefined) {
            const extension = (file.name || '').split('.').pop().toLowerCase();
            file._v = (file.type || '').toLowerCase().startsWith('video/') || VIDEO_EXTENSIONS.has(extension);
        }
        return file._v;
    }

    const PHOTO_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'avif', 'heic', 'heif', 'tif', 'tiff', 'svg']);
    const AUDIO_EXTENSIONS = new Set(['mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'wav', 'flac', 'webm', 'mid', 'midi', 'amr', '3gp']);

    function fileExtension(file) {
        return (file.name || '').split('.').pop().toLowerCase();
    }
    function isPhotoFile(file) {
        if (file._p === undefined) file._p = (file.type || '').toLowerCase().startsWith('image/') || PHOTO_EXTENSIONS.has(fileExtension(file));
        return file._p;
    }
    function isAudioFile(file) {
        if (file._a === undefined) file._a = (file.type || '').toLowerCase().startsWith('audio/') || AUDIO_EXTENSIONS.has(fileExtension(file));
        return file._a;
    }
    function lowerBase(file) {
        if (file._lb === undefined) file._lb = baseName(file.name).toLowerCase();
        return file._lb;
    }
    function mediaUrl(file) {
        return `/api/stream?path=${encodeURIComponent(file.name)}`;
    }

    // --- Name helpers: the UI never shows folder paths ---
    function baseName(path) {
        const clean = String(path || '').replace(/\\/g, '/');
        return clean.split('/').filter(Boolean).pop() || clean;
    }
    function dirName(path) {
        const parts = String(path || '').replace(/\\/g, '/').split('/').filter(Boolean);
        parts.pop();
        return parts.join('/');
    }
    function stripExt(name) { return name.replace(/\.[^./]+$/, ''); }
    function prettyName(file) {
        const base = baseName(file.name);
        return stripExt(base).replace(/_+/g, ' ').replace(/\s+/g, ' ').trim() || base;
    }
    function absoluteUrl(url) {
        try { return new URL(url, window.location.href).href; } catch (_) { return url; }
    }

    // --- Toast ---
    const toastEl = document.createElement('div');
    toastEl.className = 'toast';
    toastEl.setAttribute('role', 'status');
    document.body.appendChild(toastEl);
    let toastTimer = null;
    function toast(message) {
        toastEl.textContent = message;
        toastEl.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2400);
    }
    let allFiles = [];
    const fileMap = new Map();            // file.name -> file (O(1) lookups for delegated handlers)
    const fileKey = file => `${file.name}|${file.lastModified}|${file.size}`;

    // --- Persistent cache (IndexedDB also works on plain http://LAN, unlike Cache Storage) ---
    const persist = (() => {
        let dbp = null;
        const open = () => dbp || (dbp = new Promise(resolve => {
            try {
                const req = indexedDB.open('spotcast-cache', 1);
                req.onupgradeneeded = () => req.result.createObjectStore('kv');
                req.onsuccess = () => resolve(req.result);
                req.onerror = req.onblocked = () => resolve(null);
            } catch (_) { resolve(null); }
        }));
        const run = (mode, fn) => open().then(db => !db ? undefined : new Promise(resolve => {
            try {
                const tx = db.transaction('kv', mode);
                const out = fn(tx.objectStore('kv'));
                tx.oncomplete = () => resolve(out && out.result);
                tx.onerror = tx.onabort = () => resolve(undefined);
            } catch (_) { resolve(undefined); }
        }));
        return {
            get: key => run('readonly', st => st.get(key)).then(r => r && r.v),
            set: (key, v) => run('readwrite', st => st.put({ t: Date.now(), v }, key)),
            // keep the cache bounded: drop the oldest entries once it grows past `max`
            prune: (max = 6000, keep = 4000) => open().then(db => {
                if (!db) return;
                try {
                    const st = db.transaction('kv', 'readwrite').objectStore('kv');
                    const rows = [];
                    st.openCursor().onsuccess = e => {
                        const c = e.target.result;
                        if (c) { rows.push([c.key, c.value && c.value.t || 0]); c.continue(); return; }
                        if (rows.length <= max) return;
                        rows.sort((a, b) => a[1] - b[1]);
                        rows.slice(0, rows.length - keep).forEach(([k]) => st.delete(k));
                    };
                } catch (_) { /* cache is best-effort */ }
            })
        };
    })();
    (window.requestIdleCallback || (fn => setTimeout(fn, 8000)))(() => persist.prune());

    // Rough change signature so an unchanged listing never triggers a re-render
    function listSignature(files) {
        let h = 5381;
        for (const f of files) {
            const str = `${f.name}\0${f.size}\0${f.lastModified}`;
            for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
        }
        return `${files.length}:${h}`;
    }
    const debounce = (fn, ms) => { let t = 0; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

    // Renders big lists a screenful at a time; more items are added as the user scrolls near the end.
    function createChunkedList(container, buildItem, { chunk = 48, margin = 900 } = {}) {
        let items = [], rendered = 0;
        const sentinel = document.createElement('div');
        sentinel.className = 'chunk-sentinel';
        sentinel.setAttribute('aria-hidden', 'true');
        const io = 'IntersectionObserver' in window
            ? new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) more(); }, { rootMargin: `${margin}px 0px` })
            : null;
        function more(count = chunk) {
            if (rendered >= items.length) return;
            const frag = document.createDocumentFragment();
            const end = io ? Math.min(items.length, rendered + count) : items.length;
            for (; rendered < end; rendered++) frag.appendChild(buildItem(items[rendered], rendered));
            container.insertBefore(frag, sentinel.parentNode === container ? sentinel : null);
            if (rendered >= items.length) { if (io) io.unobserve(sentinel); sentinel.remove(); }
            else { io.unobserve(sentinel); io.observe(sentinel); }   // re-check: still near the end? load more
        }
        return {
            set(list, keepDepth) {
                const depth = keepDepth ? rendered : 0;
                items = list; rendered = 0;
                if (io) io.unobserve(sentinel);
                container.replaceChildren();
                if (!items.length) return;
                container.appendChild(sentinel);
                more(Math.max(chunk, depth));
            },
            get count() { return rendered; }
        };
    }
    const ICON_INFO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="7.8" r=".6" fill="currentColor"/></svg>';
    // --- Lazy loading: work only starts when an item is (nearly) on screen ---
    function createLazyLoader({ rootMargin = '320px', concurrency = 3 } = {}) {
        const queue = [];
        let active = 0;
        const pump = () => {
            while (active < concurrency && queue.length) {
                const job = queue.shift();
                if (job.cancelled || !job.el.isConnected) continue;
                job.started = true;
                active++;
                Promise.resolve().then(job.fn).catch(() => {}).finally(() => {
                    active--;
                    if (io) io.unobserve(job.el);
                    job.el._lazyFn = null; job.el._job = null;
                    pump();
                });
            }
        };
        const io = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
            entries.forEach(entry => {
                const el = entry.target;
                if (entry.isIntersecting) {
                    if (el._job || !el._lazyFn) return;
                    el._job = { el, fn: el._lazyFn, started: false, cancelled: false };
                    queue.push(el._job);
                } else if (el._job && !el._job.started) {
                    el._job.cancelled = true;     // scrolled past before it started: skip it
                    el._job = null;
                }
            });
            pump();
        }, { rootMargin }) : null;
        return {
            observe(el, fn) {
                el._lazyFn = fn;
                if (io) io.observe(el);
                else { el._job = { el, fn, started: false, cancelled: false }; queue.push(el._job); pump(); }
            }
        };
    }
    const photoLazy = createLazyLoader({ rootMargin: '400px', concurrency: 4 });
    const videoLazy = createLazyLoader({ rootMargin: '300px', concurrency: 2 });
    const musicLazy = createLazyLoader({ rootMargin: '300px', concurrency: 2 });

    // Small JPEG thumbnails: built once, kept in memory AND in IndexedDB so reloads are instant
    const THUMB_WIDTH = 400;
    const thumbCache = new Map();   // key -> Promise<objectURL> (also dedupes concurrent requests)
    function thumbUrlFor(file) {
        const key = 't|' + fileKey(file);
        let promise = thumbCache.get(key);
        if (!promise) {
            promise = buildThumb(file, key);
            thumbCache.set(key, promise);
            promise.catch(() => thumbCache.delete(key));
        }
        return promise;
    }
    async function buildThumb(file, key) {
        const cached = await persist.get(key);
        if (cached instanceof Blob) return URL.createObjectURL(cached);
        const res = await fetch(mediaUrl(file));
        if (!res.ok) throw new Error('thumb fetch failed');
        const blob = await res.blob();
        if (window.createImageBitmap) {
            const bmp = await createImageBitmap(blob, { resizeWidth: THUMB_WIDTH, resizeQuality: 'medium' }).catch(() => null);
            if (bmp) {
                const canvas = document.createElement('canvas');
                canvas.width = bmp.width; canvas.height = bmp.height;
                canvas.getContext('2d').drawImage(bmp, 0, 0);
                if (bmp.close) bmp.close();
                const out = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.8));
                if (out) { persist.set(key, out); return URL.createObjectURL(out); }
            }
        }
        return URL.createObjectURL(blob);   // undecodable (e.g. HEIC): fall back to the original, not cached
    }
    function loadPhotoThumb(img, file) {
        return new Promise(resolve => {
            img.classList.add('lazy-img');
            img.decoding = 'async';
            img.addEventListener('load', () => {
                img.classList.add('is-loaded');
                if (img.parentElement) img.parentElement.classList.remove('lazy-pending');
                resolve();
            }, { once: true });
            img.addEventListener('error', () => resolve(), { once: true });
            thumbUrlFor(file).then(url => { img.src = url; }).catch(() => { img.src = mediaUrl(file); });
        });
    }

    function infoButton(file, tag = 'button') {
        const el = document.createElement(tag);
        el.className = 'info-btn';
        if (tag === 'button') el.type = 'button'; else { el.setAttribute('role', 'button'); el.tabIndex = 0; }
        el.setAttribute('aria-label', `Details for ${baseName(file.name)}`);
        el.title = 'Details';
        el.innerHTML = ICON_INFO;
        const open = event => { event.preventDefault(); event.stopPropagation(); showFileInfo(file, fileKindOf(file)); };
        el.addEventListener('click', open);
        el.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') open(event); });
        return el;
    }
    // --- Photo gallery viewer ---
    const pvStage = document.getElementById('pv-stage');
    const pvCounter = document.getElementById('photo-viewer-counter');
    const pvPrev = document.getElementById('pv-prev');
    const pvNext = document.getElementById('pv-next');
    const pvDownload = document.getElementById('pv-download');
    const pvZoom = document.getElementById('pv-zoom');
    const pvInfo = document.getElementById('pv-info');
    const pvSlideshow = document.getElementById('pv-slideshow');
    const pvFilmstrip = document.getElementById('pv-filmstrip');
    const PV_ICON_PLAY = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z"/></svg>';
    const PV_ICON_PAUSE = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4.5" height="14" rx="1.4"/><rect x="13.5" y="5" width="4.5" height="14" rx="1.4"/></svg>';
    const PV_MAX_SCALE = 6;
    const PV_DOUBLE_TAP_SCALE = 2.5;
    const PV_SLIDESHOW_MS = 3500;

    let photoList = [];
    let photoIndex = -1;
    let pvScale = 1, pvX = 0, pvY = 0;
    let pvDirection = 0;
    let pvSlideTimer = null;
    let pvTapTimer = null;
    const PV_GAP = 24;
    const pvPeekPrev = document.getElementById('pv-peek-prev');
    const pvPeekNext = document.getElementById('pv-peek-next');
    let pvAnimating = false;
    let pvLoadToken = 0;
    let pvRaf = 0;
    let pvZoomedState = false;
    let pvPeekHideTimer = null;

    function isPhotoViewerOpen() {
        return photoViewerOverlay.classList.contains('active');
    }

    // Zoom / pan helpers
    function pvApplyTransform(animate) {
        if (pvRaf) { cancelAnimationFrame(pvRaf); pvRaf = 0; }
        photoViewerImage.classList.toggle('pv-animate', !!animate);
        photoViewerImage.style.transform = (pvScale === 1 && pvX === 0 && pvY === 0)
            ? '' : `translate3d(${pvX}px, ${pvY}px, 0) scale(${pvScale})`;
        const zoomed = pvScale > 1;
        if (zoomed !== pvZoomedState) {
            pvZoomedState = zoomed;
            pvStage.classList.toggle('is-zoomed', zoomed);
            pvZoom.setAttribute('aria-pressed', String(zoomed));
        }
        pvSyncPeeks(animate);
    }
    // Batches pointer-move updates to one write per frame
    function pvSchedule() {
        if (pvRaf) return;
        pvRaf = requestAnimationFrame(() => { pvRaf = 0; pvApplyTransform(false); });
    }
    // The neighbouring photos follow the finger so swiping feels like a real carousel
    function pvSyncPeeks(animate) {
        const W = pvStage.clientWidth + PV_GAP;
        const show = pvScale === 1 && pvX !== 0;
        clearTimeout(pvPeekHideTimer);
        [pvPeekPrev, pvPeekNext].forEach(el => el.classList.toggle('pv-animate', !!animate));
        if (show) {
            pvPeekPrev.classList.add('show');
            pvPeekNext.classList.add('show');
            pvPeekPrev.style.transform = `translate3d(${pvX - W}px, 0, 0)`;
            pvPeekNext.style.transform = `translate3d(${pvX + W}px, 0, 0)`;
        } else if (pvPeekPrev.classList.contains('show')) {
            pvPeekPrev.style.transform = `translate3d(${-W}px, 0, 0)`;
            pvPeekNext.style.transform = `translate3d(${W}px, 0, 0)`;
            const hide = () => [pvPeekPrev, pvPeekNext].forEach(el => el.classList.remove('show', 'pv-animate'));
            if (animate) pvPeekHideTimer = setTimeout(hide, 300); else hide();
        }
    }
    function pvSetPeek(el, file) {
        if (!file) { el.removeAttribute('src'); return; }
        const url = mediaUrl(file);
        if (el.getAttribute('src') !== url) el.src = url;
    }
    function pvClampPan() {
        const maxX = Math.max(0, (photoViewerImage.offsetWidth * pvScale - pvStage.clientWidth) / 2);
        const maxY = Math.max(0, (photoViewerImage.offsetHeight * pvScale - pvStage.clientHeight) / 2);
        pvX = Math.min(maxX, Math.max(-maxX, pvX));
        pvY = Math.min(maxY, Math.max(-maxY, pvY));
    }
    function pvResetZoom(animate) {
        pvScale = 1; pvX = 0; pvY = 0;
        photoViewerOverlay.style.removeProperty('--pv-bg');
        pvApplyTransform(animate);
    }
    function pvZoomAt(newScale, clientX, clientY, animate) {
        const rect = pvStage.getBoundingClientRect();
        const px = clientX - (rect.left + rect.width / 2);
        const py = clientY - (rect.top + rect.height / 2);
        const s0 = pvScale;
        const s1 = Math.min(PV_MAX_SCALE, Math.max(1, newScale));
        pvX = px - (px - pvX) * (s1 / s0);
        pvY = py - (py - pvY) * (s1 / s0);
        pvScale = s1;
        if (s1 === 1) { pvX = 0; pvY = 0; } else { pvClampPan(); }
        if (animate) pvApplyTransform(true); else pvSchedule();
    }

    // Filmstrip
    let pvActiveThumb = null;
    function buildFilmstrip() {
        pvActiveThumb = null;
        pvFilmstrip.replaceChildren();
        pvFilmstrip.classList.toggle('is-single', photoList.length < 2);
        const frag = document.createDocumentFragment();
        photoList.forEach((file, index) => {
            const thumb = document.createElement('button');
            thumb.type = 'button';
            thumb.className = 'pv-thumb lazy-pending';
            thumb.dataset.index = index;
            thumb.setAttribute('aria-label', `Show ${baseName(file.name)}`);
            const img = document.createElement('img');
            img.alt = '';
            img.draggable = false;
            thumb.appendChild(img);
            photoLazy.observe(thumb, () => loadPhotoThumb(img, file));
            frag.appendChild(thumb);
        });
        pvFilmstrip.appendChild(frag);
    }
    pvFilmstrip.addEventListener('click', event => {
        const thumb = event.target.closest('.pv-thumb');
        if (!thumb) return;
        const index = Number(thumb.dataset.index);
        showPhoto(index, index > photoIndex ? 1 : -1);
    });
    function updateFilmstrip() {
        const thumb = pvFilmstrip.children[photoIndex] || null;
        if (pvActiveThumb && pvActiveThumb !== thumb) pvActiveThumb.classList.remove('active');
        pvActiveThumb = thumb;
        if (thumb) {
            thumb.classList.add('active');
            pvFilmstrip.scrollTo({
                left: thumb.offsetLeft - (pvFilmstrip.clientWidth - thumb.offsetWidth) / 2,
                behavior: 'smooth'
            });
        }
    }

    photoViewerImage.addEventListener('load', () => {
        photoViewerImage.classList.remove('is-loading');
        if (pvDirection) {
            photoViewerImage.classList.remove('pv-in-next', 'pv-in-prev');
            void photoViewerImage.offsetWidth; // restart the animation
            photoViewerImage.classList.add(pvDirection > 0 ? 'pv-in-next' : 'pv-in-prev');
        }
    });
    photoViewerImage.addEventListener('error', () => photoViewerImage.classList.remove('is-loading'));
    photoViewerImage.addEventListener('animationend', () => {
        photoViewerImage.classList.remove('pv-in-next', 'pv-in-prev');
    });

    function showPhoto(index, direction = 0, opts = {}) {
        if (index < 0 || index >= photoList.length) return;
        const file = photoList[index];
        photoIndex = index;
        pvDirection = direction;
        pvResetZoom(false);
        const token = ++pvLoadToken;
        photoViewerImage.alt = file.name;
        if (!opts.keepSrc) {
            const url = mediaUrl(file);
            // keep the previous photo on screen until the new one is decoded (no blank flash)
            if (!photoViewerImage.getAttribute('src')) photoViewerImage.classList.add('is-loading');
            const tmp = new Image();
            tmp.decoding = 'async';
            tmp.src = url;
            (tmp.decode ? tmp.decode() : Promise.resolve()).catch(() => {}).then(() => {
                if (token === pvLoadToken) photoViewerImage.src = url;
            });
        }
        photoViewerTitle.textContent = baseName(file.name);
        pvCounter.textContent = `${index + 1} / ${photoList.length}`;
        pvDownload.href = file.downloadUrl || mediaUrl(file);
        pvDownload.setAttribute('download', baseName(file.name));
        pvPrev.disabled = index === 0;
        pvNext.disabled = index === photoList.length - 1;
        updateFilmstrip();
        pvSetPeek(pvPeekPrev, photoList[index - 1]);
        pvSetPeek(pvPeekNext, photoList[index + 1]);
        [index - 2, index + 2].forEach(i => { if (photoList[i]) { const im = new Image(); im.decoding = 'async'; im.src = mediaUrl(photoList[i]); } });
        if (pvSlideTimer) pvStartSlideshow(); // restart the timer after any change
    }

    // Swap the main image to the new photo without any visible flash, then recentre it
    async function pvCommit(target) {
        pvDirection = 0;
        pvLoadToken++;
        photoViewerImage.classList.remove('pv-animate', 'is-loading');
        photoViewerImage.src = mediaUrl(photoList[target]);
        try { if (photoViewerImage.decode) await photoViewerImage.decode(); } catch (_) {}
        showPhoto(target, 0, { keepSrc: true });
    }
    async function pvSlide(step) {
        const target = photoIndex + step;
        if (target < 0 || target >= photoList.length) { pvResetZoom(true); return; }
        if (pvAnimating) return;
        pvAnimating = true;
        if (pvScale !== 1) pvResetZoom(false);
        pvApplyTransform(false);                    // flush any pending drag frame
        pvPeekPrev.classList.add('show');
        pvPeekNext.classList.add('show');
        if (pvX === 0) {                            // started from a button / key: park peeks beside the photo
            const W0 = pvStage.clientWidth + PV_GAP;
            pvPeekPrev.style.transform = `translate3d(${-W0}px, 0, 0)`;
            pvPeekNext.style.transform = `translate3d(${W0}px, 0, 0)`;
        }
        void pvStage.offsetWidth;                   // commit start positions before animating
        const W = pvStage.clientWidth + PV_GAP;
        [photoViewerImage, pvPeekPrev, pvPeekNext].forEach(el => el.classList.add('pv-animate'));
        photoViewerImage.style.transform = `translate3d(${-step * W}px, 0, 0)`;
        (step > 0 ? pvPeekNext : pvPeekPrev).style.transform = 'translate3d(0, 0, 0)';
        (step > 0 ? pvPeekPrev : pvPeekNext).style.transform = `translate3d(${-step * 2 * W}px, 0, 0)`;
        await new Promise(resolve => setTimeout(resolve, 290));
        if (!isPhotoViewerOpen()) { pvAnimating = false; return; }
        await pvCommit(target);
        pvAnimating = false;
    }

    function pvNavigate(step) { pvSlide(step); }

    // Slideshow
    function pvStartSlideshow() {
        clearInterval(pvSlideTimer);
        pvSlideTimer = setInterval(() => {
            if (photoList.length < 2) return pvStopSlideshow();
            showPhoto((photoIndex + 1) % photoList.length, 1);
        }, PV_SLIDESHOW_MS);
        pvSlideshow.innerHTML = PV_ICON_PAUSE;
        pvSlideshow.setAttribute('aria-pressed', 'true');
        pvSlideshow.setAttribute('aria-label', 'Pause slideshow');
    }
    function pvStopSlideshow() {
        clearInterval(pvSlideTimer);
        pvSlideTimer = null;
        pvSlideshow.innerHTML = PV_ICON_PLAY;
        pvSlideshow.setAttribute('aria-pressed', 'false');
        pvSlideshow.setAttribute('aria-label', 'Start slideshow');
    }

    function openPhoto(file) {
        const index = photoList.findIndex(photo => photo.name === file.name);
        if (index < 0) return;
        pvStopSlideshow();
        buildFilmstrip();
        photoViewerOverlay.classList.remove('ui-hidden');
        photoViewerOverlay.classList.add('active');
        photoViewerOverlay.setAttribute('aria-hidden', 'false');
        document.body.classList.add('photo-viewer-open');
        history.pushState({ gallery: true }, '');
        showPhoto(index);
    }
    function closePhoto(fromHistory) {
        const wasOpen = isPhotoViewerOpen();
        clearTimeout(pvTapTimer);
        pvStopSlideshow();
        photoViewerOverlay.classList.remove('active', 'ui-hidden');
        photoViewerOverlay.setAttribute('aria-hidden', 'true');
        photoViewerImage.removeAttribute('src');
        pvPeekPrev.removeAttribute('src'); pvPeekNext.removeAttribute('src');
        pvAnimating = false; pvLoadToken++;
        pvResetZoom(false);
        if (fsElement() === photoViewerOverlay) { try { fsExit(); } catch (_) {} }
        photoViewerOverlay.classList.remove('pseudo-fs');
        pvUpdateFsUI();
        document.body.classList.remove('photo-viewer-open');
        // Drop the history entry added on open so the back button keeps working normally
        if (wasOpen && fromHistory !== true && history.state && history.state.gallery) history.back();
    }
    window.addEventListener('popstate', () => {
        if (isPhotoViewerOpen()) closePhoto(true);
    });

    photoViewerClose.addEventListener('click', () => closePhoto());
    photoViewerOverlay.addEventListener('click', event => {
        if (event.target === photoViewerOverlay) closePhoto();
    });
    pvPrev.addEventListener('click', () => pvNavigate(-1));
    pvNext.addEventListener('click', () => pvNavigate(1));
    pvSlideshow.addEventListener('click', () => { if (pvSlideTimer) pvStopSlideshow(); else pvStartSlideshow(); });
    pvInfo.addEventListener('click', () => { const f = photoList[photoIndex]; if (f) showFileInfo(f, 'image'); });
    pvZoom.addEventListener('click', () => {
        const rect = pvStage.getBoundingClientRect();
        pvZoomAt(pvScale > 1 ? 1 : PV_DOUBLE_TAP_SCALE, rect.left + rect.width / 2, rect.top + rect.height / 2, true);
    });
    // --- Fullscreen helpers (standard + webkit prefix) ---
    const FS_ICON_IN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V5a1 1 0 0 1 1-1h4M20 9V5a1 1 0 0 0-1-1h-4M4 15v4a1 1 0 0 0 1 1h4M20 15v4a1 1 0 0 1-1 1h-4"/></svg>';
    const FS_ICON_OUT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4v4a1 1 0 0 1-1 1H4M15 4v4a1 1 0 0 0 1 1h4M9 20v-4a1 1 0 0 0-1-1H4M15 20v-4a1 1 0 0 1 1-1h4"/></svg>';
    const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;
    const fsSupported = el => !!(el.requestFullscreen || el.webkitRequestFullscreen);
    async function fsRequest(el) {
        if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
        else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
        else throw new Error('unsupported');
    }
    async function fsExit() {
        if (document.exitFullscreen && document.fullscreenElement) await document.exitFullscreen();
        else if (document.webkitExitFullscreen && document.webkitFullscreenElement) document.webkitExitFullscreen();
    }

    // Photo viewer fullscreen
    const pvFullscreen = document.getElementById('pv-fullscreen');
    const pvIsFs = () => fsElement() === photoViewerOverlay || photoViewerOverlay.classList.contains('pseudo-fs');
    function pvUpdateFsUI() {
        const on = pvIsFs();
        photoViewerOverlay.classList.toggle('is-fs', on);
        pvFullscreen.innerHTML = on ? FS_ICON_OUT : FS_ICON_IN;
        pvFullscreen.setAttribute('aria-pressed', String(on));
        pvFullscreen.setAttribute('aria-label', on ? 'Exit fullscreen' : 'Enter fullscreen');
        document.body.classList.toggle('pv-pseudo-fs', photoViewerOverlay.classList.contains('pseudo-fs'));
        pvSyncPeeks(false);
    }
    async function pvEnterFs() {
        if (pvIsFs()) return;
        try { await fsRequest(photoViewerOverlay); }
        catch (_) { photoViewerOverlay.classList.add('pseudo-fs'); }
        pvUpdateFsUI();
    }
    async function pvExitFs() {
        try { await fsExit(); } catch (_) {}
        photoViewerOverlay.classList.remove('pseudo-fs');
        pvUpdateFsUI();
    }
    pvFullscreen.addEventListener('click', () => (pvIsFs() ? pvExitFs() : pvEnterFs()));
    pvUpdateFsUI();

    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            if (photoViewerOverlay.classList.contains('pseudo-fs')) { pvExitFs(); return; }
            if (isPhotoViewerOpen() && !fsElement()) closePhoto();
        }
        if (!isPhotoViewerOpen()) return;
        if ((event.key === 'f' || event.key === 'F') && !event.ctrlKey && !event.metaKey && !event.altKey) { pvIsFs() ? pvExitFs() : pvEnterFs(); return; }
        if (event.key === 'ArrowRight') pvNavigate(1);
        else if (event.key === 'ArrowLeft') pvNavigate(-1);
    });

    // Gestures: swipe, pinch, double-tap, drag-to-pan, swipe-down-to-close, wheel zoom
    const pvPointers = new Map();
    let pvDrag = null;
    let pvPinch = null;
    let pvLastTap = { t: 0, x: 0, y: 0 };

    function pvPointerDistance() {
        const [a, b] = [...pvPointers.values()];
        return Math.hypot(a.x - b.x, a.y - b.y);
    }
    function pvPointerMid() {
        const [a, b] = [...pvPointers.values()];
        return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }

    pvStage.addEventListener('pointerdown', event => {
        if (pvAnimating || event.target.closest('button')) return;
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        pvStage.setPointerCapture(event.pointerId);
        pvPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        photoViewerImage.classList.remove('pv-animate');
        if (pvPointers.size === 2) {
            pvPinch = { dist: pvPointerDistance() || 1 };
            pvDrag = null;
        } else if (pvPointers.size === 1) {
            pvDrag = {
                x: event.clientX, y: event.clientY, ox: pvX, oy: pvY,
                moved: false, axis: null, onImage: event.target === photoViewerImage,
                lx: event.clientX, lt: performance.now(), vx: 0
            };
        }
    });

    pvStage.addEventListener('pointermove', event => {
        if (!pvPointers.has(event.pointerId)) return;
        pvPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (pvPinch && pvPointers.size === 2) {
            const mid = pvPointerMid();
            const ratio = pvPointerDistance() / pvPinch.dist;
            pvPinch.dist = pvPointerDistance() || pvPinch.dist;
            pvZoomAt(pvScale * ratio, mid.x, mid.y, false);
            return;
        }
        if (!pvDrag) return;
        const dx = event.clientX - pvDrag.x;
        const dy = event.clientY - pvDrag.y;
        if (Math.hypot(dx, dy) > 6) pvDrag.moved = true;
        if (pvScale > 1) {
            pvX = pvDrag.ox + dx;
            pvY = pvDrag.oy + dy;
            pvClampPan();
            pvSchedule();
        } else if (pvDrag.moved) {
            if (!pvDrag.axis) pvDrag.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
            if (pvDrag.axis === 'x') {
                const atEdge = (dx > 0 && photoIndex === 0) || (dx < 0 && photoIndex === photoList.length - 1);
                pvX = atEdge ? dx * 0.3 : dx;      // rubber-band at the first / last photo
                pvY = 0;
                const now = performance.now();
                pvDrag.vx = (event.clientX - pvDrag.lx) / Math.max(1, now - pvDrag.lt);
                pvDrag.lx = event.clientX; pvDrag.lt = now;
            } else { pvX = 0; pvY = Math.max(0, dy); }
            photoViewerOverlay.style.setProperty('--pv-bg', pvDrag.axis === 'y' ? String(Math.max(.2, .96 - pvY / 450)) : '.96');
            pvSchedule();
        }
    });

    function pvPointerEnd(event) {
        if (!pvPointers.has(event.pointerId)) return;
        pvPointers.delete(event.pointerId);

        if (pvPinch) {
            if (pvPointers.size < 2) {
                pvPinch = null;
                if (pvScale < 1.05) pvResetZoom(true);
                const rest = [...pvPointers.values()][0];
                pvDrag = rest ? { x: rest.x, y: rest.y, ox: pvX, oy: pvY, moved: true, axis: null, onImage: true } : null;
            }
            return;
        }

        const drag = pvDrag;
        pvDrag = null;
        if (!drag || event.type === 'pointercancel') {
            if (pvScale === 1) pvResetZoom(true);
            return;
        }
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;

        if (!drag.moved) {
            const now = Date.now();
            const near = Math.hypot(event.clientX - pvLastTap.x, event.clientY - pvLastTap.y) < 30;
            if (drag.onImage && now - pvLastTap.t < 300 && near) {
                clearTimeout(pvTapTimer);
                pvLastTap.t = 0;
                pvZoomAt(pvScale > 1 ? 1 : PV_DOUBLE_TAP_SCALE, event.clientX, event.clientY, true);
            } else {
                pvLastTap = { t: now, x: event.clientX, y: event.clientY };
                if (drag.onImage) {
                    // Single tap on the photo: show / hide the controls (after the double-tap window)
                    clearTimeout(pvTapTimer);
                    pvTapTimer = setTimeout(() => photoViewerOverlay.classList.toggle('ui-hidden'), 280);
                } else if (photoViewerOverlay.classList.contains('ui-hidden')) {
                    photoViewerOverlay.classList.remove('ui-hidden');
                } else if (pvScale === 1) {
                    closePhoto(); // tap on the empty backdrop
                }
            }
            return;
        }
        if (pvScale > 1) return;
        const flick = Math.abs(drag.vx || 0) > 0.45 && Math.abs(dx) > 24;
        if (drag.axis === 'x' && (Math.abs(dx) > 60 || flick)) pvNavigate(dx < 0 ? 1 : -1);
        else if (drag.axis === 'y' && dy > 110) closePhoto();
        else pvResetZoom(true);
    }
    pvStage.addEventListener('pointerup', pvPointerEnd);
    pvStage.addEventListener('pointercancel', pvPointerEnd);

    pvStage.addEventListener('wheel', event => {
        event.preventDefault();
        pvZoomAt(pvScale * Math.exp(-event.deltaY * 0.0015), event.clientX, event.clientY, false);
    }, { passive: false });

    function checkMark() {
        const el = document.createElement('span');
        el.className = 'photo-check';
        el.setAttribute('aria-hidden', 'true');
        el.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
        return el;
    }
    // ---- Multi-select for the Stream tabs (photos, videos, music) ----
    const STREAM_SELECT = {
        photo: { id: 'photo-section', files: () => photoList },
        video: { id: 'video-section', files: () => sortedVideos() },
        music: { id: 'music-section', files: () => musicQueue }
    };
    const SELECTABLE_CARDS = [[photoGrid, '.photo-card'], [videoGrid, '.video-card'], [musicList, '.music-card']];

    // Deselecting the last item ends select mode (Files and Stream tabs)
    function exitSelectIfEmpty() {
        if (selected.size) return;
        if (streamSelect) setStreamSelect(null);
        if (selectMode) setSelectMode(false);
    }
    function toggleSelected(file, card, forceOn) {
        const on = forceOn === true ? true : !selected.has(file.name);
        if (on) selected.add(file.name); else selected.delete(file.name);
        card.classList.toggle('is-selected', on);
        syncSelectionUI();
        if (!on) exitSelectIfEmpty();
    }
    function syncStreamCards() {
        for (const [grid, sel] of SELECTABLE_CARDS) {
            grid.querySelectorAll(sel).forEach(card => card.classList.toggle('is-selected', selected.has(card.dataset.fileName)));
        }
    }
    function setStreamSelect(key) {
        if (key === streamSelect) return;
        streamSelect = key;
        if (key && selectMode) setSelectMode(false);
        selected.clear();
        for (const [k, cfg] of Object.entries(STREAM_SELECT)) {
            const on = k === key;
            document.getElementById(cfg.id).classList.toggle('select-mode', on);
        }
        syncStreamCards();
        syncRowSelection();
        syncSelectionUI();
    }
    // Long-press (or Ctrl/Shift-click) starts selecting; while selecting, a tap toggles instead of opening.
    function bindSelectable(container, cardSel, key) {
        let pressTimer = null, longPressed = false, touchLike = false, px = 0, py = 0;
        const cancelPress = () => { clearTimeout(pressTimer); pressTimer = null; };
        const hit = el => {
            const card = el.closest && el.closest(cardSel);
            const file = card && fileMap.get(card.dataset.fileName);
            return file ? { card, file } : null;
        };
        const begin = h => {
            if (streamSelect !== key) setStreamSelect(key);
            toggleSelected(h.file, h.card, true);
        };
        container.addEventListener('pointerdown', e => {
            touchLike = e.pointerType === 'touch' || e.pointerType === 'pen';
            const h = hit(e.target);
            if (!h || e.target.closest('.info-btn')) return;
            longPressed = false; px = e.clientX; py = e.clientY; cancelPress();
            pressTimer = setTimeout(() => {
                longPressed = true;
                if (navigator.vibrate) { try { navigator.vibrate(12); } catch (_) {} }
                begin(h);
            }, 480);
        });
        container.addEventListener('pointermove', e => { if (pressTimer && Math.hypot(e.clientX - px, e.clientY - py) > 10) cancelPress(); });
        ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => container.addEventListener(t, cancelPress));
        window.addEventListener('scroll', cancelPress, { passive: true });
        container.addEventListener('contextmenu', e => { if (touchLike && hit(e.target)) e.preventDefault(); });
        // Capture phase: runs before the section's own "open" handler and can swallow the click
        container.addEventListener('click', e => {
            if (e.target.closest('.info-btn')) return;
            const h = hit(e.target);
            if (!h) return;
            if (longPressed) { longPressed = false; e.preventDefault(); e.stopImmediatePropagation(); return; }
            if (streamSelect === key) { e.preventDefault(); e.stopImmediatePropagation(); toggleSelected(h.file, h.card); }
            else if (e.shiftKey || e.ctrlKey || e.metaKey) { e.preventDefault(); e.stopImmediatePropagation(); begin(h); }
        }, true);
    }
    bindSelectable(photoGrid, '.photo-card', 'photo');
    bindSelectable(videoGrid, '.video-card', 'video');
    bindSelectable(musicList, '.music-card', 'music');

    // Keeps an open gallery in sync after uploads / deletions
    function syncPhotoViewer() {
        if (!isPhotoViewerOpen()) return;
        const current = photoList.findIndex(file => file.name === photoViewerImage.alt);
        if (current < 0) closePhoto();
        else { buildFilmstrip(); showPhoto(current, 0, { keepSrc: true }); }
    }

    function buildPhotoCard(file) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'photo-card lazy-pending';
        card.dataset.fileName = file.name;
        card.setAttribute('aria-label', `Open ${baseName(file.name)}`);
        const img = document.createElement('img');
        img.alt = baseName(file.name);
        photoLazy.observe(card, () => loadPhotoThumb(img, file));
        img.onerror = () => {
            img.style.display = 'none';
            card.classList.add('thumbnail-fallback');
            card.textContent = '▧';
        };
        const caption = document.createElement('span');
        caption.className = 'photo-caption';
        caption.textContent = baseName(file.name);
        card.append(img, caption, checkMark());
        if (selected.has(file.name)) card.classList.add('is-selected');
        return card;
    }
    const photoChunks = createChunkedList(photoGrid, buildPhotoCard, { chunk: 60 });
    function drawPhotoGrid(keepDepth) {
        noPhotosMessage.style.display = photoList.length ? 'none' : 'block';
        photoChunks.set(photoList, keepDepth);
    }

    photoGrid.addEventListener('click', e => {
        const card = e.target.closest('.photo-card');
        const file = card && fileMap.get(card.dataset.fileName);
        if (file) openPhoto(file);
    });

    // --- Track tags & cover art (read straight from the audio file) ---
    const trackMeta = new Map();      // file.name -> { title, artist, album, embedded }
    const metaQueue = [];
    const metaSeen = new Set();
    let metaActive = 0;
    const COVER_NAME = /^(cover|folder|front|album|albumart|artwork|thumb)/i;

    const u32 = (b, i) => b[i] * 16777216 + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
    const u32le = (b, i) => b[i] + (b[i + 1] << 8) + (b[i + 2] << 16) + b[i + 3] * 16777216;
    const synchsafe = (b, i) => ((b[i] & 0x7f) << 21) | ((b[i + 1] & 0x7f) << 14) | ((b[i + 2] & 0x7f) << 7) | (b[i + 3] & 0x7f);
    const ascii = (b, from, to) => String.fromCharCode(...b.subarray(from, to));

    function decodeText(bytes, enc) {
        let label = enc === 3 ? 'utf-8' : enc === 2 ? 'utf-16be' : enc === 1 ? 'utf-16le' : 'iso-8859-1';
        if (enc === 1 && bytes.length >= 2) {
            if (bytes[0] === 0xFE && bytes[1] === 0xFF) { label = 'utf-16be'; bytes = bytes.subarray(2); }
            else if (bytes[0] === 0xFF && bytes[1] === 0xFE) bytes = bytes.subarray(2);
        }
        try { return new TextDecoder(label).decode(bytes).split('\0')[0].trim(); } catch (_) { return ''; }
    }

    function sniffMime(data, fallback) {
        if (data[0] === 0xFF && data[1] === 0xD8) return 'image/jpeg';
        if (data[0] === 0x89 && data[1] === 0x50) return 'image/png';
        if (data[0] === 0x47 && data[1] === 0x49) return 'image/gif';
        if (data[0] === 0x52 && data[1] === 0x49) return 'image/webp';
        return fallback || 'image/jpeg';
    }

    // Fetches only the bytes asked for (HTTP Range) and stops reading as soon as it has them.
    async function readRange(url, start, length) {
        const ctrl = new AbortController();
        try {
            const res = await fetch(url, { headers: { Range: `bytes=${start}-${start + length - 1}` }, signal: ctrl.signal });
            if (!res.ok) return null;
            if (res.status !== 206 && start > 0) { ctrl.abort(); return null; }
            const reader = res.body.getReader();
            const out = new Uint8Array(length);
            let got = 0;
            while (got < length) {
                const { done, value } = await reader.read();
                if (done) break;
                const take = Math.min(value.length, length - got);
                out.set(value.subarray(0, take), got);
                got += take;
            }
            ctrl.abort();
            return out.subarray(0, got);
        } catch (_) { return null; }
    }

    function parseApic(body, v22) {
        const enc = body[0];
        let p = 1, mime;
        if (v22) { mime = 'image/' + ascii(body, 1, 4).toLowerCase().replace('jpg', 'jpeg'); p = 4; }
        else { let e = p; while (e < body.length && body[e] !== 0) e++; mime = ascii(body, p, e).toLowerCase(); p = e + 1; }
        const type = body[p++];
        if (enc === 1 || enc === 2) { while (p + 1 < body.length && !(body[p] === 0 && body[p + 1] === 0)) p += 2; p += 2; }
        else { while (p < body.length && body[p] !== 0) p++; p++; }
        const data = body.subarray(p);
        return { type, data, mime: sniffMime(data, mime.includes('/') ? mime : '') };
    }

    async function readID3(url, head) {
        const ver = head[3];
        const size = synchsafe(head, 6);
        const tag = await readRange(url, 10, Math.min(size, 8 * 1024 * 1024));
        if (!tag) return null;
        let pos = 0;
        if (head[5] & 0x40) pos += ver === 4 ? synchsafe(tag, 0) : u32(tag, 0) + 4;
        const idLen = ver === 2 ? 3 : 4, hdrLen = ver === 2 ? 6 : 10;
        const meta = {}; const pics = [];
        while (pos + hdrLen <= tag.length && tag[pos] !== 0) {
            const id = ascii(tag, pos, pos + idLen);
            const fsize = ver === 2 ? (tag[pos + 3] << 16) | (tag[pos + 4] << 8) | tag[pos + 5]
                : ver === 4 ? synchsafe(tag, pos + 4) : u32(tag, pos + 4);
            const start = pos + hdrLen, end = start + fsize;
            if (fsize <= 0 || end > tag.length) break;
            const body = tag.subarray(start, end);
            if (id === 'TIT2' || id === 'TT2') meta.title = decodeText(body.subarray(1), body[0]);
            else if (id === 'TPE1' || id === 'TP1') meta.artist = decodeText(body.subarray(1), body[0]);
            else if (id === 'TALB' || id === 'TAL') meta.album = decodeText(body.subarray(1), body[0]);
            else if (id === 'APIC' || id === 'PIC') pics.push(parseApic(body, ver === 2));
            pos = end;
        }
        meta.cover = pics.find(pic => pic.type === 3) || pics[0] || null;
        return meta;
    }

    async function readFlac(url) {
        const meta = {};
        let pos = 4;
        for (let i = 0; i < 24; i++) {
            const h = await readRange(url, pos, 4);
            if (!h || h.length < 4) break;
            const last = h[0] & 0x80, type = h[0] & 0x7f, len = (h[1] << 16) | (h[2] << 8) | h[3];
            if (type === 6 && len < 8 * 1024 * 1024) {
                const b = await readRange(url, pos + 4, len);
                if (b && b.length === len) {
                    let p = 4;
                    const mimeLen = u32(b, p); p += 4;
                    const mime = ascii(b, p, p + mimeLen); p += mimeLen;
                    const descLen = u32(b, p); p += 4 + descLen + 16;
                    const dataLen = u32(b, p); p += 4;
                    const data = b.subarray(p, p + dataLen);
                    if (data.length && (!meta.cover || u32(b, 0) === 3)) meta.cover = { data, mime: sniffMime(data, mime) };
                }
            } else if (type === 4 && len < 1024 * 1024) {
                const b = await readRange(url, pos + 4, len);
                if (b) {
                    let p = 4 + u32le(b, 0);
                    const count = u32le(b, p); p += 4;
                    for (let c = 0; c < count && p + 4 <= b.length; c++) {
                        const l = u32le(b, p); p += 4;
                        const text = new TextDecoder('utf-8').decode(b.subarray(p, p + l)); p += l;
                        const eq = text.indexOf('=');
                        if (eq < 0) continue;
                        const key = text.slice(0, eq).toUpperCase(), value = text.slice(eq + 1).trim();
                        if (key === 'TITLE') meta.title = value;
                        else if (key === 'ARTIST') meta.artist = value;
                        else if (key === 'ALBUM') meta.album = value;
                    }
                }
            }
            if (last) break;
            pos += 4 + len;
        }
        return meta;
    }

    function* mp4Atoms(buf, start, end) {
        let p = start;
        while (p + 8 <= end) {
            const size = u32(buf, p);
            if (size < 8) return;
            yield { type: ascii(buf, p + 4, p + 8), start: p + 8, end: Math.min(p + size, end) };
            p += size;
        }
    }
    function mp4Find(buf, parent, type) {
        for (const atom of mp4Atoms(buf, parent.start, parent.end)) if (atom.type === type) return atom;
        return null;
    }
    function parseMoov(buf) {
        const meta = {};
        const udta = mp4Find(buf, { start: 0, end: buf.length }, 'udta');
        const box = udta && mp4Find(buf, udta, 'meta');
        const ilst = box && mp4Find(buf, { start: box.start + 4, end: box.end }, 'ilst');
        if (!ilst) return meta;
        for (const item of mp4Atoms(buf, ilst.start, ilst.end)) {
            const data = mp4Find(buf, item, 'data');
            if (!data) continue;
            const payload = buf.subarray(data.start + 8, data.end);
            if (item.type === '\u00A9nam') meta.title = new TextDecoder().decode(payload).trim();
            else if (item.type === '\u00A9ART') meta.artist = new TextDecoder().decode(payload).trim();
            else if (item.type === '\u00A9alb') meta.album = new TextDecoder().decode(payload).trim();
            else if (item.type === 'covr' && payload.length) meta.cover = { data: payload, mime: sniffMime(payload) };
        }
        return meta;
    }
    async function readMp4(url) {
        let pos = 0;
        for (let hop = 0; hop < 12; hop++) {
            const h = await readRange(url, pos, 16);
            if (!h || h.length < 8) return null;
            let size = u32(h, 0), hdr = 8;
            const type = ascii(h, 4, 8);
            if (size === 1 && h.length >= 16) { size = u32(h, 8) * 4294967296 + u32(h, 12); hdr = 16; }
            if (size < hdr) return null;
            if (type === 'moov') {
                if (size > 24 * 1024 * 1024) return null;
                const body = await readRange(url, pos + hdr, size - hdr);
                return body ? parseMoov(body) : null;
            }
            pos += size;
        }
        return null;
    }

    async function readTrackTags(file) {
        const url = mediaUrl(file);
        const head = await readRange(url, 0, 12);
        if (!head || head.length < 8) return null;
        if (ascii(head, 0, 3) === 'ID3') return readID3(url, head);
        if (ascii(head, 0, 4) === 'fLaC') return readFlac(url);
        if (ascii(head, 4, 8) === 'ftyp') return readMp4(url);
        return null;
    }

    function folderCover(file) { return folderCovers.get(dirName(file.name)) || null; }
    function trackInfo(file) { return (file && trackMeta.get(file.name)) || {}; }
    function trackTitle(file) { return trackInfo(file).title || prettyName(file); }
    function trackArtist(file) { return trackInfo(file).artist || ''; }
    function trackCover(file) {
        const info = trackInfo(file);
        return info.coverUrl || folderCover(file) || null;
    }

    function paintCover(el, url) {
        if (!el) return;
        const layer = el.querySelector('.cover-img');
        if (!layer) return;
        if (url) {
            if (layer.dataset.src !== url) { layer.style.backgroundImage = `url("${url}")`; layer.dataset.src = url; }
            el.classList.add('has-cover');
        } else {
            layer.style.backgroundImage = '';
            delete layer.dataset.src;
            el.classList.remove('has-cover');
        }
    }

    async function loadTrackMeta(file) {
        const key = 'm|' + fileKey(file);
        let info;
        const saved = await persist.get(key);
        if (saved && typeof saved === 'object') {
            info = { title: saved.title || '', artist: saved.artist || '', album: saved.album || '',
                coverUrl: saved.cover instanceof Blob ? URL.createObjectURL(saved.cover) : null };
        } else {
            let tags = null;
            try { tags = await readTrackTags(file); } catch (_) { tags = null; }
            const cover = tags?.cover?.data?.length ? new Blob([tags.cover.data], { type: tags.cover.mime }) : null;
            info = { title: tags?.title || '', artist: tags?.artist || '', album: tags?.album || '',
                coverUrl: cover ? URL.createObjectURL(cover) : null };
            if (tags) persist.set(key, { title: info.title, artist: info.artist, album: info.album, cover });
        }
        trackMeta.set(file.name, info);
        refreshTrackCard(file);
        if (musicHasTrack && file.name === musicCurrentName) { updateTrackUI(); setMediaSession(file); }
    }
    function pumpMeta() {
        while (metaActive < 3 && metaQueue.length) {
            const file = metaQueue.shift();
            metaActive++;
            loadTrackMeta(file).finally(() => { metaActive--; pumpMeta(); });
        }
    }
    function requestTrackMeta(file) {
        if (metaSeen.has(file.name)) return;
        metaSeen.add(file.name);
        metaQueue.push(file);
        pumpMeta();
    }
    function refreshTrackCard(file) {
        const card = musicCards.get(file.name);
        if (!card) return;
        card.querySelector('.music-name').textContent = trackTitle(file);
        card.querySelector('.music-meta').textContent = [trackArtist(file), file.formattedSize || formatBytes(file.size)].filter(Boolean).join(' · ');
        paintCover(card.querySelector('.music-artwork'), trackCover(file));
    }

    // --- Music player ---
    const musicAudio = new Audio();
    musicAudio.preload = 'none';
    const musicOverlay = document.getElementById('music-player-overlay');
    const mpMinimize = document.getElementById('mp-minimize');
    const mpClose = document.getElementById('mp-close');
    const mpTitle = document.getElementById('mp-title');
    const mpSubtitle = document.getElementById('mp-subtitle');
    const mpSeek = document.getElementById('mp-seek');
    const mpCurrent = document.getElementById('mp-current');
    const mpDuration = document.getElementById('mp-duration');
    const mpShuffle = document.getElementById('mp-shuffle');
    const mpPrev = document.getElementById('mp-prev');
    const mpToggle = document.getElementById('mp-toggle');
    const mpNext = document.getElementById('mp-next');
    const mpRepeat = document.getElementById('mp-repeat');
    const miniPlayer = document.getElementById('mini-player');
    const miniOpen = document.getElementById('mini-open');
    const miniTitle = document.getElementById('mini-title');
    const miniSub = document.getElementById('mini-sub');
    const miniToggle = document.getElementById('mini-toggle');
    const miniClose = document.getElementById('mini-close');
    const miniFill = document.getElementById('mini-progress-fill');
    const musicShuffleAll = document.getElementById('music-shuffle-all');

    const ICON_PLAY = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z"/></svg>';
    const ICON_PAUSE = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4.5" height="14" rx="1.4"/><rect x="13.5" y="5" width="4.5" height="14" rx="1.4"/></svg>';

    let musicQueue = [];
    let musicIndex = -1;
    let musicCurrentName = null;
    let musicHasTrack = false;
    let musicShuffle = false;
    let musicRepeat = 'off'; // 'off' | 'all' | 'one'
    let musicSeeking = false;
    const musicCards = new Map();            // file.name -> rendered card
    let markedActive = null, markedPlaying = null;
    // touches only the previous and the current card instead of sweeping the whole list
    function markMusicCards() {
        const cur = musicHasTrack ? (musicCards.get(musicCurrentName) || null) : null;
        if (markedActive && markedActive !== cur) markedActive.classList.remove('is-active');
        if (cur) cur.classList.add('is-active');
        markedActive = cur;
        const playing = isMusicPlaying() ? cur : null;
        if (markedPlaying && markedPlaying !== playing) markedPlaying.classList.remove('is-playing');
        if (playing) playing.classList.add('is-playing');
        markedPlaying = playing;
    }

    function formatTime(seconds) {
        if (!isFinite(seconds) || seconds < 0) seconds = 0;
        const h = Math.floor(seconds / 3600);
        const m = Math.floor((seconds % 3600) / 60);
        const sec = Math.floor(seconds % 60);
        const ss = String(sec).padStart(2, '0');
        return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
    }

    function isMusicPlaying() {
        return musicHasTrack && !musicAudio.paused && !musicAudio.ended;
    }

    function isMusicOverlayOpen() {
        return musicOverlay.classList.contains('active');
    }

    function updateMiniVisibility() {
        const show = musicHasTrack && !isMusicOverlayOpen();
        miniPlayer.hidden = !show;
        document.body.classList.toggle('has-mini-player', show);
    }

    function updateTrackUI() {
        const file = musicQueue[musicIndex];
        const active = musicHasTrack && file;
        const size = file ? (file.formattedSize || formatBytes(file.size)) : '';
        const artist = active ? trackArtist(file) : '';
        const title = active ? trackTitle(file) : '';
        mpTitle.textContent = title || 'Nothing playing';
        miniTitle.textContent = title;
        const position = musicIndex >= 0 ? `${musicIndex + 1} of ${musicQueue.length}` : '';
        mpSubtitle.textContent = [artist || size, position].filter(Boolean).join(' · ');
        miniSub.textContent = artist || size;
        if (active && !metaSeen.has(file.name)) requestTrackMeta(file);
        const cover = active ? trackCover(file) : null;
        paintCover(musicOverlay.querySelector('.mp-art'), cover);
        paintCover(miniPlayer.querySelector('.mini-art'), cover);
        musicOverlay.style.setProperty('--cover', cover ? `url("${cover}")` : 'none');
        markMusicCards();
        updateMiniVisibility();
    }

    function updatePlayState() {
        const playing = isMusicPlaying();
        musicOverlay.classList.toggle('is-playing', playing);
        miniPlayer.classList.toggle('is-playing', playing);
        mpToggle.innerHTML = playing ? ICON_PAUSE : ICON_PLAY;
        miniToggle.innerHTML = playing ? ICON_PAUSE : ICON_PLAY;
        const label = playing ? 'Pause' : 'Play';
        mpToggle.setAttribute('aria-label', label);
        miniToggle.setAttribute('aria-label', label);
        markMusicCards();
        if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
    }

    function updateProgress() {
        const duration = musicAudio.duration;
        const hasDuration = isFinite(duration) && duration > 0;
        const ratio = hasDuration ? Math.min(1, musicAudio.currentTime / duration) : 0;
        mpDuration.textContent = hasDuration ? formatTime(duration) : '0:00';
        mpSeek.disabled = !hasDuration;
        miniFill.style.width = `${(ratio * 100).toFixed(2)}%`;
        if (musicSeeking) return;
        mpCurrent.textContent = formatTime(musicAudio.currentTime);
        mpSeek.value = String(Math.round(ratio * 1000));
        mpSeek.style.setProperty('--p', `${(ratio * 100).toFixed(2)}%`);
    }

    function setMediaSession(file) {
        if (!('mediaSession' in navigator)) return;
        try {
            const cover = trackCover(file);
            navigator.mediaSession.metadata = new MediaMetadata({
                title: trackTitle(file),
                artist: trackArtist(file) || 'spotcast',
                album: trackInfo(file).album || '',
                artwork: cover ? [{ src: absoluteUrl(cover), sizes: '512x512' }] : []
            });
        } catch (_) { /* metadata is optional */ }
    }
    if ('mediaSession' in navigator) {
        const handlers = {
            play: () => togglePlay(true),
            pause: () => togglePlay(false),
            previoustrack: () => prevTrack(),
            nexttrack: () => nextTrack(false),
            seekto: details => { if (details && isFinite(details.seekTime)) musicAudio.currentTime = details.seekTime; }
        };
        Object.entries(handlers).forEach(([action, handler]) => {
            try { navigator.mediaSession.setActionHandler(action, handler); } catch (_) { /* unsupported action */ }
        });
    }

    function openMusicPlayer() {
        if (!musicHasTrack) return;
        musicOverlay.classList.add('active');
        musicOverlay.setAttribute('aria-hidden', 'false');
        document.body.classList.add('music-player-open');
        updateMiniVisibility();
    }

    function minimizeMusicPlayer() {
        musicOverlay.classList.remove('active');
        musicOverlay.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('music-player-open');
        updateMiniVisibility();
    }

    function stopMusic() {
        musicAudio.pause();
        musicAudio.removeAttribute('src');
        musicAudio.load();
        musicHasTrack = false;
        musicCurrentName = null;
        musicIndex = -1;
        minimizeMusicPlayer();
        updateTrackUI();
        updatePlayState();
        updateProgress();
    }

    function playTrackAt(index, open = true) {
        const file = musicQueue[index];
        if (!file) return;
        musicIndex = index;
        musicCurrentName = file.name;
        musicHasTrack = true;
        musicAudio.src = mediaUrl(file);
        const playPromise = musicAudio.play();
        if (playPromise && typeof playPromise.catch === 'function') playPromise.catch(() => {});
        setMediaSession(file);
        updateTrackUI();
        updatePlayState();
        updateProgress();
        if (open) openMusicPlayer();
    }

    function togglePlay(force) {
        if (!musicHasTrack) return;
        const shouldPlay = typeof force === 'boolean' ? force : musicAudio.paused || musicAudio.ended;
        if (shouldPlay) {
            if (musicAudio.ended) musicAudio.currentTime = 0;
            const playPromise = musicAudio.play();
            if (playPromise && typeof playPromise.catch === 'function') playPromise.catch(() => {});
        } else {
            musicAudio.pause();
        }
    }

    function nextTrack(auto) {
        if (!musicQueue.length) return;
        let next;
        if (musicShuffle && musicQueue.length > 1) {
            do { next = Math.floor(Math.random() * musicQueue.length); } while (next === musicIndex);
        } else {
            next = musicIndex + 1;
            if (next >= musicQueue.length) {
                if (auto && musicRepeat !== 'all') return; // end of the list
                next = 0;
            }
        }
        playTrackAt(next, false);
    }

    function prevTrack() {
        if (!musicQueue.length) return;
        if (musicAudio.currentTime > 3 || musicIndex <= 0) {
            musicAudio.currentTime = 0;
            return;
        }
        playTrackAt(musicIndex - 1, false);
    }

    musicAudio.addEventListener('play', updatePlayState);
    musicAudio.addEventListener('playing', updatePlayState);
    musicAudio.addEventListener('pause', updatePlayState);
    musicAudio.addEventListener('timeupdate', updateProgress);
    musicAudio.addEventListener('loadedmetadata', updateProgress);
    musicAudio.addEventListener('durationchange', updateProgress);
    musicAudio.addEventListener('ended', () => {
        if (musicRepeat === 'one') {
            musicAudio.currentTime = 0;
            togglePlay(true);
        } else {
            nextTrack(true);
        }
        updatePlayState();
    });

    mpToggle.addEventListener('click', () => togglePlay());
    miniToggle.addEventListener('click', () => togglePlay());
    document.getElementById('mini-prev').addEventListener('click', prevTrack);
    document.getElementById('mini-next').addEventListener('click', () => nextTrack(false));
    mpNext.addEventListener('click', () => nextTrack(false));
    mpPrev.addEventListener('click', prevTrack);
    mpMinimize.addEventListener('click', minimizeMusicPlayer);
    mpClose.addEventListener('click', stopMusic);
    document.getElementById('mp-info').addEventListener('click', () => { const f = musicQueue[musicIndex]; if (f) showFileInfo(f, 'audio'); });
    miniClose.addEventListener('click', stopMusic);
    miniOpen.addEventListener('click', openMusicPlayer);
    mpShuffle.addEventListener('click', () => {
        musicShuffle = !musicShuffle;
        mpShuffle.setAttribute('aria-pressed', String(musicShuffle));
    });
    mpRepeat.addEventListener('click', () => {
        musicRepeat = musicRepeat === 'off' ? 'all' : musicRepeat === 'all' ? 'one' : 'off';
        mpRepeat.dataset.mode = musicRepeat;
        mpRepeat.setAttribute('aria-pressed', String(musicRepeat !== 'off'));
        mpRepeat.setAttribute('aria-label', `Repeat: ${musicRepeat}`);
    });

    mpSeek.addEventListener('input', () => {
        musicSeeking = true;
        const duration = musicAudio.duration;
        const ratio = Number(mpSeek.value) / 1000;
        mpSeek.style.setProperty('--p', `${(ratio * 100).toFixed(2)}%`);
        if (isFinite(duration)) mpCurrent.textContent = formatTime(ratio * duration);
    });
    mpSeek.addEventListener('change', () => {
        const duration = musicAudio.duration;
        if (isFinite(duration) && duration > 0) musicAudio.currentTime = (Number(mpSeek.value) / 1000) * duration;
        musicSeeking = false;
        updateProgress();
    });

    document.addEventListener('keydown', event => {
        if (!isMusicOverlayOpen()) return;
        if (event.key === 'Escape') {
            minimizeMusicPlayer();
        } else if (event.code === 'Space' && !event.target.closest('button, input, select')) {
            event.preventDefault();
            togglePlay();
        } else if (event.key === 'ArrowRight' && !event.target.closest('input, select')) {
            musicAudio.currentTime = Math.min(musicAudio.duration || Infinity, musicAudio.currentTime + 5);
        } else if (event.key === 'ArrowLeft' && !event.target.closest('input, select')) {
            musicAudio.currentTime = Math.max(0, musicAudio.currentTime - 5);
        }
    });

    function buildMusicCard(file) {
        const card = document.createElement('article');
        card.className = 'music-card';
        card.dataset.fileName = file.name;
        card.setAttribute('role', 'button');
        card.tabIndex = 0;
        card.setAttribute('aria-label', `Play ${trackTitle(file)}`);

        const icon = document.createElement('div');
        icon.className = 'music-artwork';
        icon.innerHTML = '<span class="cover-img"></span><span class="music-note">♫</span><span class="music-eq" aria-hidden="true"><i></i><i></i><i></i></span>';

        const info = document.createElement('div');
        info.className = 'music-info';
        const name = document.createElement('div');
        name.className = 'music-name';
        const meta = document.createElement('div');
        meta.className = 'music-meta';
        info.append(name, meta);

        const hint = document.createElement('div');
        hint.className = 'music-play-hint';
        hint.setAttribute('aria-hidden', 'true');
        hint.innerHTML = ICON_PLAY;

        card.append(checkMark(), icon, info, hint);
        if (selected.has(file.name)) card.classList.add('is-selected');
        musicCards.set(file.name, card);
        refreshTrackCard(file);
        musicLazy.observe(card, () => {
            if (metaSeen.has(file.name)) return;
            metaSeen.add(file.name);
            return loadTrackMeta(file);
        });
        if (musicHasTrack && file.name === musicCurrentName) markMusicCards();
        return card;
    }
    const musicChunks = createChunkedList(musicList, buildMusicCard, { chunk: 40 });
    function drawMusicList(keepDepth) {
        musicCards.clear();
        markedActive = markedPlaying = null;
        noMusicMessage.style.display = musicQueue.length ? 'none' : 'block';
        musicChunks.set(musicQueue, keepDepth);
        markMusicCards();
    }
    musicList.addEventListener('click', event => {
        const card = event.target.closest('.music-card');
        if (!card) return;
        const name = card.dataset.fileName;
        if (musicHasTrack && musicCurrentName === name) openMusicPlayer();
        else { const i = musicQueue.findIndex(track => track.name === name); if (i >= 0) playTrackAt(i); }
    });
    musicList.addEventListener('keydown', event => {
        if (event.target.classList.contains('music-card') && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
            event.target.click();
        }
    });

    musicShuffleAll?.addEventListener('click', () => {
        if (!musicQueue.length) return;
        musicShuffle = true;
        mpShuffle.setAttribute('aria-pressed', 'true');
        playTrackAt(Math.floor(Math.random() * musicQueue.length));
    });

    const videoThumbCache = new Map();   // key -> { url, duration }
    function createVideoThumbnail(preview, file, onDuration, done) {
        const key = 'v|' + fileKey(file);
        const finish = () => { if (done) { const d = done; done = null; d(); } };
        const addImage = src => {
            const image = document.createElement('img');
            image.className = 'video-thumbnail lazy-img';
            image.decoding = 'async';
            image.alt = `Thumbnail for ${baseName(file.name)}`;
            image.addEventListener('load', () => image.classList.add('is-loaded'), { once: true });
            image.src = src;
            preview.prepend(image);
        };
        const show = hit => { if (onDuration && hit.duration) onDuration(hit.duration); addImage(hit.url); finish(); };
        const hit = videoThumbCache.get(key);
        if (hit) { show(hit); return; }

        const generate = () => {
            const video = document.createElement('video');
            video.muted = true;
            video.preload = 'metadata';
            video.playsInline = true;
            video.src = mediaUrl(file);
            video.className = 'video-thumbnail-source';
            const giveUp = setTimeout(() => { video.removeAttribute('src'); video.load(); finish(); }, 12000);
            video.addEventListener('loadedmetadata', () => {
                if (onDuration && isFinite(video.duration)) onDuration(video.duration);
                try { video.currentTime = Math.min(1, Math.max(0, video.duration / 4)); } catch (_) {}
            }, { once: true });
            video.addEventListener('seeked', () => {
                clearTimeout(giveUp);
                let canvas = null;
                const duration = isFinite(video.duration) ? video.duration : 0;
                try {
                    canvas = document.createElement('canvas');
                    canvas.width = 480; canvas.height = 270;
                    const ctx = canvas.getContext('2d');
                    const scale = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
                    const w = video.videoWidth * scale, h = video.videoHeight * scale;
                    ctx.drawImage(video, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
                } catch (_) { canvas = null; /* Keep the styled fallback when a codec cannot be previewed. */ }
                video.removeAttribute('src'); video.load();
                if (!canvas) { finish(); return; }
                canvas.toBlob(blob => {
                    if (blob) {
                        const entry = { url: URL.createObjectURL(blob), duration };
                        videoThumbCache.set(key, entry);
                        persist.set(key, { blob, duration });
                        addImage(entry.url);
                    }
                    finish();
                }, 'image/jpeg', 0.78);
            }, { once: true });
            video.addEventListener('error', () => { clearTimeout(giveUp); video.removeAttribute('src'); finish(); }, { once: true });
        };

        persist.get(key).then(saved => {
            if (saved && saved.blob instanceof Blob) {
                const entry = { url: URL.createObjectURL(saved.blob), duration: saved.duration || 0 };
                videoThumbCache.set(key, entry);
                show(entry);
            } else generate();
        });
    }
    
let allVideos = [];
let videoSort = 'recent';
let videoQuery = '';
let currentVideoName = null;
const durationCache = new Map();

function formatDuration(sec) {
    sec = Math.round(sec);
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
function timeAgo(value) {
    const t = Date.parse(value);
    if (isNaN(t)) return value || '';
    const d = (Date.now() - t) / 1000;
    const units = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]];
    for (const [name, secs] of units) {
        const n = Math.floor(d / secs);
        if (n >= 1) return `${n} ${name}${n > 1 ? 's' : ''} ago`;
    }
    return 'Just now';
}
function videoTitle(file) { return prettyName(file); }
function avatarColor(name) {
    let hash = 0; for (const c of name) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
    return `hsl(${hash % 360} 55% 45%)`;
}
function videoMetaText(file) {
    const ago = timeAgo(file.lastModified);
    return [file.formattedSize || formatBytes(file.size), ago].filter(Boolean).join(' • ');
}

const nameCollator = new Intl.Collator(undefined, { numeric: true });
let sortedCache = null;
function sortedVideos() {
    const q = videoQuery.trim().toLowerCase();
    const key = `${videoSort}\0${q}`;
    if (sortedCache && sortedCache.key === key && sortedCache.src === allVideos) return sortedCache.list;
    let list = q ? allVideos.filter(f => lowerBase(f).includes(q)) : allVideos.slice();
    if (videoSort === 'name') list.sort((a, b) => nameCollator.compare(baseName(a.name), baseName(b.name)));
    else if (videoSort === 'size') list.sort((a, b) => (b.size || 0) - (a.size || 0));
    else list.sort((a, b) => (b._t || 0) - (a._t || 0));
    sortedCache = { key, src: allVideos, list };
    return list;
}

function buildVideoCard(file) {
    const card = document.createElement('article');
    card.className = 'video-card';
    card.dataset.fileName = file.name;
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
    card.setAttribute('aria-label', `Play ${baseName(file.name)}`);

    const preview = document.createElement('div');
    preview.className = 'video-card-preview';
    const badge = document.createElement('span');
    badge.className = 'video-duration';
    badge.hidden = true;
    preview.appendChild(badge);
    preview.appendChild(checkMark());
    if (selected.has(file.name)) card.classList.add('is-selected');
    const showDuration = d => {
        durationCache.set(file.name, d);
        badge.textContent = formatDuration(d);
        badge.hidden = false;
    };
    if (durationCache.has(file.name)) showDuration(durationCache.get(file.name));
    videoLazy.observe(card, () => new Promise(resolve => createVideoThumbnail(preview, file, showDuration, resolve)));

    const details = document.createElement('div');
    details.className = 'video-card-details';

    const avatar = document.createElement('div');
    avatar.className = 'video-avatar';
    avatar.style.background = avatarColor(file.name);
    avatar.textContent = (videoTitle(file).trim()[0] || '▶').toUpperCase();

    const text = document.createElement('div');
    text.className = 'video-card-text';
    const name = document.createElement('div');
    name.className = 'video-card-name';
    name.textContent = videoTitle(file);
    name.title = videoTitle(file);
    const meta = document.createElement('div');
    meta.className = 'video-card-meta';
    meta.textContent = videoMetaText(file);

    text.append(name, meta);
    details.append(avatar, text);
    card.append(preview, details);
    return card;
}
const videoChunks = createChunkedList(videoGrid, buildVideoCard, { chunk: 24 });
function drawVideoGrid(keepDepth) {
    const videos = sortedVideos();
    if (videoCount) videoCount.textContent = `${allVideos.length} ${allVideos.length === 1 ? 'video' : 'videos'}`;
    noVideosMessage.textContent = allVideos.length ? 'No videos match your search.' : 'No videos found in the shared folder yet.';
    noVideosMessage.style.display = videos.length ? 'none' : 'block';
    videoChunks.set(videos, keepDepth);
}
videoGrid.addEventListener('click', event => {
    const card = event.target.closest('.video-card');
    const file = card && fileMap.get(card.dataset.fileName);
    if (file) playNetworkVideo(file);
});
videoGrid.addEventListener('keydown', event => {
    if (event.target.classList.contains('video-card') && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        event.target.click();
    }
});

const videoSearchInput = document.getElementById('video-search');
const videoChips = document.getElementById('video-chips');
videoSearchInput.addEventListener('input', debounce(() => { videoQuery = videoSearchInput.value; drawVideoGrid(); }, 140));
videoChips.addEventListener('click', event => {
    const chip = event.target.closest('.yt-chip');
    if (!chip) return;
    videoSort = chip.dataset.sort;
    videoChips.querySelectorAll('.yt-chip').forEach(c => c.classList.toggle('active', c === chip));
    drawVideoGrid();
});

const UP_NEXT_LIMIT = 60;
function renderUpNext(current) {
    const box = document.getElementById('video-up-next');
    box.replaceChildren();
    const frag = document.createDocumentFragment();
    sortedVideos().filter(f => f.name !== current.name).slice(0, UP_NEXT_LIMIT).forEach(file => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'yt-upnext-item';
        const thumb = document.createElement('div');
        thumb.className = 'yt-upnext-thumb';
        const cached = videoThumbCache.get('v|' + fileKey(file));
        if (cached) { const i = document.createElement('img'); i.src = cached.url; i.alt = ''; thumb.appendChild(i); }
        if (durationCache.has(file.name)) {
            const b = document.createElement('span'); b.className = 'video-duration'; b.textContent = formatDuration(durationCache.get(file.name)); thumb.appendChild(b);
        }
        const info = document.createElement('div');
        info.className = 'yt-upnext-info';
        info.innerHTML = '<div class="video-card-name"></div><div class="video-card-meta"></div>';
        info.firstChild.textContent = videoTitle(file);
        info.lastChild.textContent = videoMetaText(file);
        row.append(thumb, info);
        row.addEventListener('click', () => { playNetworkVideo(file); document.querySelector('.video-player-dialog').scrollTo({ top: 0, behavior: 'smooth' }); });
        frag.appendChild(row);
    });
    box.appendChild(frag);
}

    // ---------- Video player: overlay controls, gestures, mini player ----------
    const VPREF_KEY = 'spotcastVideoPrefs';
    const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
    const HIDE_OPTIONS = [[1000, '1s'], [2000, '2s'], [3000, '3s'], [5000, '5s'], [8000, '8s'], [10000, '10s'], [0, 'Never']];
    const vPrefs = { hideDelay: 3000, speed: 1, background: false, rotationLock: true };
    try { Object.assign(vPrefs, JSON.parse(localStorage.getItem(VPREF_KEY)) || {}); } catch (_) {}
    const saveVPrefs = () => { try { localStorage.setItem(VPREF_KEY, JSON.stringify(vPrefs)); } catch (_) {} };
    const byId = id => document.getElementById(id);

    const vWrap = byId('yt-player-wrap'), vControls = byId('yt-controls');
    const ytPlay = byId('yt-play'), ytSeek = byId('yt-seek'), ytTime = byId('yt-time');
    const ytSpeed = byId('yt-speed'), ytBg = byId('yt-bgplay'), ytFs = byId('yt-fullscreen');
    const ytSettings = byId('yt-settings'), ytSettingsBtn = byId('yt-settings-btn');
    const ytMinimize = byId('yt-minimize'), ytBack = byId('yt-back10'), ytFwd = byId('yt-fwd10');
    const ytTopTitle = byId('yt-top-title');
    const vMiniPlay = byId('yt-mini-play'), vMiniExpand = byId('yt-mini-expand'), vMiniClose = byId('yt-mini-close');
    const vMiniFill = byId('yt-mini-fill'), hintL = byId('yt-hint-left'), hintR = byId('yt-hint-right');

    const svg = (inner, fill) => `<svg viewBox="0 0 24 24" ${fill ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'} aria-hidden="true">${inner}</svg>`;
    const VICON = {
        play: svg('<path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z"/>', true),
        pause: svg('<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>', true),
        down: svg('<path d="M6 9l6 6 6-6"/>'),
        sliders: svg('<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'),
        close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
        back: svg('<path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4v4h4"/><text x="12" y="15.5" font-size="7" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none">10</text>'),
        fwd: svg('<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4v4h-4"/><text x="12" y="15.5" font-size="7" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none">10</text>'),
        phones: svg('<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/>'),
        fsIn: svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
        fsOut: svg('<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>'),
        expand: svg('<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>')
    };
    const ytInfo = byId('yt-info');
    ytInfo.innerHTML = ICON_INFO;
    ytInfo.addEventListener('click', async () => {
        const f = allVideos.find(v => v.name === currentVideoName);
        if (!f) return;
        if (isFs()) { try { await exitFullscreen(); } catch (_) {} }
        showFileInfo(f, 'video');
    });
    ytMinimize.innerHTML = VICON.down; ytSettingsBtn.innerHTML = VICON.sliders;
    videoPlayerClose.innerHTML = VICON.close; vMiniClose.innerHTML = VICON.close;
    ytBack.innerHTML = VICON.back; ytFwd.innerHTML = VICON.fwd;
    ytBg.innerHTML = VICON.phones; vMiniExpand.innerHTML = VICON.expand;

    // --- Settings panel ---
    ytSettings.innerHTML =
        '<div class="yt-set-group"><div class="yt-set-label">Playback speed</div><div class="yt-opts" id="yt-opts-speed"></div></div>' +
        '<div class="yt-set-group"><div class="yt-set-label">Hide controls after</div><div class="yt-opts" id="yt-opts-hide"></div></div>' +
        '<label class="yt-switch"><span>Background play</span><input type="checkbox" id="yt-bg-toggle"></label>' +
        '<label class="yt-switch"><span>Rotation lock<small class="yt-switch-hint">Keeps fullscreen from rotating</small></span><input type="checkbox" id="yt-rot-toggle"></label>';
    const optsSpeed = byId('yt-opts-speed'), optsHide = byId('yt-opts-hide'), bgToggle = byId('yt-bg-toggle'), rotToggle = byId('yt-rot-toggle');
    SPEEDS.forEach(s => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'yt-opt'; b.dataset.speed = s;
        b.textContent = s === 1 ? 'Normal' : `${s}×`;
        optsSpeed.appendChild(b);
    });
    HIDE_OPTIONS.forEach(([ms, label]) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'yt-opt'; b.dataset.hide = ms; b.textContent = label;
        optsHide.appendChild(b);
    });
    function refreshSettingsUI() {
        optsSpeed.querySelectorAll('.yt-opt').forEach(b => b.classList.toggle('active', Number(b.dataset.speed) === vPrefs.speed));
        optsHide.querySelectorAll('.yt-opt').forEach(b => b.classList.toggle('active', Number(b.dataset.hide) === vPrefs.hideDelay));
        bgToggle.checked = !!vPrefs.background;
        rotToggle.checked = !!vPrefs.rotationLock;
        ytBg.setAttribute('aria-pressed', String(!!vPrefs.background));
        ytBg.classList.toggle('on', !!vPrefs.background);
        ytSpeed.textContent = vPrefs.speed === 1 ? '1×' : `${vPrefs.speed}×`;
    }
    function applySpeed(s) {
        vPrefs.speed = s; saveVPrefs();
        videoPlayer.defaultPlaybackRate = s; videoPlayer.playbackRate = s;
        refreshSettingsUI();
    }
    function setBackground(on) { vPrefs.background = !!on; saveVPrefs(); refreshSettingsUI(); }
    const settingsOpen = () => !ytSettings.hidden;
    function toggleSettings(force) {
        ytSettings.hidden = force === undefined ? settingsOpen() : !force;
        if (settingsOpen()) { clearTimeout(hideTimer); } else { scheduleHide(); }
    }
    ytSettings.addEventListener('click', event => {
        const b = event.target.closest('.yt-opt');
        if (!b) return;
        if (b.dataset.speed) applySpeed(Number(b.dataset.speed));
        if (b.dataset.hide !== undefined) { vPrefs.hideDelay = Number(b.dataset.hide); saveVPrefs(); refreshSettingsUI(); }
    });
    bgToggle.addEventListener('change', () => setBackground(bgToggle.checked));
    rotToggle.addEventListener('change', () => {
        vPrefs.rotationLock = rotToggle.checked; saveVPrefs();
        if (isFs()) applyRotationLock(true);
        else toast(rotToggle.checked ? 'Rotation lock is on in fullscreen' : 'Rotation lock is off');
    });
    ytSettingsBtn.addEventListener('click', () => toggleSettings());
    ytSpeed.addEventListener('click', () => {
        const i = SPEEDS.indexOf(vPrefs.speed);
        applySpeed(SPEEDS[(i + 1) % SPEEDS.length]);
        scheduleHide();
    });
    ytBg.addEventListener('click', () => { setBackground(!vPrefs.background); scheduleHide(); });
    refreshSettingsUI();

    // --- Auto-hiding controls ---
    let hideTimer = null, seekDragging = false;
    function scheduleHide() {
        clearTimeout(hideTimer);
        if (videoPlayer.paused || seekDragging || settingsOpen() || !vPrefs.hideDelay) return;
        hideTimer = setTimeout(hideControls, vPrefs.hideDelay);
    }
    function showControls() {
        vControls.classList.add('visible');
        vWrap.classList.remove('hide-cursor');
        scheduleHide();
    }
    function hideControls() {
        if (settingsOpen() || seekDragging) return;
        vControls.classList.remove('visible');
        vWrap.classList.add('hide-cursor');
    }
    const controlsVisible = () => vControls.classList.contains('visible');
    vControls.addEventListener('pointerdown', () => { if (controlsVisible()) scheduleHide(); });
    vWrap.addEventListener('mousemove', () => { if (!videoPlayerOverlay.classList.contains('minimized')) showControls(); });

    // --- Play state / progress ---
    function updatePlayIcons() {
        const icon = videoPlayer.paused ? VICON.play : VICON.pause;
        ytPlay.innerHTML = icon; vMiniPlay.innerHTML = icon;
    }
    function updateVideoProgress() {
        const dur = videoPlayer.duration, cur = videoPlayer.currentTime || 0;
        const ok = isFinite(dur) && dur > 0;
        const pct = ok ? (cur / dur) * 100 : 0;
        if (!seekDragging) ytSeek.value = ok ? (cur / dur) * 1000 : 0;
        ytSeek.style.setProperty('--p', `${pct}%`);
        vMiniFill.style.width = `${pct}%`;
        ytTime.textContent = `${formatDuration(cur)} / ${ok ? formatDuration(dur) : '0:00'}`;
    }
    function toggleVideoPlay() {
        if (videoPlayer.paused) { videoPlayer.play().catch(() => {}); } else { videoPlayer.pause(); }
    }
    function seekBy(delta) {
        const dur = videoPlayer.duration;
        videoPlayer.currentTime = Math.max(0, Math.min(isFinite(dur) ? dur : Infinity, videoPlayer.currentTime + delta));
        updateVideoProgress();
    }
    videoPlayer.addEventListener('play', () => { bgUserPause = false; updatePlayIcons(); scheduleHide(); });
    videoPlayer.addEventListener('pause', () => {
        updatePlayIcons(); showControls();
        // Some browsers pause media when the page is hidden; resume if background play is on.
        if (document.hidden && vPrefs.background && !bgUserPause && !videoPlayer.ended && videoPlayer.src) {
            videoPlayer.play().catch(() => {});
        }
    });
    videoPlayer.addEventListener('timeupdate', updateVideoProgress);
    videoPlayer.addEventListener('loadedmetadata', updateVideoProgress);
    videoPlayer.addEventListener('durationchange', updateVideoProgress);
    ytPlay.addEventListener('click', toggleVideoPlay);
    vMiniPlay.addEventListener('click', toggleVideoPlay);
    ytBack.addEventListener('click', () => seekBy(-10));
    ytFwd.addEventListener('click', () => seekBy(10));
    ytSeek.addEventListener('input', () => {
        seekDragging = true; clearTimeout(hideTimer);
        const dur = videoPlayer.duration;
        if (isFinite(dur)) videoPlayer.currentTime = (ytSeek.value / 1000) * dur;
        updateVideoProgress();
    });
    ytSeek.addEventListener('change', () => { seekDragging = false; scheduleHide(); });

    // --- Fullscreen ---
    const isFs = () => document.fullscreenElement === vWrap || document.webkitFullscreenElement === vWrap || vWrap.classList.contains('pseudo-fs');
    function updateFsUI() {
        const on = isFs();
        vWrap.classList.toggle('is-fs', on);
        ytFs.innerHTML = on ? VICON.fsOut : VICON.fsIn;
        ytFs.setAttribute('aria-label', on ? 'Exit fullscreen' : 'Fullscreen');
        if (!on) { try { screen.orientation && screen.orientation.unlock && screen.orientation.unlock(); } catch (_) {} }
    }
    // Locks the screen orientation while in fullscreen (wide videos lock to landscape, otherwise the current orientation).
    async function applyRotationLock(notify) {
        const so = screen.orientation;
        if (!vPrefs.rotationLock) {
            try { so && so.unlock && so.unlock(); } catch (_) {}
            return;
        }
        try {
            if (!so || !so.lock) throw new Error('unsupported');
            const wide = videoPlayer.videoWidth > videoPlayer.videoHeight;
            const type = wide ? 'landscape' : (String(so.type).startsWith('portrait') ? 'portrait' : 'landscape');
            await so.lock(type);
        } catch (_) {
            if (notify) toast('Rotation lock isn’t supported on this browser');
        }
    }
    async function enterFullscreen() {
        if (isFs()) return;
        try {
            if (vWrap.requestFullscreen) await vWrap.requestFullscreen();
            else if (vWrap.webkitRequestFullscreen) vWrap.webkitRequestFullscreen();
            else vWrap.classList.add('pseudo-fs');
        } catch (_) { vWrap.classList.add('pseudo-fs'); }
        await applyRotationLock(false);
        updateFsUI();
    }
    async function exitFullscreen() {
        try {
            if (document.fullscreenElement && document.exitFullscreen) await document.exitFullscreen();
            else if (document.webkitFullscreenElement && document.webkitExitFullscreen) document.webkitExitFullscreen();
        } catch (_) {}
        vWrap.classList.remove('pseudo-fs');
        updateFsUI();
    }
    const toggleFullscreen = () => (isFs() ? exitFullscreen() : enterFullscreen());
    ytFs.addEventListener('click', toggleFullscreen);
    document.addEventListener('fullscreenchange', updateFsUI);
    document.addEventListener('webkitfullscreenchange', updateFsUI);
    updateFsUI();

    // --- Mini player ---
    const isMinimized = () => videoPlayerOverlay.classList.contains('minimized');
    function minimizeVideoPlayer() {
        if (!videoPlayerOverlay.classList.contains('active') || isMinimized()) return;
        if (isFs()) exitFullscreen();
        toggleSettings(false);
        videoPlayerOverlay.classList.add('minimized');
        document.body.classList.remove('video-player-open');
        document.body.classList.add('video-mini-open');
    }
    function expandVideoPlayer() {
        if (!isMinimized()) return;
        videoPlayerOverlay.classList.remove('minimized');
        document.body.classList.add('video-player-open');
        document.body.classList.remove('video-mini-open');
        showControls();
    }
    ytMinimize.addEventListener('click', minimizeVideoPlayer);
    vMiniExpand.addEventListener('click', expandVideoPlayer);
    vMiniClose.addEventListener('click', () => closeVideoPlayer());

    // --- Gestures: tap, double-tap (seek / fullscreen), swipe up = fullscreen, swipe down = mini player ---
    let touchStart = null, lastTap = { t: 0, zone: '' }, tapTimer = null, hintTimers = {};
    function flashHint(el) {
        el.classList.add('show');
        clearTimeout(hintTimers[el.id]);
        hintTimers[el.id] = setTimeout(() => el.classList.remove('show'), 550);
    }
    function handleTap(clientX) {
        if (isMinimized()) { expandVideoPlayer(); return; }
        if (settingsOpen()) { toggleSettings(false); return; }
        const rect = vWrap.getBoundingClientRect();
        const rel = (clientX - rect.left) / rect.width;
        const zone = rel < 0.33 ? 'l' : rel > 0.67 ? 'r' : 'c';
        const now = Date.now();
        if (lastTap.zone === zone && now - lastTap.t < 300) {
            clearTimeout(tapTimer);
            lastTap = { t: 0, zone: '' };
            if (zone === 'l') { seekBy(-10); flashHint(hintL); }
            else if (zone === 'r') { seekBy(10); flashHint(hintR); }
            else toggleFullscreen();
            showControls();
            return;
        }
        lastTap = { t: now, zone };
        clearTimeout(tapTimer);
        tapTimer = setTimeout(() => { controlsVisible() ? hideControls() : showControls(); }, 260);
    }
    function swipeUp() {
        if (isMinimized()) expandVideoPlayer();
        else if (!isFs()) enterFullscreen();
    }
    function swipeDown() {
        if (isFs()) exitFullscreen();
        else minimizeVideoPlayer();
    }
    const INTERACTIVE = 'button, input, .yt-settings';
    // --- Draggable mini player (GPU-accelerated: moves with transform, no re-layout) ---
    let miniOff = { x: 0, y: 0 };   // offset from the default CSS position, remembered between minimizes
    let miniDrag = null;
    let miniJustDragged = false;
    let miniWasMin = false;
    const MINI_MARGIN = 10;
    function miniBase() {
        const r = videoPlayerOverlay.getBoundingClientRect();
        return { left: r.left - miniOff.x, top: r.top - miniOff.y, w: r.width, h: r.height };
    }
    function miniClamp(x, y) {
        const b = miniBase();
        const minX = MINI_MARGIN - b.left, maxX = window.innerWidth - b.w - MINI_MARGIN - b.left;
        const minY = MINI_MARGIN - b.top, maxY = window.innerHeight - b.h - MINI_MARGIN - b.top;
        return { x: Math.min(Math.max(x, minX), Math.max(minX, maxX)), y: Math.min(Math.max(y, minY), Math.max(minY, maxY)) };
    }
    function setMiniOffset(x, y) {
        miniOff = miniClamp(x, y);
        videoPlayerOverlay.style.transform = `translate3d(${miniOff.x}px, ${miniOff.y}px, 0)`;
    }
    function reapplyMini() {
        const saved = miniOff;
        videoPlayerOverlay.style.transform = '';
        miniOff = { x: 0, y: 0 };
        setMiniOffset(saved.x, saved.y);
    }
    new MutationObserver(() => {
        const now = isMinimized();
        if (now === miniWasMin) return;
        miniWasMin = now;
        if (now) reapplyMini(); else videoPlayerOverlay.style.transform = '';
    }).observe(videoPlayerOverlay, { attributes: true, attributeFilter: ['class'] });
    window.addEventListener('resize', () => { if (isMinimized()) reapplyMini(); });

    function miniDragStart(x, y) {
        miniDrag = { sx: x, sy: y, ox: miniOff.x, oy: miniOff.y, moved: false };
        videoPlayerOverlay.classList.remove('snapping');
    }
    function miniDragMove(x, y) {
        if (!miniDrag) return false;
        if (!miniDrag.moved && Math.hypot(x - miniDrag.sx, y - miniDrag.sy) < 6) return false;
        miniDrag.moved = true;
        setMiniOffset(miniDrag.ox + (x - miniDrag.sx), miniDrag.oy + (y - miniDrag.sy));
        return true;
    }
    function miniDragEnd() {
        const moved = miniDrag && miniDrag.moved;
        miniDrag = null;
        if (moved) {
            const b = miniBase();
            const leftSide = b.left + miniOff.x + b.w / 2 < window.innerWidth / 2;
            const x = leftSide ? MINI_MARGIN - b.left : window.innerWidth - b.w - MINI_MARGIN - b.left;
            videoPlayerOverlay.classList.add('snapping');
            setMiniOffset(x, miniOff.y);
            setTimeout(() => videoPlayerOverlay.classList.remove('snapping'), 260);
            miniJustDragged = true;
            setTimeout(() => { miniJustDragged = false; }, 350);
        }
        return !!moved;
    }
    vWrap.addEventListener('touchstart', event => {
        if (!isMinimized() || event.touches.length !== 1) return;
        miniDragStart(event.touches[0].clientX, event.touches[0].clientY);
    }, { passive: true, capture: true });
    vWrap.addEventListener('touchmove', event => {
        if (!isMinimized() || !miniDrag) return;
        if (miniDragMove(event.touches[0].clientX, event.touches[0].clientY)) event.preventDefault();
    }, { passive: false, capture: true });
    vWrap.addEventListener('touchend', event => {
        if (!miniDrag) return;
        if (miniDragEnd()) { event.preventDefault(); event.stopImmediatePropagation(); touchStart = null; }
    }, { capture: true });
    vWrap.addEventListener('touchcancel', () => { miniDrag = null; }, { capture: true });
    vWrap.addEventListener('mousedown', event => {
        if (!isMinimized() || event.button !== 0) return;
        miniDragStart(event.clientX, event.clientY);
        const move = e => { if (miniDragMove(e.clientX, e.clientY)) e.preventDefault(); };
        const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); miniDragEnd(); };
        document.addEventListener('mousemove', move);
        document.addEventListener('mouseup', up);
    });
    vWrap.addEventListener('click', event => {
        if (miniJustDragged) { event.preventDefault(); event.stopImmediatePropagation(); }
    }, true);

    vWrap.addEventListener('touchstart', event => {
        if (event.target.closest(INTERACTIVE)) { touchStart = null; return; }
        const t = event.touches[0];
        touchStart = { x: t.clientX, y: t.clientY };
    }, { passive: true });
    vWrap.addEventListener('touchend', event => {
        if (!touchStart) return;
        const t = event.changedTouches[0];
        const dx = t.clientX - touchStart.x, dy = t.clientY - touchStart.y;
        touchStart = null;
        event.preventDefault(); // stops the synthetic click so a tap isn't handled twice
        if (Math.abs(dy) > 55 && Math.abs(dy) > Math.abs(dx) * 1.5) {
            dy < 0 ? swipeUp() : swipeDown();
        } else if (Math.abs(dx) < 12 && Math.abs(dy) < 12) {
            handleTap(t.clientX);
        }
    }, { passive: false });
    vWrap.addEventListener('click', event => {
        if (event.target.closest(INTERACTIVE)) return;
        handleTap(event.clientX);
    });

    // --- Media Session (lock-screen / notification controls) + background play ---
    let bgUserPause = false;
    function setupMediaSession() {
        if (!('mediaSession' in navigator)) return;
        const set = (name, fn) => { try { navigator.mediaSession.setActionHandler(name, fn); } catch (_) {} };
        set('play', () => { bgUserPause = false; videoPlayer.play().catch(() => {}); });
        set('pause', () => { bgUserPause = true; videoPlayer.pause(); });
        set('seekbackward', () => seekBy(-10));
        set('seekforward', () => seekBy(10));
        set('seekto', d => { if (d && typeof d.seekTime === 'number') videoPlayer.currentTime = d.seekTime; });
    }
    function updateMediaSession(file) {
        if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
        try { navigator.mediaSession.metadata = new MediaMetadata({ title: videoTitle(file), artist: 'spotcast', album: 'Videos' }); } catch (_) {}
    }
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden || !videoPlayerOverlay.classList.contains('active')) return;
        if (vPrefs.background) {
            // Give the browser a moment to apply its own pause, then resume.
            setTimeout(() => {
                if (document.hidden && videoPlayer.paused && !bgUserPause && !videoPlayer.ended && videoPlayer.src) videoPlayer.play().catch(() => {});
            }, 80);
        } else if (!videoPlayer.paused) {
            videoPlayer.pause();
        }
    });

    // --- Open / close ---
    function playNetworkVideo(file) {
        const encodedName = encodeURIComponent(file.name);
        musicAudio.pause();
        videoPlayer.pause();
        videoPlayer.removeAttribute('src');
        videoPlayer.load();
        videoPlayerTitle.textContent = videoTitle(file);
        ytTopTitle.textContent = videoTitle(file);
        byId('video-player-meta').textContent = videoMetaText(file);
        currentVideoName = file.name;
        renderUpNext(file);
        bgUserPause = false;
        videoPlayer.src = `/api/stream?path=${encodeURIComponent(file.name)}`;
        videoPlayer.defaultPlaybackRate = vPrefs.speed;
        videoPlayer.playbackRate = vPrefs.speed;
        videoPlayerOverlay.classList.remove('minimized');
        videoPlayerOverlay.classList.add('active');
        videoPlayerOverlay.setAttribute('aria-hidden', 'false');
        document.body.classList.add('video-player-open');
        document.body.classList.remove('video-mini-open');
        toggleSettings(false);
        updateVideoProgress(); updatePlayIcons(); showControls();
        videoPlayer.load();
        videoPlayer.playbackRate = vPrefs.speed;
        const playPromise = videoPlayer.play();
        if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(() => { /* Some browsers need a tap on Play first. */ });
        }
        setupMediaSession(); // re-claim lock-screen controls (the music player sets its own)
        updateMediaSession(file);
    }

    function closeVideoPlayer() {
        clearTimeout(hideTimer); clearTimeout(tapTimer);
        bgUserPause = true;
        if (isFs()) exitFullscreen();
        videoPlayer.pause();
        videoPlayer.removeAttribute('src');
        videoPlayer.load();
        toggleSettings(false);
        videoPlayerOverlay.classList.remove('active', 'minimized');
        videoPlayerOverlay.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('video-player-open', 'video-mini-open');
        currentVideoName = null;
        if ('mediaSession' in navigator) { try { navigator.mediaSession.metadata = null; } catch (_) {} }
    }

    videoPlayer.addEventListener('ended', () => {
        const list = sortedVideos();
        const i = list.findIndex(f => f.name === currentVideoName);
        if (i >= 0 && i < list.length - 1) playNetworkVideo(list[i + 1]);
        else { updatePlayIcons(); showControls(); }
    });
    videoPlayerClose.addEventListener('click', closeVideoPlayer);
    document.addEventListener('keydown', event => {
        if (!videoPlayerOverlay.classList.contains('active')) return;
        if (/^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName) && event.target !== ytSeek) return;
        if (event.key === 'Escape') { if (!isFs()) closeVideoPlayer(); return; }
        if (isMinimized()) return;
        if (event.key === ' ' || event.key === 'k') { event.preventDefault(); toggleVideoPlay(); showControls(); }
        else if (event.key === 'ArrowLeft') { seekBy(-10); flashHint(hintL); showControls(); }
        else if (event.key === 'ArrowRight') { seekBy(10); flashHint(hintR); showControls(); }
        else if (event.key === 'f') toggleFullscreen();
        else if (event.key === 'm') minimizeVideoPlayer();
    });

    // Modal elements
    const confirmationModalOverlay = document.getElementById('confirmation-modal-overlay');
    const confirmationModalMessage = document.getElementById('confirmation-modal-message');
    const modalConfirmButton = document.getElementById('modal-confirm-button');
    const modalCancelButton = document.getElementById('modal-cancel-button');
    const doNotAskAgainCheckbox = document.getElementById('do-not-ask-again');

    // --- Theme Toggle ---
    function applyTheme(theme) {
        if (theme === 'dark') {
            document.body.classList.add('dark-mode');
            themeIcon.textContent = '☀️'; // Sun icon for dark mode (to switch to light)
        } else {
            document.body.classList.remove('dark-mode');
            themeIcon.textContent = '🌙'; // Moon icon for light mode (to switch to dark)
        }
    }

    // Load theme preference from localStorage
    const savedTheme = localStorage.getItem('theme');
    if (savedTheme) {
        applyTheme(savedTheme);
    } else {
        // Detect system preference for dark or light mode
        const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
        applyTheme(prefersDark ? 'dark' : 'light');
    }

    // Toggle theme on button click
    themeToggleButton.addEventListener('click', () => {
        const currentTheme = document.body.classList.contains('dark-mode') ? 'dark' : 'light';
        const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
        applyTheme(newTheme);
        localStorage.setItem('theme', newTheme);
    });

    // --- Custom Confirmation Modal Logic ---
    let currentConfirmCallback = null;

    /**
     * Shows a custom confirmation modal.
     * @param {string} message The message to display in the modal.
     * @param {function} onConfirm Callback function to execute if the user confirms.
     */
    function showConfirmModal(message, onConfirm) {
        confirmationModalMessage.textContent = message;
        currentConfirmCallback = onConfirm; // Store the callback
        doNotAskAgainCheckbox.checked = false; // Reset checkbox state every time modal is opened

        confirmationModalOverlay.classList.add('active'); // Show modal

        // Ensure previous listeners are removed to prevent multiple calls
        modalConfirmButton.onclick = null;
        modalCancelButton.onclick = null;

        modalConfirmButton.onclick = () => {
            if (doNotAskAgainCheckbox.checked) {
                localStorage.setItem('doNotAskAgainDelete', 'true'); // Set preference
            }
            if (currentConfirmCallback) {
                currentConfirmCallback(true);
            }
            hideConfirmModal();
        };

        modalCancelButton.onclick = () => {
            if (currentConfirmCallback) {
                currentConfirmCallback(false); // Indicate cancellation
            }
            hideConfirmModal();
        };

        // Allow clicking outside to close
        confirmationModalOverlay.addEventListener('click', (event) => {
            if (event.target === confirmationModalOverlay) {
                if (currentConfirmCallback) {
                    currentConfirmCallback(false); // Indicate cancellation
                }
                hideConfirmModal();
            }
        }, { once: true }); // Use once to prevent multiple bindings
    }

    function hideConfirmModal() {
        confirmationModalOverlay.classList.remove('active');
        currentConfirmCallback = null; // Clear the callback
    }


    // --- File Listing ---
    const fileList = document.getElementById('file-list');
    const fileSearch = document.getElementById('file-search');
    const fileChips = document.getElementById('file-chips');
    const filesCount = document.getElementById('files-count');
    const selectionBar = document.getElementById('selection-bar');
    const selectionCount = document.getElementById('selection-count');
    const selectionSize = document.getElementById('selection-size');
    const selected = new Set();
    let fileKind = 'all';
    let fileQuery = '';

    const DOC_EXT = new Set(['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'md', 'rtf', 'csv', 'json', 'xml', 'html', 'htm', 'odt', 'ods', 'epub', 'log', 'js', 'css', 'py', 'java', 'kt', 'c', 'cpp', 'h', 'sh', 'yml', 'yaml', 'ini', 'conf', 'prop']);
    const ARCHIVE_EXT = new Set(['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'iso', 'img', 'apk', 'apks', 'xapk', 'obb']);
    const KIND_ICONS = {
        image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-8 8"/>',
        video: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10.5 9.5v5l4.2-2.5-4.2-2.5Z" fill="currentColor"/>',
        audio: '<path d="M9 18V6l11-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
        doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
        archive: '<path d="M4 7l2-3h12l2 3v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7Z"/><path d="M4 7h16M12 11v2M12 15v2"/>',
        other: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z"/><path d="M14 3v5h5"/>'
    };
    const ICON_SHARE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="19" r="2.6"/><path d="M8.3 10.8l7.4-4.3M8.3 13.2l7.4 4.3"/></svg>';
    const ICON_DOWNLOAD = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M4 19h16"/></svg>';
    const ICON_TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>';

    const infoOverlay = document.getElementById('info-overlay');
    const infoList = document.getElementById('info-list');
    let infoFile = null;
    function showFileInfo(file, kind) {
        infoFile = file;
        const bytes = Number(file.size);
        const modified = Date.parse(file.lastModified);
        const rows = [
            ['Name', baseName(file.name)],
            ['Path', String(file.name).replace(/\\/g, '/')],
            ['Folder', dirName(file.name) || '—'],
            ['Size', isFinite(bytes) ? `${file.formattedSize || formatBytes(bytes)} (${bytes.toLocaleString()} bytes)` : (file.formattedSize || '—')],
            ['Kind', { image: 'Photo', video: 'Video', audio: 'Music', doc: 'Document', archive: 'Archive', other: 'File' }[kind]],
            ['Type', file.type || fileExtension(file).toUpperCase() || '—'],
            ['Modified', isNaN(modified) ? (file.lastModified || '—') : `${new Date(modified).toLocaleString()} (${timeAgo(file.lastModified)})`],
            ['Link', absoluteUrl(file.downloadUrl || mediaUrl(file))]
        ];
        infoList.replaceChildren();
        rows.forEach(([k, v]) => {
            const dt = document.createElement('dt'); dt.textContent = k;
            const dd = document.createElement('dd'); dd.textContent = v;
            infoList.append(dt, dd);
        });
        document.getElementById('info-title').textContent = baseName(file.name);
        const thumb = document.getElementById('info-thumb');
        thumb.className = `file-thumb kind-${kind}`;
        thumb.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${KIND_ICONS[kind]}</svg>`;
        infoOverlay.classList.add('active');
    }
    function hideFileInfo() { infoOverlay.classList.remove('active'); infoFile = null; }
    document.getElementById('info-close').addEventListener('click', hideFileInfo);
    infoOverlay.addEventListener('click', e => { if (e.target === infoOverlay) hideFileInfo(); });
    document.getElementById('info-copy').addEventListener('click', async () => {
        if (!infoFile) return;
        toast(await copyText(absoluteUrl(infoFile.downloadUrl || mediaUrl(infoFile))) ? 'Link copied' : 'Could not copy the link');
    });

    function fileKindOf(file) {
        if (file._k) return file._k;
        let kind;
        if (isPhotoFile(file)) kind = 'image';
        else if (isVideoFile(file)) kind = 'video';
        else if (isAudioFile(file)) kind = 'audio';
        else {
            const ext = fileExtension(file);
            kind = DOC_EXT.has(ext) ? 'doc' : ARCHIVE_EXT.has(ext) ? 'archive' : 'other';
        }
        file._k = kind;
        return kind;
    }

    async function copyText(text) {
        try {
            if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
        } catch (_) { /* fall through */ }
        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.cssText = 'position:fixed;top:-100px;opacity:0';
        document.body.appendChild(area);
        area.select();
        let ok = false;
        try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
        area.remove();
        return ok;
    }

    async function shareFiles(list) {
        if (!list.length) return;
        const urls = list.map(file => absoluteUrl(file.downloadUrl || mediaUrl(file)));
        if (navigator.share) {
            try {
                await navigator.share(list.length === 1
                    ? { title: baseName(list[0].name), url: urls[0] }
                    : { title: `${list.length} files`, text: urls.join('\n') });
                return;
            } catch (error) {
                if (error && error.name === 'AbortError') return;
            }
        }
        const ok = await copyText(urls.join('\n'));
        toast(ok ? (list.length === 1 ? 'Link copied' : `${list.length} links copied`) : 'Could not copy the link');
    }

    function openFile(file, kind) {
        if (kind === 'image') openPhoto(file);
        else if (kind === 'video') playNetworkVideo(file);
        else if (kind === 'audio') {
            const index = musicQueue.findIndex(track => track.name === file.name);
            if (index >= 0) playTrackAt(index);
        }
    }

    const ICON_MORE = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="12" cy="19" r="1.9"/></svg>';
    const ICON_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.8 2.8L16 9.8"/></svg>';
    const ICON_OPEN = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z"/></svg>';
    const filesSection = document.getElementById('files-section');
    const sheetOverlay = document.getElementById('sheet-overlay');
    const filesSelectToggle = document.getElementById('select-toggle');

    function setSelectMode(on) {
        selectMode = on;
        if (on && streamSelect) setStreamSelect(null);
        filesSection.classList.toggle('select-mode', on);
        filesSelectToggle.textContent = on ? 'Done' : 'Select';
        selected.clear();
        syncRowSelection();
        syncSelectionUI();
    }

    function closeSheet() { sheetOverlay.classList.remove('active'); sheetOverlay.setAttribute('aria-hidden', 'true'); }
    function openSheet(file, kind) {
        const name = baseName(file.name);
        document.getElementById('sheet-name').textContent = name;
        document.getElementById('sheet-meta').textContent = [file.formattedSize || formatBytes(file.size), timeAgo(file.lastModified)].filter(Boolean).join(' · ');
        const thumb = document.getElementById('sheet-thumb');
        thumb.className = `file-thumb kind-${kind}`;
        thumb.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${KIND_ICONS[kind]}</svg>`;
        const list = document.getElementById('sheet-actions');
        list.replaceChildren();
        const add = (label, icon, handler, cls = '', href = '') => {
            const el = document.createElement(href ? 'a' : 'button');
            el.className = `sheet-item ${cls}`.trim();
            if (href) { el.href = href; el.setAttribute('download', name); } else el.type = 'button';
            el.innerHTML = `<span class="sheet-ico">${icon}</span><span>${label}</span>`;
            el.addEventListener('click', () => { closeSheet(); if (handler) setTimeout(handler, 60); });
            list.appendChild(el);
        };
        if (kind === 'image') add('Open', ICON_OPEN, () => openFile(file, kind));
        else if (kind === 'video') add('Play', ICON_OPEN, () => openFile(file, kind));
        else if (kind === 'audio') add('Play', ICON_OPEN, () => openFile(file, kind));
        add('Select', ICON_CHECK, () => { if (!selectMode) setSelectMode(true); selected.add(file.name); syncRowSelection(); syncSelectionUI(); });
        add('Details', ICON_INFO, () => showFileInfo(file, kind));
        add('Share link', ICON_SHARE, () => shareFiles([file]));
        add('Download', ICON_DOWNLOAD, null, '', file.downloadUrl);
        add('Delete', ICON_TRASH, () => confirmDeleteFile(file.name), 'danger');
        sheetOverlay.classList.add('active');
        sheetOverlay.setAttribute('aria-hidden', 'false');
    }
    sheetOverlay.addEventListener('click', e => { if (e.target === sheetOverlay) closeSheet(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeSheet(); closeDest(); } });

    function buildFileRow(file) {
        const kind = fileKindOf(file);
        const name = baseName(file.name);
        const ext = fileExtension(file);
        const row = document.createElement('article');
        row.className = 'file-row';
        row.dataset.fileName = file.name;
        const isSel = selected.has(file.name);
        if (isSel) row.classList.add('is-selected');

        const check = document.createElement('label');
        check.className = 'file-check';
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.className = 'file-select';
        box.dataset.fileName = file.name;
        box.checked = isSel;
        box.setAttribute('aria-label', `Select ${name}`);
        check.appendChild(box);

        const main = document.createElement('div');
        main.className = 'file-main';
        main.tabIndex = 0;
        main.setAttribute('role', 'button');

        const thumb = document.createElement('div');
        thumb.className = `file-thumb kind-${kind}`;
        thumb.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${KIND_ICONS[kind]}</svg>`;
        if (kind === 'image') {
            const img = document.createElement('img');
            img.alt = '';
            img.draggable = false;
            img.onerror = () => img.remove();
            thumb.appendChild(img);
            photoLazy.observe(thumb, () => loadPhotoThumb(img, file));
        }

        const info = document.createElement('div');
        info.className = 'file-info';
        const title = document.createElement('div');
        title.className = 'file-name';
        title.textContent = name;
        const meta = document.createElement('div');
        meta.className = 'file-meta';
        meta.textContent = [file.formattedSize || formatBytes(file.size), timeAgo(file.lastModified), ext ? ext.toUpperCase() : ''].filter(Boolean).join(' · ');
        info.append(title, meta);
        main.append(thumb, info);

        const more = document.createElement('button');
        more.type = 'button';
        more.className = 'file-more';
        more.setAttribute('aria-label', `Options for ${name}`);
        more.innerHTML = ICON_MORE;

        row.append(check, main, more);
        return row;
    }

    // One set of listeners for the whole list (tap / long-press / right-click / keyboard)
    {
        let timer = null, startX = 0, startY = 0, longPressed = false;
        const cancel = () => { clearTimeout(timer); timer = null; };
        const rowFile = el => {
            const row = el.closest && el.closest('.file-row');
            const file = row && fileMap.get(row.dataset.fileName);
            return file ? { row, file } : null;
        };
        fileList.addEventListener('pointerdown', e => {
            if (e.target.closest('.file-check, .file-more') || (e.pointerType === 'mouse' && e.button !== 0)) return;
            const hit = rowFile(e.target);
            if (!hit) return;
            longPressed = false; startX = e.clientX; startY = e.clientY;
            cancel();
            timer = setTimeout(() => {
                longPressed = true;
                if (navigator.vibrate) { try { navigator.vibrate(12); } catch (_) {} }
                openSheet(hit.file, fileKindOf(hit.file));
            }, 480);
        });
        fileList.addEventListener('pointermove', e => { if (timer && Math.hypot(e.clientX - startX, e.clientY - startY) > 10) cancel(); });
        ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => fileList.addEventListener(t, cancel));
        window.addEventListener('scroll', cancel, { passive: true });
        fileList.addEventListener('contextmenu', e => {
            const hit = rowFile(e.target);
            if (!hit) return;
            e.preventDefault();
            if (!longPressed) openSheet(hit.file, fileKindOf(hit.file));
        });
        fileList.addEventListener('click', e => {
            const hit = rowFile(e.target);
            if (!hit) return;
            const kind = fileKindOf(hit.file);
            if (e.target.closest('.file-more')) { e.stopPropagation(); openSheet(hit.file, kind); return; }
            if (!e.target.closest('.file-main')) return;
            if (longPressed) { longPressed = false; return; }
            if (selectMode) {
                const box = hit.row.querySelector('.file-select');
                box.checked = !box.checked;
                box.dispatchEvent(new Event('change', { bubbles: true }));
            } else if (kind === 'image' || kind === 'video' || kind === 'audio') openFile(hit.file, kind);
            else openSheet(hit.file, kind);
        });
        fileList.addEventListener('keydown', e => {
            if (e.target.classList.contains('file-main') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.target.click(); }
        });
    }

    function syncRowSelection() {
        fileList.querySelectorAll('.file-row').forEach(row => {
            const on = selected.has(row.dataset.fileName);
            row.classList.toggle('is-selected', on);
            const box = row.querySelector('.file-select');
            if (box) box.checked = on;
        });
    }

    let visibleFiles = [];
    const fileChunks = createChunkedList(fileList, buildFileRow, { chunk: 50 });
    function drawFileList(keepDepth) {
        const q = fileQuery.trim().toLowerCase();
        visibleFiles = allFiles.filter(file =>
            (fileKind === 'all' || fileKindOf(file) === fileKind) &&
            (!q || lowerBase(file).includes(q)));
        noFilesMessage.textContent = allFiles.length ? 'No files match your filter.' : 'No files found in the shared folder.';
        noFilesMessage.style.display = visibleFiles.length ? 'none' : 'block';
        fileChunks.set(visibleFiles, keepDepth);
        syncSelectionUI();
    }

    // Fetching: one request at a time; bursts (e.g. many uploads finishing) collapse into one refresh
    let fetchTimer = 0, fetching = false, fetchAgain = false, lastSig = '';
    async function fetchFilesNow() {
        try {
            const response = await fetch('/api/files');
            if (!response.ok) {
                const errorText = await response.text();
                console.error('Error fetching files:', response.status, errorText);
                lastSig = '';
                fileList.replaceChildren();
                noFilesMessage.textContent = `Error loading files: ${errorText}`;
                noFilesMessage.style.display = 'block';
                downloadAllZipButton.style.display = 'none';
                return;
            }
            const data = await response.json();
            renderFiles(data.files);
        } catch (error) {
            console.error('Failed to fetch files:', error);
            lastSig = '';
            fileList.replaceChildren();
            noFilesMessage.textContent = 'Could not connect to server or error fetching files.';
            noFilesMessage.style.display = 'block';
            downloadAllZipButton.style.display = 'none';
        }
    }
    function runFetch() {
        if (fetching) { fetchAgain = true; return Promise.resolve(); }
        fetching = true;
        return fetchFilesNow().finally(() => {
            fetching = false;
            if (fetchAgain) { fetchAgain = false; runFetch(); }
        });
    }
    function fetchFiles() { clearTimeout(fetchTimer); fetchTimer = 0; return runFetch(); }
    function fetchFilesSoon(ms = 1500) {
        if (!fetchTimer) fetchTimer = setTimeout(() => { fetchTimer = 0; runFetch(); }, ms);
    }

    // Library index: classify every file once, then each tab only draws when it is actually on screen
    const folderCovers = new Map();     // folder -> cover image url
    const dirty = { photo: false, video: false, music: false, files: false };
    const sectionVisible = id => !document.getElementById(id).classList.contains('view-section-hidden');
    function indexLibrary() {
        fileMap.clear();
        folderCovers.clear();
        const photos = [], tracks = [], videos = [];
        for (const file of allFiles) {
            fileMap.set(file.name, file);
            if (isPhotoFile(file)) {
                photos.push(file);
                const dir = dirName(file.name);
                if (!folderCovers.has(dir) && COVER_NAME.test(stripExt(baseName(file.name)))) folderCovers.set(dir, absoluteUrl(mediaUrl(file)));
            }
            if (isAudioFile(file)) tracks.push(file);
            if (isVideoFile(file)) { file._t = Date.parse(file.lastModified) || 0; videos.push(file); }
        }
        photoList = photos;
        musicQueue = tracks;
        allVideos = videos;
        musicIndex = musicCurrentName ? tracks.findIndex(file => file.name === musicCurrentName) : -1;
    }
    function updateCounts() {
        const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
        filesCount.textContent = plural(allFiles.length, 'file', 'files');
        if (photoCount) photoCount.textContent = plural(photoList.length, 'photo', 'photos');
        if (musicCount) musicCount.textContent = plural(musicQueue.length, 'track', 'tracks');
        if (videoCount) videoCount.textContent = plural(allVideos.length, 'video', 'videos');
        if (musicShuffleAll) musicShuffleAll.hidden = musicQueue.length < 2;
        downloadAllZipButton.style.display = allFiles.length ? '' : 'none';
    }
    function renderPending(keepDepth) {
        if (!appReady) return;
        if (dirty.files && sectionVisible('files-section')) { dirty.files = false; drawFileList(keepDepth); }
        if (dirty.photo && sectionVisible('photo-section')) { dirty.photo = false; drawPhotoGrid(keepDepth); }
        if (dirty.video && sectionVisible('video-section')) { dirty.video = false; drawVideoGrid(keepDepth); }
        if (dirty.music && sectionVisible('music-section')) { dirty.music = false; drawMusicList(keepDepth); }
    }

    function renderFiles(files) {
        const next = files || [];
        const sig = listSignature(next);
        if (sig === lastSig) return;          // identical listing: keep the DOM as it is
        lastSig = sig;
        allFiles = next;
        const names = new Set(allFiles.map(file => file.name));
        [...selected].forEach(name => { if (!names.has(name)) selected.delete(name); });
        indexLibrary();
        updateCounts();
        syncPhotoViewer();
        updateTrackUI();
        updatePlayState();
        dirty.files = dirty.photo = dirty.video = dirty.music = true;
        renderPending(true);                   // keeps the scroll depth of lists that are on screen
    }

    fileSearch.addEventListener('input', debounce(() => { fileQuery = fileSearch.value; drawFileList(); }, 140));
    fileChips.addEventListener('click', event => {
        const chip = event.target.closest('.yt-chip');
        if (!chip) return;
        fileKind = chip.dataset.kind;
        fileChips.querySelectorAll('.yt-chip').forEach(c => c.classList.toggle('active', c === chip));
        drawFileList();
    });

    function confirmDeleteFile(fileName) {
        // Check localStorage preference first
        const doNotAskAgain = localStorage.getItem('doNotAskAgainDelete') === 'true';

        if (doNotAskAgain) {
            deleteFile(fileName); // Proceed directly if preference is set
        } else {
            showConfirmModal(`Delete "${baseName(fileName)}"?`, (confirmed) => { // Shorter message
                if (confirmed) {
                    deleteFile(fileName);
                }
            });
        }
    }
    function showError(err) {
        const errorMsg = document.createElement('p');
        errorMsg.textContent = err;
        errorMsg.style.color = 'var(--error-color)';
        errorMsg.style.marginTop = '10px';
        errorMsg.style.textAlign = 'center';
        uploadProgressContainer.appendChild(errorMsg); // Temporary display area
        setTimeout(() => errorMsg.remove(), 5000); // Remove after 5 seconds

    }

    async function deleteFile(fileName) {
        try {
            const response = await fetch('/api/delete', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ filename: fileName })
            });
            const result = await response.json();
            if (response.ok) {
                selected.delete(fileName);
                toast('File deleted');
                fetchFiles();
            } else {
                // Using a custom message display instead of alert
                console.error(`Error deleting file: ${result.error || 'Unknown error'}`);

                showError(
                    `Failed to delete ${baseName(fileName)}: ${result.error || 'Unknown error'}`
                )

            }
        } catch (error) {
            console.error('Failed to send delete request:', error);
            showError(
                `Failed to send delete request for "${baseName(fileName)}". Please check network.`
            )
        }
    }


    // --- Drag and Drop & File Upload ---
    document.getElementById('pick-files').addEventListener('click', event => { event.stopPropagation(); fileInput.click(); });
    document.getElementById('pick-folder').addEventListener('click', event => { event.stopPropagation(); folderInput.click(); });
    const mediaInput = document.getElementById('media-input');
    document.getElementById('pick-media').addEventListener('click', event => { event.stopPropagation(); mediaInput.click(); });
    mediaInput.addEventListener('change', event => {
        if (event.target.files.length) handleFiles(event.target.files);
        event.target.value = '';
    });
    dropZone.addEventListener('click', event => {
        if (event.target.closest('button, select, label, input')) return;
        fileInput.click();
    });

    dropZone.addEventListener('dragover', (event) => {
        event.preventDefault();
        dropZone.classList.add('dragover');
    });

    dropZone.addEventListener('dragleave', () => {
        dropZone.classList.remove('dragover');
    });

    // Reads dropped files and (where the browser allows) whole folders.
    async function collectDropped(dataspotcast) {
        const entries = [...(dataspotcast.items || [])]
            .map(item => (item.webkitGetAsEntry ? item.webkitGetAsEntry() : null))
            .filter(Boolean);
        if (!entries.length) return [...dataspotcast.files].map(file => ({ file, path: file.name }));
        const out = [];
        const walk = async (entry, prefix) => {
            if (entry.isFile) {
                const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
                out.push({ file, path: prefix + entry.name });
            } else if (entry.isDirectory) {
                const reader = entry.createReader();
                let batch;
                do {
                    batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
                    await Promise.all(batch.map(child => walk(child, `${prefix}${entry.name}/`)));
                } while (batch.length);
            }
        };
        await Promise.all(entries.map(entry => walk(entry, '')));
        return out;
    }

    dropZone.addEventListener('drop', (event) => {
        event.preventDefault();
        dropZone.classList.remove('dragover');
        collectDropped(event.dataspotcast)
            .then(list => list.forEach(({ file, path }) => uploadFile(file, path)))
            .catch(error => { console.error('Drop failed:', error); showError('Could not read the dropped items.'); });
    });

    fileInput.addEventListener('change', (event) => {
        const files = event.target.files;
        if (files.length > 0) {
            handleFiles(files);
        }
        // Clear the file input so the same file can be selected again
        event.target.value = '';
    });

    folderInput?.addEventListener('change', event => {
        if (event.target.files.length) handleFiles(event.target.files);
        event.target.value = '';
    });

    function handleFiles(files) {
        Array.from(files).forEach(file => uploadFile(file, file.webkitRelativePath || file.name));
    }

    const uploadSummary = document.getElementById('upload-summary');
    const queueHead = document.getElementById('queue-head');
    let activeUploads = 0;
    function syncQueueUI() {
        uploadSummary.hidden = activeUploads === 0;
        const queued = uploadQueue.length;
        uploadSummary.textContent = queued ? `${activeUploads - queued} uploading · ${queued} queued` : `${activeUploads} uploading`;
        queueHead.hidden = uploadProgressContainer.querySelector('.progress-bar-item') === null;
    }
    document.getElementById('queue-clear').addEventListener('click', () => {
        uploadProgressContainer.querySelectorAll('.progress-bar-item.done, .progress-bar-item.failed').forEach(el => el.remove());
        syncQueueUI();
    });

    // Only a few uploads run at once; the rest wait their turn (hundreds of simultaneous requests choke phones and routers)
    const UPLOAD_CONCURRENCY = 3;
    const uploadQueue = [];
    let uploadsRunning = 0;
    function pumpUploads() {
        while (uploadsRunning < UPLOAD_CONCURRENCY && uploadQueue.length) {
            const job = uploadQueue.shift();
            uploadsRunning++;
            job.started = true;
            job.start();
        }
        syncQueueUI();
    }

    function uploadFile(file, relativePath = file.name) {
        const target = `${activeUploadRoot}/${relativePath.replace(/\\/g, '/')}`;
        const name = baseName(relativePath);
        const kind = fileKindOf({ name, type: file.type });
        const total = formatBytes(file.size);

        const item = document.createElement('div');
        item.className = 'progress-bar-item';
        item.innerHTML = `
            <div class="pi-thumb file-thumb kind-${kind}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${KIND_ICONS[kind]}</svg></div>
            <div class="pi-body">
                <div class="pi-head"><span class="pi-name"></span><span class="pi-percent">0%</span></div>
                <div class="progress-bar"><div class="progress-bar-fill"></div></div>
                <div class="progress-bar-status">Queued</div>
            </div>
            <button type="button" class="pi-btn" aria-label="Cancel upload"></button>`;
        item.querySelector('.pi-name').textContent = name;
        const fill = item.querySelector('.progress-bar-fill');
        const percentEl = item.querySelector('.pi-percent');
        const status = item.querySelector('.progress-bar-status');
        const btn = item.querySelector('.pi-btn');
        const X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
        const RETRY = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.6-5.9M20 4v4h-4"/></svg>';
        btn.innerHTML = X;
        uploadProgressContainer.append(item);   // queue order = processing order, so active uploads stay on top
        activeUploads++;

        let finished = false, startedAt = 0, xhr = null;
        const job = { started: false, start: null };
        const finish = (state, message) => {
            if (finished) return;
            finished = true;
            activeUploads = Math.max(0, activeUploads - 1);
            if (job.started) uploadsRunning = Math.max(0, uploadsRunning - 1);
            item.classList.add(state);
            status.textContent = message;
            if (state === 'done') {
                fill.style.width = '100%';
                percentEl.textContent = '✓';
                btn.remove();
                setTimeout(() => { item.remove(); syncQueueUI(); }, 6000);
                fetchFilesSoon();
            } else {
                btn.innerHTML = RETRY;
                btn.setAttribute('aria-label', 'Retry upload');
                btn.dataset.mode = 'retry';
            }
            pumpUploads();
        };

        btn.addEventListener('click', () => {
            if (btn.dataset.mode === 'retry') { item.remove(); syncQueueUI(); uploadFile(file, relativePath); }
            else if (!job.started) {
                const i = uploadQueue.indexOf(job);
                if (i >= 0) uploadQueue.splice(i, 1);
                finish('failed', 'Cancelled');
            } else if (xhr) xhr.abort();
        });

        job.start = () => {
            startedAt = Date.now();
            status.textContent = 'Starting…';
            const formData = new FormData();
            formData.append('file', file, target);
            xhr = new XMLHttpRequest();
            xhr.upload.addEventListener('progress', event => {
                if (!event.lengthComputable) return;
                const pct = (event.loaded / event.total) * 100;
                const secs = Math.max(.25, (Date.now() - startedAt) / 1000);
                fill.style.width = pct.toFixed(1) + '%';
                percentEl.textContent = `${pct.toFixed(0)}%`;
                status.textContent = `${formatBytes(event.loaded, 1)} of ${total} · ${formatBytes(event.loaded / secs, 1)}/s`;
            });
            xhr.addEventListener('load', () => {
                if (xhr.status >= 200 && xhr.status < 300) finish('done', `Uploaded · ${total}`);
                else {
                    console.error('Upload failed:', xhr.status, xhr.responseText);
                    finish('failed', `Failed (${xhr.status}) ${xhr.responseText || ''}`.trim());
                }
            });
            xhr.addEventListener('error', () => finish('failed', 'Network error'));
            xhr.addEventListener('abort', () => finish('failed', 'Cancelled'));
            xhr.open('POST', '/api/upload', true);
            xhr.send(formData);
        };

        uploadQueue.push(job);
        pumpUploads();
    }

    /**
     * Formats bytes into a human-readable string (e.g., 1.23 MB).
     * @param {number} bytes The number of bytes.
     * @param {number} decimals The number of decimal places for the output.
     * @returns {string} Formatted size string.
     * This is, of course, GPT. If you said you have more than 1TB, I won't believe you, and YB is a trillion TB. :)
     */
    function formatBytes(bytes, decimals = 2) {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const dm = decimals < 0 ? 0 : decimals;
        const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
    }

    pasteButton.addEventListener('click', async () => {
        try {
            const text = await navigator.clipboard.readText();
            if (text.length > 0) {
                // Determine the next available filename
                let pasteIndex = 1;
                let fileName = `paste_${pasteIndex}.txt`;
                const existingFiles = new Set(allFiles.map(file => baseName(file.name)));

                while (existingFiles.has(fileName)) {
                    pasteIndex++;
                    fileName = `paste_${pasteIndex}.txt`;
                }

                const blob = new Blob([text], { type: 'text/plain' });
                const file = new File([blob], fileName, { type: 'text/plain', lastModified: new Date().getTime() });
                uploadFile(file, fileName); // Use the uploadFile function
            } else {
                showError('Clipboard is empty or contains no text.', 'info');
            }
        } catch (err) {
            console.error('Failed to read clipboard contents: ', err);
            showError('Failed to read clipboard. Please grant clipboard permissions.', 'error');
        }
    });
    // --- Selection ---
    let selectionBarTimer = 0;
    function setSelectionBarVisible(show) {
        clearTimeout(selectionBarTimer);
        if (show) {
            selectionBar.classList.remove('leaving');
            selectionBar.hidden = false;
        } else if (!selectionBar.hidden && !selectionBar.classList.contains('leaving')) {
            selectionBar.classList.add('leaving');
            selectionBarTimer = setTimeout(() => { selectionBar.hidden = true; selectionBar.classList.remove('leaving'); }, 180);
        }
    }
    function syncSelectionUI() {
        const total = visibleFiles.length;
        let hits = 0;
        if (total) for (const file of visibleFiles) if (selected.has(file.name)) hits++;
        selectAllCheckbox.checked = total > 0 && hits === total;
        selectAllCheckbox.indeterminate = hits > 0 && hits < total;
        const count = selected.size;
        const show = (selectMode || streamSelect !== null) && count > 0;   // bar only exists while something is picked
        setSelectionBarVisible(show);
        document.body.classList.toggle('has-selection', show);
        const ctxList = streamSelect ? STREAM_SELECT[streamSelect].files() : visibleFiles;
        selectionCount.textContent = `${count}/${ctxList.length}`;
        const allBtn = document.getElementById('sel-all');
        const everything = ctxList.length > 0 && ctxList.every(f => selected.has(f.name));
        allBtn.title = allBtn.ariaLabel = everything ? 'Deselect all' : 'Select all';
        allBtn.classList.toggle('active', everything);
        let bytes = 0;
        selected.forEach(name => { const f = fileMap.get(name); if (f && f.size) bytes += f.size; });
        selectionSize.textContent = bytes ? formatBytes(bytes, 1) : '';
        selectionSize.hidden = !bytes;
        ['sel-share', 'sel-delete', 'sel-zip'].forEach(id => { document.getElementById(id).disabled = count === 0; });
        downloadAllZipButton.textContent = count ? `Download Selected (${count})` : 'Download All as Zip';
    }

    // "All" selects every file that matches the filter, including rows not drawn yet
    selectAllCheckbox.addEventListener('change', () => {
        const on = selectAllCheckbox.checked;
        visibleFiles.forEach(file => { if (on) selected.add(file.name); else selected.delete(file.name); });
        syncRowSelection();
        syncSelectionUI();
        exitSelectIfEmpty();
    });
    fileList.addEventListener('change', event => {
        if (!event.target.classList.contains('file-select')) return;
        const box = event.target;
        if (box.checked) selected.add(box.dataset.fileName); else selected.delete(box.dataset.fileName);
        box.closest('.file-row').classList.toggle('is-selected', box.checked);
        syncSelectionUI();
        exitSelectIfEmpty();
    });
    filesSelectToggle.addEventListener('click', () => setSelectMode(!selectMode));
    document.getElementById('sel-clear').addEventListener('click', () => { setStreamSelect(null); setSelectMode(false); });
    document.getElementById('sel-all').addEventListener('click', () => {
        const list = streamSelect ? STREAM_SELECT[streamSelect].files() : visibleFiles;
        const everything = list.length > 0 && list.every(f => selected.has(f.name));
        list.forEach(f => { if (everything) selected.delete(f.name); else selected.add(f.name); });
        syncStreamCards();
        syncRowSelection();
        syncSelectionUI();
        exitSelectIfEmpty();
    });
    document.getElementById('sel-invert').addEventListener('click', () => {
        const list = streamSelect ? STREAM_SELECT[streamSelect].files() : visibleFiles;
        list.forEach(f => { if (selected.has(f.name)) selected.delete(f.name); else selected.add(f.name); });
        syncStreamCards();
        syncRowSelection();
        syncSelectionUI();
        exitSelectIfEmpty();
    });
    document.getElementById('sel-share').addEventListener('click', () => shareFiles(allFiles.filter(file => selected.has(file.name))));
    document.getElementById('sel-zip').addEventListener('click', () => downloadZip([...selected]));
    document.getElementById('sel-delete').addEventListener('click', () => {
        const names = [...selected];
        if (!names.length) return;
        const [one, many] = ({ photo: ['photo', 'photos'], video: ['video', 'videos'], music: ['track', 'tracks'] })[streamSelect] || ['file', 'files'];
        showConfirmModal(`Delete ${names.length} ${names.length === 1 ? one : many}?`, async confirmed => {
            if (!confirmed) return;
            let failed = 0;
            for (const filename of names) {
                try {
                    const res = await fetch('/api/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ filename }) });
                    if (!res.ok) failed++;
                } catch (_) { failed++; }
            }
            toast(failed ? `${failed} could not be deleted` : 'Deleted');
            setStreamSelect(null);
            setSelectMode(false);
            fetchFiles();
        });
    });

    const downloadZip = (files) => {
        //this is a workaround to make the user download when the request start
        const form = document.createElement('form');
        form.method = 'POST';
        form.action = '/api/zip';
        form.style.display = 'none';

        files.forEach(file => {
            const input = document.createElement('input');
            input.type = 'hidden';
            input.name = 'f';
            input.value = file;
            form.appendChild(input);
        });

        document.body.appendChild(form);
        form.submit();
        document.body.removeChild(form);
    };

    downloadAllZipButton.addEventListener('click', () => downloadZip([...selected]));

    // Initial load of files when the page is ready
    appReady = true;
    fetchFiles();

    // --- Whole-app fullscreen ---
    const appFsBtn = document.getElementById('app-fs-toggle');
    function appFsUpdate() {
        const on = fsElement() === document.documentElement;
        document.body.classList.toggle('app-fs', on);
        appFsBtn.innerHTML = on ? FS_ICON_OUT : FS_ICON_IN;
        appFsBtn.setAttribute('aria-label', on ? 'Exit fullscreen' : 'Enter fullscreen');
        appFsBtn.title = on ? 'Exit fullscreen' : 'Fullscreen';
    }
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: fullscreen)').matches || window.navigator.standalone === true;
    if (!isStandalone) {           // already running like a native app: no button needed
        appFsBtn.hidden = false;
        appFsBtn.addEventListener('click', async () => {
            if (!fsSupported(document.documentElement)) {
                // iPhone Safari can't fullscreen a web page: point to the native-app route
                toast('Tap Share → Add to Home Screen for fullscreen');
                return;
            }
            try {
                if (fsElement()) await fsExit();
                else await fsRequest(document.documentElement);
            } catch (_) { toast('Fullscreen isn’t available here'); }
        });
    }
    ['fullscreenchange', 'webkitfullscreenchange'].forEach(ev => document.addEventListener(ev, () => { appFsUpdate(); pvUpdateFsUI(); }));
    appFsUpdate();
});
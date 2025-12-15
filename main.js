// ---- DOM ----
const elList = document.getElementById("photoList");
const elResult = document.getElementById("result");
const elCheck = document.getElementById("checkBtn");
const elShuffle = document.getElementById("shuffleBtn");
const elChecks = document.getElementById("checksCounter");

// Modal
const elModal = document.getElementById("modal");
const elModalImg = document.getElementById("modalImg");
const elModalMeta = document.getElementById("modalMeta");
const elModalClose = document.getElementById("modalClose");
const elModalPrev = document.getElementById("modalPrev");
const elModalNext = document.getElementById("modalNext");

// ---- state ----
let currentOrder = [];
let currentPreviewIndex = 0;
let isDragging = false;

let dayKey = "";
let solvedToday = false;
let correctIdOrder = [];
let puzzlePhotos = [];

let checks = 0;

// -------------------- RNG --------------------
function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
        a |= 0;
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
function hashToSeed(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}
function shuffleWithRng(arr, rng) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}
function pickUnique(arr, n, rng) {
    const a = [...arr];
    const out = [];
    while (a.length && out.length < n) {
        const idx = Math.floor(rng() * a.length);
        out.push(a.splice(idx, 1)[0]);
    }
    return out;
}

// -------------------- UI --------------------
function clearResult() {
    elResult.textContent = "";
    elResult.classList.remove("ok", "bad");
}
function showResult(ok, text) {
    elResult.textContent = text;
    elResult.classList.toggle("ok", ok);
    elResult.classList.toggle("bad", !ok);
}
function hideAges() {
    Array.from(elList.querySelectorAll(".age-tag")).forEach(x => x.remove());
}
function updateChecksUI() {
    if (!elChecks) return;
    elChecks.textContent = `Checks: ${checks}`;
}

// -------------------- Pacific DayKey (1am reset) --------------------
function getPacificParts(d = new Date()) {
    const fmt = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Los_Angeles",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        hour12: false,
    });
    const parts = fmt.formatToParts(d);
    const map = {};
    for (const p of parts) if (p.type !== "literal") map[p.type] = p.value;
    return { y: map.year, m: map.month, day: map.day, hour: Number(map.hour) };
}
function getDayKeyPacific1am() {
    let d = new Date();
    let p = getPacificParts(d);
    if (p.hour < 1) {
        d = new Date(Date.now() - 2 * 60 * 60 * 1000);
        p = getPacificParts(d);
    }
    return `${p.y}-${p.m}-${p.day}`;
}

// -------------------- storage helpers --------------------
function storageKey(prefix) {
    return `mdpog_${prefix}_${dayKey}`;
}
function setSolved(flag) {
    solvedToday = flag;
    localStorage.setItem(storageKey("solved"), flag ? "1" : "0");
}
function loadSolved() {
    return localStorage.getItem(storageKey("solved")) === "1";
}
function savePuzzleSelection(srcList) {
    localStorage.setItem(storageKey("puzzle"), JSON.stringify(srcList));
}
function loadPuzzleSelection() {
    const raw = localStorage.getItem(storageKey("puzzle"));
    if (!raw) return null;
    try {
        const arr = JSON.parse(raw);
        return Array.isArray(arr) ? arr : null;
    } catch {
        return null;
    }
}
function loadChecks() {
    return Number(localStorage.getItem(storageKey("checks")) || "0");
}
function saveChecks(n) {
    localStorage.setItem(storageKey("checks"), String(n));
}

// ✅ 同一天每点一次 Reset/Shuffle 都不同（不污染 localStorage）
function nextShuffleN() {
    const k = storageKey("shuffle_n");
    const n = Number(sessionStorage.getItem(k) || "0") + 1;
    sessionStorage.setItem(k, String(n));
    return n;
}

// -------------------- load images list --------------------
async function loadImagesJson() {
    const res = await fetch("./img/images.json", { cache: "no-store" });
    if (!res.ok) throw new Error("Failed to load img/images.json");
    const arr = await res.json();
    if (!Array.isArray(arr)) throw new Error("images.json must be an array");
    return arr;
}

// -------------------- EXIF / filename fallback --------------------
function filenameKey(src) {
    const name = (src.split("/").pop() || "").toLowerCase();
    const m1 = name.match(/(20\d{2})[-_](\d{2})[-_](\d{2})/);
    if (m1) return `${m1[1]}-${m1[2]}-${m1[3]}`;
    const m2 = name.match(/(20\d{2})(\d{2})(\d{2})/);
    if (m2) return `${m2[1]}-${m2[2]}-${m2[3]}`;
    return name;
}
async function readExifDate(src) {
    try {
        if (!window.exifr) return null;
        const res = await fetch(src, { cache: "no-store" });
        if (!res.ok) return null;
        const blob = await res.blob();
        const data = await window.exifr.parse(blob, { tiff: true, exif: true });

        const dt =
            data?.DateTimeOriginal ||
            data?.CreateDate ||
            data?.DateTimeDigitized ||
            data?.ModifyDate;

        if (!dt) return null;

        const d = dt instanceof Date ? dt : new Date(dt);
        if (Number.isNaN(d.getTime())) return null;

        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        const dd = String(d.getDate()).padStart(2, "0");
        return `${yyyy}-${mm}-${dd}`;
    } catch {
        return null;
    }
}
async function enrichPhotosWithDate(srcList) {
    const out = [];
    for (const src of srcList) {
        const id = src.split("/").pop() || src;
        const exifDate = await readExifDate(src);
        if (exifDate) out.push({ id, src, dateKey: exifDate, dateSource: "exif" });
        else out.push({ id, src, dateKey: filenameKey(src), dateSource: "name" });
    }
    return out;
}

// -------------------- selection invalidation (pool change + missing files) --------------------
function hashList(list) {
    return String(hashToSeed(list.join("|")));
}
function savePoolHash(h) {
    localStorage.setItem(storageKey("poolhash"), h);
}
function loadPoolHash() {
    return localStorage.getItem(storageKey("poolhash"));
}
function selectionIsValid(selection, poolSet) {
    if (!Array.isArray(selection) || selection.length !== 6) return false;
    return selection.every(src => poolSet.has(src));
}
async function selectionHasNo404(selection) {
    try {
        const checks = await Promise.all(selection.map(async (src) => {
            const r = await fetch(src, { method: "HEAD", cache: "no-store" });
            return r.ok;
        }));
        return checks.every(Boolean);
    } catch {
        return false;
    }
}

// -------------------- render --------------------
function render(list) {
    currentOrder = list;
    elList.innerHTML = "";

    list.forEach((p, idx) => {
        const li = document.createElement("li");
        li.className = "photo-item";
        li.dataset.datekey = p.dateKey;
        li.dataset.id = p.id;

        li.innerHTML = `
      <div class="badge">${idx + 1}</div>
      <div class="thumb-btn" role="button" tabindex="0" aria-label="Open photo preview">
        <span class="thumb">
          <img src="${p.src}" alt="${p.id}" loading="lazy" draggable="false" />
        </span>
      </div>
    `;

        const thumb = li.querySelector(".thumb-btn");
        thumb.addEventListener("click", () => {
            if (isDragging) return;
            openPreviewById(p.id);
        });

        elList.appendChild(li);
    });

    clearResult();
}

function updateBadgeNumbers() {
    Array.from(elList.querySelectorAll(".badge")).forEach((b, i) => {
        b.textContent = String(i + 1);
    });

    const ids = Array.from(elList.querySelectorAll(".photo-item")).map(li => li.dataset.id);
    currentOrder = ids.map(id => puzzlePhotos.find(p => p.id === id)).filter(Boolean);
}

// -------------------- about age --------------------
function calcAgeText(dateKey) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
    if (!m) return dateKey;

    const y = Number(m[1]), mo = Number(m[2]) - 1, d = Number(m[3]);
    const shot = new Date(Date.UTC(y, mo, d));
    const now = new Date();

    let years = now.getUTCFullYear() - shot.getUTCFullYear();
    let months = now.getUTCMonth() - shot.getUTCMonth();
    if (months < 0) { years--; months += 12; }
    if (years < 0) years = 0;

    return `${years}y ${months}m`;
}
function revealAges() {
    hideAges();
    Array.from(elList.querySelectorAll(".photo-item")).forEach(li => {
        const id = li.dataset.id;
        const p = puzzlePhotos.find(x => x.id === id);
        if (!p) return;

        const age = calcAgeText(p.dateKey);
        const tag = document.createElement("div");
        tag.className = "age-tag";
        tag.textContent = `${age} · ${p.dateKey}`;
        li.appendChild(tag);
    });
}

// -------------------- modal preview --------------------
function openModal() {
    elModal.classList.add("open");
    elModal.setAttribute("aria-hidden", "false");
}
function closeModal() {
    elModal.classList.remove("open");
    elModal.setAttribute("aria-hidden", "true");
}
function setPreviewIndex(i) {
    if (!currentOrder.length) return;
    const n = currentOrder.length;
    currentPreviewIndex = (i + n) % n;
    const p = currentOrder[currentPreviewIndex];
    elModalImg.src = p.src;
    elModalMeta.textContent = `Photo ${currentPreviewIndex + 1} of ${n} • swipe left/right • tap image to close`;
}
function openPreviewById(id) {
    const idx = currentOrder.findIndex(p => p.id === id);
    setPreviewIndex(idx >= 0 ? idx : 0);
    openModal();
}
elModalClose.addEventListener("click", closeModal);
elModalPrev.addEventListener("click", () => setPreviewIndex(currentPreviewIndex - 1));
elModalNext.addEventListener("click", () => setPreviewIndex(currentPreviewIndex + 1));
elModalImg.addEventListener("click", closeModal);
elModal.addEventListener("click", (e) => {
    const t = e.target;
    if (t && t.dataset && t.dataset.close === "1") closeModal();
});
(function initSwipe() {
    let startX = 0, startY = 0, tracking = false;
    elModalImg.addEventListener("touchstart", (e) => {
        if (!elModal.classList.contains("open")) return;
        const t = e.touches && e.touches[0];
        if (!t) return;
        tracking = true;
        startX = t.clientX;
        startY = t.clientY;
    }, { passive: true });
    elModalImg.addEventListener("touchend", (e) => {
        if (!tracking) return;
        tracking = false;
        const t = e.changedTouches && e.changedTouches[0];
        if (!t) return;
        const dx = t.clientX - startX;
        const dy = t.clientY - startY;
        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.2) {
            if (dx < 0) setPreviewIndex(currentPreviewIndex + 1);
            else setPreviewIndex(currentPreviewIndex - 1);
        }
    }, { passive: true });
})();

// -------------------- sortable (swap) --------------------
function initSortable() {
    if (!window.Sortable) {
        setTimeout(initSortable, 50);
        return;
    }

    new Sortable(elList, {
        animation: 160,
        ghostClass: "sortable-ghost",
        chosenClass: "sortable-chosen",

        forceFallback: true,
        fallbackOnBody: true,
        fallbackTolerance: 3,

        delay: 180,
        delayOnTouchOnly: true,
        touchStartThreshold: 3,

        swap: true,
        swapClass: "swap-highlight",
        invertSwap: true,
        swapThreshold: 0.65,

        onStart: () => {
            isDragging = true;
            clearResult();
            hideAges(); // ✅ 一开始拖动就隐藏 ages
        },
        onEnd: () => {
            updateBadgeNumbers();
            clearResult();
            setTimeout(() => { isDragging = false; }, 180);
        },
        onUnchoose: () => {
            setTimeout(() => { isDragging = false; }, 180);
        },
    });
}

// -------------------- buttons --------------------
elCheck.addEventListener("click", () => {
    const ids = Array.from(elList.querySelectorAll(".photo-item")).map(li => li.dataset.id);
    const ok = ids.join("|") === correctIdOrder.join("|");

    if (ok) {
        const wasSolved = solvedToday;

        if (!wasSolved) {
            setSolved(true);
        }

        showResult(true, wasSolved
            ? "🎄 Nice — still solved! 🧑‍🎄"
            : `🎉🐶 Correct! You solved today’s puzzle. Solved in ${checks + 1} checks.`
        );

        revealAges();

        // if success set checks = 0
        checks = 0;
        saveChecks(checks);
        updateChecksUI();

    } else {
        checks += 1;
        saveChecks(checks);
        updateChecksUI();

        showResult(false, "❌ Not quite. Try again.");
        hideAges();
    }
});

elShuffle.addEventListener("click", () => {
    // ✅ 同一天每点一次都会不同
    const n = nextShuffleN();
    const rng = mulberry32(hashToSeed(dayKey + "|reshuffle|" + n));

    render(shuffleWithRng(puzzlePhotos, rng));
    updateBadgeNumbers();
    hideAges();
    clearResult();
});

// -------------------- init --------------------
(async function init() {
    dayKey = getDayKeyPacific1am();
    solvedToday = loadSolved();
    checks = loadChecks();
    updateChecksUI();

    const allSrc = await loadImagesJson();
    if (allSrc.length < 6) {
        showResult(false, "Need at least 6 images in img/");
        return;
    }

    const poolHash = hashList(allSrc);
    const prevPoolHash = loadPoolHash();
    const poolSet = new Set(allSrc);

    let selection = loadPuzzleSelection();
    let needRebuild = prevPoolHash !== poolHash;

    if (!needRebuild && !selectionIsValid(selection, poolSet)) needRebuild = true;
    if (!needRebuild && !(await selectionHasNo404(selection))) needRebuild = true;

    if (needRebuild) {
        const rng = mulberry32(hashToSeed(dayKey + "|" + poolHash));
        selection = pickUnique(allSrc, 6, rng);
        savePuzzleSelection(selection);
    }

    savePoolHash(poolHash);

    puzzlePhotos = await enrichPhotosWithDate(selection);

    // correct order by dateKey
    const sorted = [...puzzlePhotos].sort((a, b) =>
        a.dateKey < b.dateKey ? -1 : a.dateKey > b.dateKey ? 1 : 0
    );
    correctIdOrder = sorted.map(x => x.id);

    // deterministic start shuffle
    const startRng = mulberry32(hashToSeed(dayKey + "|start|" + poolHash));
    const startList = shuffleWithRng(puzzlePhotos, startRng);

    render(startList);
    initSortable();
    updateBadgeNumbers();

    if (solvedToday) {
        showResult(true, "✅ Solved today. You can still reorder and re-check.");
        revealAges();
    }
})();

/* ═══════════════════════════════════════════════════════════
   MCU TRACKER — MOVIES
   Loads from Firestore. No hardcoded movies (Admin adds them).
   ═══════════════════════════════════════════════════════════ */

import {
  collection,
  getDocs,
  query,
  where
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const db = window.__mcuDb;

if (!db) {
  console.error("❌ movies.js: Firebase not initialized");
} else {
  const $ = id => document.getElementById(id);

  /* ═══════════ STATE ═══════════ */
  let allMovies = [];
  let currentFilter = "all";
  let currentSearch = "";
  let currentSort = "default";
  let loadError = false;
  let currentNextMovie = null;

  /* ═══════════ SAFETY HELPERS ═══════════ */
  // Only allow normal web links (blocks javascript:, data:, etc.)
  function safeUrl(u) {
    if (typeof window.safeUrl === "function") return window.safeUrl(u);
    try {
      const raw = String(u || "").trim();
      if (!raw) return "";
      const url = new URL(raw);
      return (url.protocol === "https:" || url.protocol === "http:") ? url.href : "";
    } catch (e) { return ""; }
  }

  function fallbackPoster(title) {
    return "https://placehold.co/500x750/0d1422/00e5ff?text=" + encodeURIComponent(title || "MCU");
  }

  function toText(val) {
    if (Array.isArray(val)) return val.map(v => String(v || "").trim()).filter(Boolean).join(", ");
    return String(val || "").trim();
  }

  function toList(val) {
    if (Array.isArray(val)) return val.map(v => String(v || "").trim()).filter(Boolean);
    return String(val || "").split(",").map(v => v.trim()).filter(Boolean);
  }

  function parseSlot(val) {
    if (val === null || val === undefined || val === "") return 9999;
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 ? n : 9999;
  }

  /* ═══════════ LOAD FROM FIRESTORE ONLY ═══════════ */
  async function loadMoviesFromFirestore() {
    try {
      loadError = false;
      const q = query(collection(db, "movies"), where("status", "==", "published"));
      const snap = await getDocs(q);
      const movies = [];
      snap.forEach(d => {
        const data = d.data();
        movies.push({ id: d.id, ...data });
      });
      allMovies = movies;
      window.__mcuMovies = movies;
      console.log(`✅ Loaded ${movies.length} movies from Firestore`);
      return movies;
    } catch (e) {
      loadError = true;
      console.error("Failed to load movies:", e);
      return [];
    }
  }

  /* ═══════════ FILTER + SORT + SEARCH ═══════════ */
  function compareStoryOrder(a, b) {
    const sa = parseSlot(a.timelineSlot);
    const sb = parseSlot(b.timelineSlot);
    return sa - sb || (a.title || "").localeCompare(b.title || "");
  }

  function getFilteredMovies() {
    let result = [...allMovies];

    if (currentSearch) {
      const q = currentSearch.toLowerCase().trim();
      result = result.filter(m =>
        (m.title || "").toLowerCase().includes(q) ||
        (m.description || "").toLowerCase().includes(q) ||
        toText(m.cast).toLowerCase().includes(q) ||
        toText(m.genres).toLowerCase().includes(q) ||
        (m.phase || "").toLowerCase().includes(q) ||
        (m.category || "").toLowerCase().includes(q) ||
        String(m.year || "").includes(q)
      );
    }

    const watched = window.__mcuWatched || {};
    const favorites = window.__mcuFavorites || {};
    const dropped = window.__mcuDropped || {};

    if (currentFilter === "movie") {
      result = result.filter(m => (m.type || "movie") === "movie");
    } else if (currentFilter === "series") {
      result = result.filter(m => m.type === "series");
    } else if (currentFilter === "special") {
      result = result.filter(m => m.type === "special");
    } else if (currentFilter === "pre-mcu") {
      result = result.filter(m =>
        m.type === "pre-mcu" || (m.category || "").toLowerCase().includes("pre-mcu")
      );
    } else if (currentFilter.startsWith("cat:")) {
      const targetCat = currentFilter.slice(4).trim().toLowerCase();
      result = result.filter(m => (m.category || "").toLowerCase() === targetCat);
    } else if (currentFilter === "watched") {
      result = result.filter(m => watched[m.id]);
    } else if (currentFilter === "unwatched") {
      result = result.filter(m => !watched[m.id] && !dropped[m.id]);
    } else if (currentFilter === "favorites") {
      result = result.filter(m => favorites[m.id]);
    } else if (currentFilter === "dropped") {
      result = result.filter(m => dropped[m.id]);
    }

    switch (currentSort) {
      case "title":
        result.sort((a, b) => (a.title || "").localeCompare(b.title || ""));
        break;
      case "year":
        result.sort((a, b) =>
          (parseInt(a.year, 10) || 9999) - (parseInt(b.year, 10) || 9999) ||
          (a.releaseDate || "").localeCompare(b.releaseDate || "") ||
          compareStoryOrder(a, b)
        );
        break;
      case "rating":
        result.sort((a, b) =>
          (parseFloat(b.rating) || 0) - (parseFloat(a.rating) || 0) ||
          (a.title || "").localeCompare(b.title || "")
        );
        break;
      case "phase":
        result.sort((a, b) =>
          (a.phase || "").localeCompare(b.phase || "", undefined, { numeric: true }) ||
          compareStoryOrder(a, b)
        );
        break;
      case "default":
      default:
        result.sort(compareStoryOrder);
        break;
    }

    return result;
  }

  /* ═══════════ RENDER ═══════════ */
  function syncCardState(li, movieId) {
    const isWatched = !!(window.__mcuWatched || {})[movieId];
    const isFavorite = !!(window.__mcuFavorites || {})[movieId];
    const isDropped = !!(window.__mcuDropped || {})[movieId];

    const titleEl = li.querySelector(".movie-title");
    if (titleEl) {
      titleEl.style.textDecoration = isWatched ? "line-through" : "";
      titleEl.style.opacity = isWatched ? "0.6" : "";
    }

    const favBtn = li.querySelector('[data-action="favorite"]');
    if (favBtn) {
      favBtn.classList.toggle("active", isFavorite);
      favBtn.textContent = isFavorite ? "❤️" : "♡";
      favBtn.title = isFavorite ? "Remove from Favorites" : "Add to Favorites";
    }

    const dropBtn = li.querySelector('[data-action="dropped"]');
    if (dropBtn) {
      dropBtn.classList.toggle("active", isDropped);
      dropBtn.title = isDropped ? "Restore Movie" : "Drop Movie";
    }

    const cb = li.querySelector('[data-action="watched"]');
    if (cb) cb.checked = isWatched;

    const watchLabelSpan = li.querySelector(".watch-label span");
    if (watchLabelSpan) {
      watchLabelSpan.className = isWatched ? "watched-text" : "";
      watchLabelSpan.textContent = isWatched ? "Watched" : "Mark as watched";
    }

    const favInd = li.querySelector(".fav-indicator");
    if (favInd) favInd.textContent = isFavorite ? "❤️" : "♡";
  }

  function renderMovies(options) {
    const movieList = $("movieList");
    if (!movieList) return;

    const filtered = getFilteredMovies();

    // Fast path: if only tracker state changed and the visible card order is identical,
    // patch cards in place so animations don't replay and keyboard focus is preserved.
    if (options && options.inPlace) {
      const existingCards = movieList.querySelectorAll(".movie-card");
      if (
        existingCards.length === filtered.length &&
        filtered.length > 0 &&
        filtered.every((m, idx) => existingCards[idx].dataset.movieId === m.id)
      ) {
        filtered.forEach((m, idx) => syncCardState(existingCards[idx], m.id));
        updateStats();
        return;
      }
    }

    // Preserve focus target across full rebuilds
    const active = document.activeElement;
    const restoreAction = active && active.dataset ? active.dataset.action : null;
    const restoreId = active && active.dataset ? active.dataset.id : null;

    if (filtered.length === 0) {
      if (loadError && allMovies.length === 0) {
        movieList.innerHTML = `
          <li class="empty-state">
            <div class="empty-icon">⚠️</div>
            <p>Could not load movies. Please check your connection and try again.</p>
            <button type="button" class="btn btn-primary" id="retryMoviesBtn" style="margin-top:14px">🔄 Retry</button>
          </li>
        `;
        const retryBtn = $("retryMoviesBtn");
        if (retryBtn) {
          retryBtn.onclick = async () => {
            retryBtn.disabled = true;
            retryBtn.textContent = "Loading…";
            await window.MCU.reloadMovies();
          };
        }
      } else {
        movieList.innerHTML = `
          <li class="empty-state">
            <div class="empty-icon">🎬</div>
            <p>${allMovies.length === 0
              ? "No movies yet. Admin can add from the admin panel."
              : "No movies match your filter."}</p>
          </li>
        `;
      }
      updateStats();
      return;
    }

    movieList.innerHTML = "";

    filtered.forEach(movie => {
      const isWatched = !!(window.__mcuWatched || {})[movie.id];
      const isFavorite = !!(window.__mcuFavorites || {})[movie.id];
      const isDropped = !!(window.__mcuDropped || {})[movie.id];

      const li = document.createElement("li");
      li.className = "movie-card";
      li.dataset.movieId = movie.id;
      li.tabIndex = 0;
      li.setAttribute("role", "button");
      li.setAttribute("aria-label", `Open details for ${movie.title || movie.id}`);

      const fallback = fallbackPoster(movie.title);
      const posterSrc = safeUrl(movie.poster) || fallback;
      const title = window.escapeHTML(movie.title || movie.id);
      const phase = window.escapeHTML(movie.phase || "MCU");
      const releaseDate = movie.releaseDate || movie.year || "TBA";
      const rating = movie.rating && Number(movie.rating) > 0
        ? `⭐ ${Number(movie.rating).toFixed(1)}`
        : "⭐ TBA";
      const typeLabel = movie.type === "series"
        ? "📺 WEB SERIES"
        : movie.type === "special"
          ? "⭐ SPECIAL"
          : movie.type === "pre-mcu"
            ? "🛡️ PRE-MCU"
            : "🎬 MOVIE";
      const catBadge = movie.category ? ` • ${window.escapeHTML(movie.category).toUpperCase()}` : "";
      const importanceText = movie.importance ? ` • ${window.escapeHTML(movie.importance).toUpperCase()}` : "";
      const slotNum = parseSlot(movie.timelineSlot);
      const showSlot = slotNum < 9999 && movie.timelineSlot !== 999;

      li.innerHTML = `
        <div class="poster-container">
          <img class="poster" src="${window.escapeAttr(posterSrc)}" alt="${title}" loading="lazy"
               data-fallback="${window.escapeAttr(fallback)}"
               onerror="this.onerror=null; this.src=this.dataset.fallback;">
          <div class="poster-overlay"></div>
          <div class="phase-badge">${phase}</div>
          <button type="button" class="favorite-btn ${isFavorite ? "active" : ""}" data-action="favorite" data-id="${window.escapeAttr(movie.id)}" title="${isFavorite ? "Remove from Favorites" : "Add to Favorites"}" aria-label="Favorite ${title}">
            ${isFavorite ? "❤️" : "♡"}
          </button>
          
          <!-- ⚡ DROP BUTTON ⚡ -->
          <button type="button" class="drop-btn ${isDropped ? "active" : ""}" data-action="dropped" data-id="${window.escapeAttr(movie.id)}" title="${isDropped ? "Restore Movie" : "Drop Movie"}" aria-label="${isDropped ? "Restore" : "Drop"} ${title}">
            🗑️
          </button>
        </div>
        <div class="movie-info">
          <h2 class="movie-title" ${isWatched ? 'style="text-decoration:line-through;opacity:0.6"' : ""}>${title}</h2>
          <span class="movie-type-badge">${typeLabel}${catBadge}${importanceText}</span>
          <div class="movie-meta">
            <span class="meta-item">📅 ${window.escapeHTML(String(releaseDate))}</span>
            <span class="meta-item rating">${rating}</span>
            <span class="meta-item">⚡ ${phase}</span>
            ${showSlot ? `<span class="meta-item">🎬 Slot ${window.escapeHTML(String(slotNum))}</span>` : ""}
          </div>
          <div class="watch-row">
            <label class="watch-label">
              <input type="checkbox" class="watch-checkbox" data-action="watched" data-id="${window.escapeAttr(movie.id)}" ${isWatched ? "checked" : ""}>
              <span class="${isWatched ? "watched-text" : ""}">${isWatched ? "Watched" : "Mark as watched"}</span>
            </label>
            <span class="fav-indicator">${isFavorite ? "❤️" : "♡"}</span>
          </div>
        </div>
      `;

      movieList.appendChild(li);
    });

    if (restoreAction && restoreId) {
      const target = [...movieList.querySelectorAll(`[data-action="${restoreAction}"]`)]
        .find(el => el.dataset.id === restoreId);
      if (target) target.focus();
    }

    updateStats();
  }

  /* ═══════════ CLICK & KEYBOARD HANDLERS ═══════════ */
  document.addEventListener("click", e => {
    const favBtn = e.target.closest('[data-action="favorite"]');
    if (favBtn) {
      e.stopPropagation();
      if (window.toggleFavorite) window.toggleFavorite(favBtn.dataset.id);
      return;
    }

    const dropBtn = e.target.closest('[data-action="dropped"]');
    if (dropBtn) {
      e.stopPropagation();
      if (window.toggleDropped) window.toggleDropped(dropBtn.dataset.id);
      return;
    }

    const card = e.target.closest(".movie-card");
    if (card && !e.target.closest("button") && !e.target.closest("input") && !e.target.closest("label")) {
      const movie = allMovies.find(m => m.id === card.dataset.movieId);
      if (movie && window.openMovieModal) window.openMovieModal(movie);
    }
  });

  document.addEventListener("keydown", e => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const card = e.target.closest && e.target.closest(".movie-card");
    if (card && e.target === card) {
      e.preventDefault();
      const movie = allMovies.find(m => m.id === card.dataset.movieId);
      if (movie && window.openMovieModal) window.openMovieModal(movie);
    }
  });

  document.addEventListener("change", e => {
    const cb = e.target.closest('[data-action="watched"]');
    if (cb) {
      if (window.toggleWatched) window.toggleWatched(cb.dataset.id, cb.checked);
    }
  });

  /* ═══════════ STATS ═══════════ */
  function updateStats() {
    const watched = window.__mcuWatched || {};
    const favorites = window.__mcuFavorites || {};

    const total = allMovies.length;
    const done = allMovies.filter(m => watched[m.id]).length;
    const favs = allMovies.filter(m => favorites[m.id]).length;
    const droppedMap = window.__mcuDropped || {};
    const droppedCount = allMovies.filter(m => droppedMap[m.id] && !watched[m.id]).length;
    const remaining = Math.max(0, total - done - droppedCount);
    const activeTotal = Math.max(0, total - droppedCount);
    const percent = activeTotal > 0 ? Math.min(100, Math.round((done / activeTotal) * 100)) : 0;

    const setText = (id, val) => {
      const el = $(id);
      if (el) el.textContent = val;
    };

    setText("totalMovies", total);
    setText("watchedMovies", done);
    setText("remainingMovies", remaining);
    setText("favoriteMovies", favs);

    const progressBar = $("progressBar");
    const progressText = $("progressText");
    if (progressBar) progressBar.style.width = percent + "%";
    if (progressText) {
      progressText.textContent = droppedCount > 0
        ? `${done}/${activeTotal} (${percent}%) • ${droppedCount} dropped`
        : `${done}/${total} (${percent}%)`;
    }

    setText("v3Watched", done);
    setText("v3Favs", favs);
    setText("v3Remaining", remaining);
    setText("v3ProgressText", percent + "%");
    const v3ProgressFill = $("v3ProgressFill");
    if (v3ProgressFill) v3ProgressFill.style.width = percent + "%";

    updateNextUp();
  }

  /* ═══════════ RECOMMENDED NEXT ═══════════ */
  function updateNextUp() {
    const titleEl = $("v3NextTitle");
    if (!titleEl) return;
    const metaEl = $("v3NextMeta");
    const posterEl = $("v3NextPoster");

    const watched = window.__mcuWatched || {};
    const dropped = window.__mcuDropped || {};

    const hidePoster = () => { if (posterEl) posterEl.style.display = "none"; };

    if (allMovies.length === 0) {
      currentNextMovie = null;
      titleEl.textContent = loadError ? "Unavailable offline" : "No movies yet";
      if (metaEl) metaEl.textContent = loadError ? "Reconnect to load the catalog" : "Check back soon";
      hidePoster();
      return;
    }

    const next = [...allMovies]
      .sort(compareStoryOrder)
      .find(m => !watched[m.id] && !dropped[m.id]);

    currentNextMovie = next || null;

    if (!next) {
      titleEl.textContent = "All caught up 🎉";
      if (metaEl) metaEl.textContent = "You've finished everything on your list";
      hidePoster();
      return;
    }

    titleEl.textContent = next.title || next.id;
    if (metaEl) {
      const year = next.releaseDate ? String(next.releaseDate).slice(0, 4) : (next.year || "");
      metaEl.textContent = [next.phase, year].filter(Boolean).join(" • ") || "Your next unwatched movie";
    }
    if (posterEl) {
      const nextPoster = safeUrl(next.poster);
      if (nextPoster) {
        posterEl.style.display = "";
        posterEl.alt = next.title || "Next movie poster";
        if (posterEl.getAttribute("src") !== nextPoster) posterEl.src = nextPoster;
      } else {
        hidePoster();
      }
    }
  }

  const v3NextMovieCard = $("v3NextMovie");
  if (v3NextMovieCard) {
    v3NextMovieCard.setAttribute("role", "button");
    v3NextMovieCard.setAttribute("tabindex", "0");
    const openNext = () => { if (currentNextMovie) openMovieModal(currentNextMovie); };
    v3NextMovieCard.addEventListener("click", openNext);
    v3NextMovieCard.addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openNext();
      }
    });
  }

  /* ═══════════ TOOLBAR ═══════════ */
  const searchInput = $("search");
  if (searchInput) {
    searchInput.addEventListener("input", e => {
      currentSearch = e.target.value;
      renderMovies();
    });
  }

  function renderCustomCategoryChips() {
    const container = $("customCategoryChips");
    if (!container) return;
    const cats = Array.isArray(window.__mcuCustomCategories) ? window.__mcuCustomCategories : [];
    const filteredCats = cats.filter(c => c.toLowerCase() !== "pre-mcu");
    container.innerHTML = filteredCats.map(cat => {
      const fKey = "cat:" + cat;
      const isAct = currentFilter.toLowerCase() === fKey.toLowerCase() ? " active" : "";
      return `<button type="button" class="filter-btn${isAct}" data-filter="${window.escapeAttr(fKey)}">🏷️ ${window.escapeHTML(cat)}</button>`;
    }).join("");
  }

  document.addEventListener("click", e => {
    const chip = e.target.closest(".filter-btn");
    if (!chip) return;
    document.querySelectorAll(".filter-btn").forEach(c => c.classList.remove("active"));
    chip.classList.add("active");
    currentFilter = chip.dataset.filter || "all";
    renderMovies();
  });

  document.addEventListener("config-updated", () => {
    renderCustomCategoryChips();
  });

  const sortSelect = $("sortSelect");
  if (sortSelect) {
    sortSelect.addEventListener("change", e => {
      currentSort = e.target.value;
      renderMovies();
    });
  }

  /* ═══════════ MOVIE MODAL ═══════════ */
  function openMovieModal(movie) {
    const modal = $("movieModal");
    if (!modal || !movie) return;

    const modalContent = modal.querySelector(".movie-modal-content");
    const poster = $("modalPoster");
    const title = $("modalTitle");
    const meta = $("modalMeta");
    const desc = $("modalDescription");
    const genres = $("modalGenres");
    const cast = $("modalCast");
    const trailerBtn = $("modalTrailerBtn");
    const watchUrlBtn = $("modalWatchUrlBtn");
    const downloadBtn = $("modalDownloadBtn");
    const watchBtn = $("modalWatchBtn");
    const favBtn = $("modalFavoriteBtn");
    const dropBtn = $("modalDropBtn");

    if (modalContent) {
      const backdropUrl = safeUrl(movie.backdrop);
      if (backdropUrl) {
        const safeCssUrl = backdropUrl.replace(/["'()\\]/g, "\\$&");
        modalContent.style.setProperty("--modal-backdrop", `url("${safeCssUrl}")`);
        modalContent.classList.add("has-backdrop");
      } else {
        modalContent.style.removeProperty("--modal-backdrop");
        modalContent.classList.remove("has-backdrop");
      }
    }

    if (poster) {
      const fallback = fallbackPoster(movie.title);
      poster.src = safeUrl(movie.poster) || fallback;
      poster.alt = movie.title || "Movie poster";
      poster.onerror = () => {
        poster.onerror = null;
        poster.src = fallback;
      };
    }
    if (title) title.textContent = movie.title || movie.id;

    if (meta) {
      meta.innerHTML = "";
      const items = [
        "📅 " + (movie.releaseDate || movie.year || "TBA"),
        "⭐ " + (movie.rating && Number(movie.rating) > 0 ? Number(movie.rating).toFixed(1) : "TBA"),
        "⚡ " + (movie.phase || "MCU"),
        movie.runtime ? "⏱️ " + movie.runtime + " min" : null
      ].filter(Boolean);
      items.forEach(text => {
        const span = document.createElement("span");
        span.textContent = text;
        meta.appendChild(span);
      });
    }

    if (desc) desc.textContent = movie.description || "Movie details are not available yet.";
    if (genres) {
      genres.innerHTML = "";
      toList(movie.genres).forEach(trimmed => {
        const tag = document.createElement("span");
        tag.className = "genre-tag";
        tag.textContent = trimmed;
        genres.appendChild(tag);
      });
    }
    const castText = toText(movie.cast);
    if (cast) cast.textContent = castText ? "Cast: " + castText : "";

    if (trailerBtn) {
      const trailerLink = safeUrl(movie.trailer);
      if (trailerLink) {
        trailerBtn.style.display = "";
        trailerBtn.onclick = () => window.open(trailerLink, "_blank", "noopener,noreferrer");
      } else {
        trailerBtn.style.display = "none";
        trailerBtn.onclick = null;
      }
    }
    if (watchUrlBtn) {
      const watchLink = safeUrl(movie.watchUrl);
      if (watchLink) {
        watchUrlBtn.style.display = "";
        watchUrlBtn.href = watchLink;
        watchUrlBtn.rel = "noopener noreferrer";
      } else {
        watchUrlBtn.style.display = "none";
        watchUrlBtn.removeAttribute("href");
      }
    }
    if (downloadBtn) {
      const downloadLink = safeUrl(movie.downloadUrl);
      if (downloadLink) {
        downloadBtn.style.display = "";
        downloadBtn.href = downloadLink;
        downloadBtn.rel = "noopener noreferrer";
      } else {
        downloadBtn.style.display = "none";
        downloadBtn.removeAttribute("href");
      }
    }

    const syncModalButtons = () => {
      const wMap = window.__mcuWatched || {};
      const fMap = window.__mcuFavorites || {};
      const dMap = window.__mcuDropped || {};
      if (watchBtn) {
        const isW = !!wMap[movie.id];
        watchBtn.textContent = isW ? "✓ Watched" : "✓ Mark Watched";
      }
      if (favBtn) {
        const isF = !!fMap[movie.id];
        favBtn.textContent = isF ? "❤️ Favorited" : "♡ Favorite";
        favBtn.classList.toggle("active", isF);
      }
      if (dropBtn) {
        const isD = !!dMap[movie.id];
        dropBtn.textContent = isD ? "🗑️ Dropped" : "🗑️ Drop Movie";
        dropBtn.style.background = isD ? "#18345b" : "#ff3d00";
      }
    };

    syncModalButtons();

    if (watchBtn) {
      watchBtn.onclick = () => {
        const wMap = window.__mcuWatched || {};
        if (window.toggleWatched) window.toggleWatched(movie.id, !wMap[movie.id]);
        syncModalButtons();
      };
    }
    if (favBtn) {
      favBtn.onclick = () => {
        if (window.toggleFavorite) window.toggleFavorite(movie.id);
        syncModalButtons();
      };
    }
    const shareBtn = $("modalShareBtn");
    if (shareBtn) {
      shareBtn.onclick = async () => {
        const deepUrl = `https://shashwat0213.github.io/MARVEL-MCU-TRACKER/?movie=${encodeURIComponent(movie.id)}`;
        const ratingStr = movie.rating && Number(movie.rating) > 0 ? Number(movie.rating).toFixed(1) : "TBA";
        const shareText = `⚡ ${movie.title || movie.id} (${movie.year || "TBA"})\n${movie.phase || "MCU"} • ⭐ ${ratingStr}\n\nOpen in MCU Tracker:\n${deepUrl}`;
        try {
          if (navigator.share) {
            await navigator.share({
              title: movie.title || "MCU Tracker",
              text: shareText,
              url: deepUrl
            });
            return;
          }
        } catch (err) {
          if (err && err.name === "AbortError") return;
        }
        try {
          await navigator.clipboard.writeText(shareText);
          if (window.showToast) window.showToast("🔗 Movie link copied to clipboard!", "ok");
        } catch (e) {
          window.prompt("Copy this movie link:", deepUrl);
        }
      };
    }

    if (dropBtn) {
      dropBtn.onclick = () => {
        if (window.toggleDropped) window.toggleDropped(movie.id);
        syncModalButtons();
      };
    }

    modal.classList.add("active");
    modal.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
  }

  function closeMovieModal() {
    const modal = $("movieModal");
    if (!modal) return;
    modal.classList.remove("active");
    modal.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
  }

  window.openMovieModal = openMovieModal;
  window.closeMovieModal = closeMovieModal;

  const movieModal = $("movieModal");
  if (movieModal) {
    const closeBtn = $("movieModalClose");
    if (closeBtn) closeBtn.addEventListener("click", closeMovieModal);
    movieModal.addEventListener("click", e => {
      if (e.target === movieModal) closeMovieModal();
    });
  }

  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && movieModal && movieModal.classList.contains("active")) {
      closeMovieModal();
    }
  });

  /* ═══════════ DEEP LINK (?movie=<id>) ═══════════ */
  function capturePendingDeepLink() {
    try {
      const params = new URLSearchParams(window.location.search);
      const id = params.get("movie");
      if (id && id.trim()) {
        sessionStorage.setItem("mcuPendingMovie", id.trim());
      }
    } catch (e) {}
  }

  function tryOpenPendingDeepLink(requireSession) {
    let pendingId = "";
    try { pendingId = sessionStorage.getItem("mcuPendingMovie") || ""; } catch (e) {}
    if (!pendingId || !allMovies.length) return;

    const target = allMovies.find(m => m.id === pendingId);
    if (!target) return;

    const hasVisited = (() => { try { return !!localStorage.getItem("mcuVisited"); } catch (e) { return false; } })();
    const hasSession = !!(window.__mcuUser || window.__mcuUserRole === "guest" || hasVisited);

    if (requireSession && !hasSession) {
      const ls = $("loginScreen");
      if (ls) ls.style.display = "flex";
      if (window.showToast) window.showToast("🔐 Sign in (or continue as Guest) to open " + (target.title || "this movie") + "!", "ok");
      return;
    }

    try { sessionStorage.removeItem("mcuPendingMovie"); } catch (e) {}
    openMovieModal(target);
  }

  capturePendingDeepLink();

  /* ═══════════ PUBLIC API ═══════════ */
  window.MCU = window.MCU || {};
  window.MCU.reloadMovies = async () => {
    await loadMoviesFromFirestore();
    renderMovies();
    tryOpenPendingDeepLink(false);
  };
  window.MCU.renderMovies = renderMovies;
  window.MCU.getMovies = () => allMovies;

  /* ═══════════ INIT — Load from Firestore only ═══════════ */
  (async () => {
    renderCustomCategoryChips();
    await loadMoviesFromFirestore();
    renderMovies();
    document.dispatchEvent(new CustomEvent("movies-loaded"));
    tryOpenPendingDeepLink(true);
  })();

  document.addEventListener("user-logged-in", () => tryOpenPendingDeepLink(false));
  document.addEventListener("guest-entered", () => tryOpenPendingDeepLink(false));
  document.addEventListener("tracker-updated", () => renderMovies({ inPlace: true }));
  document.addEventListener("movies-changed", () => window.MCU.reloadMovies());

  console.log("✅ Movies module loaded (No hardcoded data)");
}

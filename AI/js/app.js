/* ===========================================================
   app.js — 라우터 / 뷰 렌더링 / 폼 / 지도 / 갤러리 / 라이트박스
   순수 바닐라 JS. 모듈 없이 전역 스크립트로 동작(파일을 더블클릭해도 실행됨).
   =========================================================== */
(function () {
  "use strict";

  var app = document.getElementById("app");
  var TYPES = [
    { k: "food", label: "맛집", cls: "t-food" },
    { k: "cafe", label: "카페", cls: "t-cafe" },
    { k: "spot", label: "관광지", cls: "t-spot" },
    { k: "play", label: "놀거리", cls: "t-play" }
  ];
  var typeMeta = {};
  TYPES.forEach(function (t) { typeMeta[t.k] = t; });

  // 카테고리(장소 4종 + 숙소) 라벨/색상
  var CAT_COLOR = { food: "#c4622d", cafe: "#9a6a3c", spot: "#2f7d54", play: "#6a52c4", stay: "#2563a8" };
  function catMeta(cat) {
    if (cat === "stay") return { label: "숙소", color: CAT_COLOR.stay };
    var t = typeMeta[cat];
    return { label: t ? t.label : "장소", color: CAT_COLOR[cat] || "#888" };
  }

  // 권역별 핀 색상 (수도/충청/전라/경상/제주)
  var ZONES = [
    { key: "capital", label: "수도권", color: "#2f6fe0", regions: ["서울", "경기", "인천"] },
    { key: "chungcheong", label: "충청권", color: "#2e9e5b", regions: ["충북", "충남", "대전", "세종"] },
    { key: "jeolla", label: "전라권", color: "#e8862f", regions: ["전북", "전남", "광주"] },
    { key: "gyeongsang", label: "경상권", color: "#e3ad00", regions: ["경북", "경남", "대구", "부산", "울산"] },
    { key: "jeju", label: "제주권", color: "#e85aa0", regions: ["제주"] }
  ];
  var ZONE_ETC = { key: "etc", label: "기타", color: "#9aa0a6", regions: [] };
  function zoneOfRegion(region) {
    for (var i = 0; i < ZONES.length; i++) {
      if (ZONES[i].regions.indexOf(region) >= 0) return ZONES[i];
    }
    return ZONE_ETC;
  }

  /* ---------------- 유틸 ---------------- */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function toast(msg) {
    var t = document.getElementById("toast");
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.hidden = true; }, 2200);
  }
  function fmtDate(d) {
    if (!d) return "";
    var p = d.split("-");
    if (p.length < 3) return d;
    return p[0] + ". " + Number(p[1]) + ". " + Number(p[2]) + ".";
  }
  function dateRange(r) {
    if (!r.date) return "날짜 미정";
    var s = fmtDate(r.date);
    if (r.endDate && r.endDate !== r.date) return s + " ~ " + fmtDate(r.endDate);
    return s;
  }
  function placeIcon() {
    return '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/>' +
      '<circle cx="8.5" cy="10" r="1.5"/><path d="m4 18 5-5 4 3.5L17 12l3 3"/></svg>';
  }
  function stayIcon() {
    return '<svg viewBox="0 0 24 24"><path d="M3 18V7m0 11h18m0 0v-3a4 4 0 0 0-4-4H3m4 0V8.5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1V11"/></svg>';
  }
  // 한 지역의 전체 사진 수(장소 + 숙소)
  function regionPhotoCount(r) {
    var n = 0;
    (r.places || []).forEach(function (p) { n += (p.photos || []).length; });
    (r.stays || []).forEach(function (s) { n += (s.photos || []).length; });
    return n;
  }

  /* ----- 방문 기록(재방문) 헬퍼 ----- */
  // 레거시(단일 date) 데이터도 visits 배열처럼 다룬다.
  function getVisits(r) {
    if (r.visits && r.visits.length) return r.visits;
    if (r.date) return [{ id: "v_legacy", date: r.date, endDate: r.endDate || "" }];
    return [];
  }
  function materializeVisits(r) {
    if (!r.visits || !r.visits.length) {
      r.visits = getVisits(r).map(function (v) {
        return { id: v.id === "v_legacy" ? Data.uid("v_") : v.id, date: v.date, endDate: v.endDate || "" };
      });
    }
    return r.visits;
  }
  function sortedVisits(r) {
    return getVisits(r).slice().sort(function (a, b) { return (a.date || "").localeCompare(b.date || ""); });
  }
  function latestVisit(r) { var v = sortedVisits(r); return v[v.length - 1] || null; }
  function earliestVisit(r) { var v = sortedVisits(r); return v[0] || null; }
  function syncRegionDates(r) { var e = earliestVisit(r); r.date = e ? e.date : ""; r.endDate = e ? e.endDate : ""; }
  function fmtVisit(v) {
    if (!v || !v.date) return "날짜 미정";
    var s = fmtDate(v.date);
    if (v.endDate && v.endDate !== v.date) return s + " ~ " + fmtDate(v.endDate);
    return s;
  }
  function addVisit(region, date, endDate) {
    materializeVisits(region);
    region.visits.push({ id: Data.uid("v_"), date: date, endDate: endDate || "" });
    syncRegionDates(region);
    Data.upsert(region);
  }

  /* ---------------- 이미지(Object URL) 관리 ---------------- */
  var urlCache = {};       // key -> objectURL
  function clearURLs() {
    Object.keys(urlCache).forEach(function (k) { URL.revokeObjectURL(urlCache[k]); });
    urlCache = {};
  }
  function getURL(key) {
    if (!key) return Promise.resolve(null);
    if (urlCache[key]) return Promise.resolve(urlCache[key]);
    return window.ImgDB.getImage(key).then(function (blob) {
      if (!blob) return null;
      var u = URL.createObjectURL(blob);
      urlCache[key] = u;
      return u;
    });
  }
  // 렌더 후 data-img-key 요소들을 실제 이미지로 채움
  function hydrate(root) {
    (root || app).querySelectorAll("[data-img-key]").forEach(function (el) {
      var key = el.getAttribute("data-img-key");
      getURL(key).then(function (u) {
        if (!u) return;
        if (el.tagName === "IMG") el.src = u;
        else el.style.backgroundImage = "url(" + u + ")";
      });
    });
  }

  /* ---------------- 모달 ---------------- */
  var modal = document.getElementById("modal");
  var modalPanel = document.getElementById("modalPanel");
  function openModal(html) {
    modalPanel.innerHTML = html;
    modal.hidden = false;
    document.body.style.overflow = "hidden";
  }
  function closeModal() {
    modal.hidden = true;
    modalPanel.innerHTML = "";
    document.body.style.overflow = "";
  }
  modal.addEventListener("click", function (e) {
    if (e.target.hasAttribute("data-close")) closeModal();
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") { if (!modal.hidden) closeModal(); if (!lb.hidden) closeLB(); }
  });

  /* =====================================================
     라우터
     ===================================================== */
  function router() {
    clearURLs();
    var h = location.hash.slice(1) || "/";
    if (h === "/" ) renderHome();
    else if (h === "/map") renderMap();
    else if (h === "/gallery") renderGallery();
    else if (h === "/timeline") renderTimeline();
    else if (h === "/settings") renderSettings();
    else if (h.indexOf("/region/") === 0) renderRegion(h.slice(8));
    else renderHome();
    updateNav(h);
    window.scrollTo(0, 0);
  }
  function updateNav(h) {
    var base = "/" + (h.split("/")[1] || "");
    document.querySelectorAll(".nav__links a").forEach(function (a) {
      var r = a.getAttribute("data-route");
      a.classList.toggle("is-active", r === base || (r === "/" && h === "/"));
    });
  }
  function go(hash) { location.hash = hash; }

  /* =====================================================
     설정 (개인 / 공유)
     ===================================================== */
  function renderSettings() {
    var S = window.Share;
    var s = S ? S.state() : { mode: "personal", available: false };
    var html = '<div class="wrap view">';
    html += '<div class="section-head"><div><h2>설정</h2>' +
      '<p>혼자 쓰는 개인 모드와, 다른 사람과 함께 쓰는 공유 모드를 전환할 수 있어요.</p></div></div>';

    html += '<div class="set-card">';
    html += '<div class="set-card__head">' +
      '<svg class="set-ic" viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><path d="M16 5.2a3 3 0 0 1 0 5.6M20.5 19a5.2 5.2 0 0 0-3.4-4.9"/></svg>' +
      '<div><h3>함께 쓰기</h3><p class="set-sub">메모·일정·평점 등 기록을 실시간으로 함께 작성·수정할 수 있어요.</p></div></div>';

    if (!s.available) {
      html += '<div class="set-note">공유 기능을 사용하려면 <b>Firebase 설정</b>이 필요해요. ' +
        '<code>js/share.js</code> 상단의 <code>FIREBASE_CONFIG</code> 값을 본인 프로젝트 값으로 채워주세요. ' +
        '(설정 방법은 <code>README.md</code> 참고)</div>';
      html += '<p class="set-mini">설정 전에도 개인 모드 기록은 그대로 사용할 수 있어요.</p>';
    } else if (s.mode === "sharing") {
      var connected = s.connected;
      var codeStr = String(s.code || "");
      html += '<div class="share-live">';
      html += '<div class="share-state ' + (connected ? "is-on" : "") + '"><span class="share-dot"></span>' +
        (connected ? "연결됨 — 실시간 동기화 중" : "연결 중…") + '</div>';
      html += '<div class="share-code-label">공유 코드</div>';
      html += '<div class="share-code">' +
        codeStr.split("").map(function (c) { return '<span>' + esc(c) + '</span>'; }).join("") +
        '<button class="linkbtn share-copy" id="setCopy" title="코드 복사">복사</button></div>';
      html += '<p class="set-sub">이 코드를 함께 쓸 사람에게 알려주세요. 상대가 “코드로 연결”에 입력하면 같은 기록을 함께 보고 편집할 수 있어요.</p>';
      html += '<div class="share-meta">참여 인원 ' + (s.members ? s.members.length : 1) + '명 · 내 역할 ' +
        (s.role === "owner" ? "호스트" : "게스트") + '</div>';
      html += '<button class="btn btn--danger" id="setEnd">공유 종료</button>';
      html += '<p class="hint">종료하면 공유 전 내 개인 기록으로 돌아갑니다. 함께 작성한 내용은 공유 공간에 남아 같은 코드로 다시 연결하면 볼 수 있어요.</p>';
      html += '</div>';
    } else {
      html += '<p class="set-sub" style="margin:14px 0 16px">현재 <b>개인 모드</b>예요. 내가 작성한 내용은 나만 볼 수 있어요.</p>';
      html += '<div class="share-actions">' +
        '<button class="btn" id="setStart"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>공유 시작</button>' +
        '<button class="btn btn--ghost" id="setJoinToggle"><svg viewBox="0 0 24 24"><path d="M15 3h6v6M21 3l-9 9M10 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/></svg>코드로 연결</button>' +
        '</div>';
      html += '<div class="join-box" id="setJoinBox" hidden>' +
        '<input id="setCode" type="text" inputmode="numeric" maxlength="6" placeholder="6자리 코드 입력" />' +
        '<button class="btn" id="setJoin">연결</button></div>';
    }
    html += '<p class="set-mini">📷 사진 원본은 각자 기기에 저장돼요. 글·평점·메모·구조 등 기록 내용이 공유·동기화됩니다.</p>';
    html += '</div>'; // set-card

    app.innerHTML = html;

    // ---- 이벤트 ----
    var byId = function (id) { return document.getElementById(id); };
    if (byId("setStart")) byId("setStart").onclick = function () {
      var b = this; b.disabled = true; var t = b.textContent; b.textContent = "코드 생성 중…";
      S.start().then(function (code) {
        toast("공유를 시작했어요 · 코드 " + code); renderSettings();
      }).catch(function (e) {
        b.disabled = false; b.textContent = t; toast(e.message || "공유 시작 실패");
      });
    };
    if (byId("setJoinToggle")) byId("setJoinToggle").onclick = function () {
      var box = byId("setJoinBox"); box.hidden = !box.hidden;
      if (!box.hidden) byId("setCode").focus();
    };
    if (byId("setJoin")) byId("setJoin").onclick = function () {
      var code = byId("setCode").value;
      var b = this; b.disabled = true;
      S.join(code).then(function () {
        toast("연결되었어요 · 함께 쓰기 시작"); renderSettings();
      }).catch(function (e) {
        b.disabled = false; toast(e.message || "연결 실패");
      });
    };
    if (byId("setCopy")) byId("setCopy").onclick = function () {
      var code = String(s.code || "");
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(function () { toast("코드를 복사했어요"); });
      } else { toast("코드: " + code); }
    };
    if (byId("setEnd")) byId("setEnd").onclick = function () {
      openModal('<h3>공유 종료</h3>' +
        '<p class="modal__sub">연결을 해제하고 개인 모드로 돌아갈까요? 공유 전 내 기록으로 복원돼요.</p>' +
        '<div class="modal__actions"><button class="btn btn--ghost" data-close>취소</button>' +
        '<button class="btn btn--danger" id="setEndYes">공유 종료</button></div>');
      byId("setEndYes").onclick = function () {
        closeModal();
        S.end().then(function () { toast("공유를 종료했어요"); renderSettings(); });
      };
    };
  }

  /* =====================================================
     홈 (지역 목록)
     ===================================================== */
  var homeState = { q: "", region: "all", sort: "recent" };

  function renderHome() {
    var regions = Data.all();
    var foodCount = 0, thisYearTrips = 0;
    var curYear = String(new Date().getFullYear());
    regions.forEach(function (r) {
      (r.places || []).forEach(function (p) { if (p.type === "food") foodCount++; });
      getVisits(r).forEach(function (v) { if (v.date && v.date.slice(0, 4) === curYear) thisYearTrips++; });
    });

    var regionOptions = ["all"].concat(uniq(regions.map(function (r) { return r.region; }).filter(Boolean)));

    var html = '<div class="wrap view">';
    // Hero
    html += '<section class="hero">' +
      '<h1>다녀온 모든 곳을<br>한 곳에 기록하세요</h1>' +
      '<p>맛집과 카페, 관광지와 놀거리, 사진과 후기까지 — 지역별로 정리하는 나만의 여행 다이어리.</p>' +
      '<div class="hero__actions">' +
      '<button class="btn" data-act="add-region"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>여행 지역 추가</button>' +
      (regions.length ? '<a class="btn btn--ghost" href="#/map">지도에서 보기</a>' : '') +
      '<button class="btn btn--ghost" data-install onclick="window.promptInstall&&window.promptInstall()"><svg viewBox="0 0 24 24"><path d="M12 4v11m0 0 4-4m-4 4-4-4M5 20h14"/></svg>앱 설치</button>' +
      '</div>';
    html += '<div class="stats">' +
      stat(regions.length, "기록한 지역") +
      stat(foodCount, "맛집 기록") +
      stat(thisYearTrips, "올해 여행") +
      '</div></section>';

    if (!regions.length) {
      html += emptyState("아직 기록이 없어요", "첫 여행 지역을 추가하고 추억을 정리해 보세요.", "add-region", "여행 지역 추가");
      html += "</div>";
      app.innerHTML = html; bindHome(); return;
    }

    // Toolbar
    html += '<div class="section-head"><div><h2>나의 여행 지역</h2>' +
      '<p>' + regions.length + '개 지역</p></div>' +
      '<div class="toolbar">' +
      '<div class="search"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>' +
      '<input id="q" type="text" placeholder="지역 검색" value="' + esc(homeState.q) + '"></div>' +
      '<select class="select" id="fRegion">' + regionOptions.map(function (o) {
        return '<option value="' + esc(o) + '"' + (homeState.region === o ? " selected" : "") + '>' +
          (o === "all" ? "전체 권역" : esc(o)) + '</option>';
      }).join("") + '</select>' +
      '<select class="select" id="fSort">' +
      opt("recent", "최근 추가순", homeState.sort) +
      opt("date", "방문일순", homeState.sort) +
      opt("name", "이름순", homeState.sort) +
      '</select>' +
      '<button class="btn btn--sm" data-act="add-region"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>추가</button>' +
      '</div></div>';

    // Filter + sort
    var list = regions.filter(function (r) {
      var okQ = !homeState.q || (r.name || "").toLowerCase().indexOf(homeState.q.toLowerCase()) >= 0;
      var okR = homeState.region === "all" || r.region === homeState.region;
      return okQ && okR;
    });
    sortList(list);

    if (!list.length) {
      html += '<p style="color:var(--text-2);padding:40px 0">검색 결과가 없어요.</p>';
    } else {
      html += '<div class="grid">' + list.map(regionCard).join("") + "</div>";
    }
    html += "</div>";
    app.innerHTML = html;
    hydrate();
    bindHome();
  }

  function sortList(list) {
    if (homeState.sort === "name") list.sort(function (a, b) { return (a.name || "").localeCompare(b.name || "", "ko"); });
    else if (homeState.sort === "date") list.sort(function (a, b) {
      var la = latestVisit(a), lb = latestVisit(b);
      return ((lb && lb.date) || "").localeCompare((la && la.date) || "");
    });
    else list.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
  }

  function regionCard(r) {
    var counts = {};
    (r.places || []).forEach(function (p) { counts[p.type] = (counts[p.type] || 0) + 1; });
    var tags = TYPES.filter(function (t) { return counts[t.k]; })
      .map(function (t) { return '<span class="tag">' + t.label + " " + counts[t.k] + "</span>"; }).join("");
    if ((r.stays || []).length) tags += '<span class="tag">숙소 ' + r.stays.length + "</span>";
    var photoCount = regionPhotoCount(r);
    if (photoCount) tags += '<span class="tag">사진 ' + photoCount + "</span>";

    var badge = '<div class="card__badge">' + esc(r.region || "기타") + '</div>';
    var cover = r.cover
      ? '<div class="card__cover"><img data-img-key="' + esc(r.cover) + '" alt="' + esc(r.name) + '">' + badge + '</div>'
      : '<div class="card__cover card__cover--empty">' + placeIcon() + badge + '</div>';

    var visits = getVisits(r);
    var meta = fmtVisit(latestVisit(r)) + (visits.length > 1 ? " · " + visits.length + "회 방문" : "");

    return '<a class="card" href="#/region/' + esc(r.id) + '">' + cover +
      '<div class="card__body"><div class="card__title">' + esc(r.name) + '</div>' +
      '<div class="card__meta">' + esc(meta) + '</div>' +
      (tags ? '<div class="card__tags">' + tags + "</div>" : "") +
      "</div></a>";
  }

  function bindHome() {
    bindAdd();
    var q = document.getElementById("q");
    if (q) q.oninput = function () { homeState.q = q.value; refreshGrid(); };
    var fr = document.getElementById("fRegion");
    if (fr) fr.onchange = function () { homeState.region = fr.value; refreshGrid(); };
    var fs = document.getElementById("fSort");
    if (fs) fs.onchange = function () { homeState.sort = fs.value; refreshGrid(); };
  }
  // 그리드만 갱신(검색 입력 포커스 유지)
  function refreshGrid() {
    var regions = Data.all();
    var list = regions.filter(function (r) {
      var okQ = !homeState.q || (r.name || "").toLowerCase().indexOf(homeState.q.toLowerCase()) >= 0;
      var okR = homeState.region === "all" || r.region === homeState.region;
      return okQ && okR;
    });
    sortList(list);
    var grid = app.querySelector(".grid");
    if (!grid) { renderHome(); return; }
    grid.innerHTML = list.length ? list.map(regionCard).join("")
      : '<p style="color:var(--text-2)">검색 결과가 없어요.</p>';
    hydrate(grid);
  }

  /* =====================================================
     지역 상세
     ===================================================== */
  var detailFilter = "all";

  function renderRegion(id) {
    var r = Data.get(id);
    if (!r) { app.innerHTML = '<div class="wrap view"><p style="padding:60px 0">존재하지 않는 기록입니다. <a href="#/">홈으로</a></p></div>'; return; }
    detailFilter = "all";

    var visitsAll = getVisits(r);
    var bannerSub = esc(r.region || "") + " · " + esc(fmtVisit(latestVisit(r))) +
      (visitsAll.length > 1 ? " · " + visitsAll.length + "회 방문" : "");
    var banner = r.cover
      ? '<div class="banner"><img data-img-key="' + esc(r.cover) + '" alt="' + esc(r.name) + '"><div class="banner__overlay">' +
        '<h1>' + esc(r.name) + '</h1><div class="banner__sub">' + bannerSub + "</div></div></div>"
      : '<div class="banner banner--empty"><div class="banner__overlay" style="background:none;color:var(--text)">' +
        '<h1>' + esc(r.name) + '</h1><div class="banner__sub" style="color:var(--text-2)">' + bannerSub + "</div></div></div>";

    var html = '<div class="wrap view">' +
      '<a class="detail__back" href="#/"><svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg>여행 지역</a>' +
      banner +
      '<div class="detail__actions">' +
      '<button class="btn btn--ghost btn--sm" data-act="edit-region"><svg viewBox="0 0 24 24"><path d="M4 20h4L18 10l-4-4L4 16v4Z"/></svg>정보 수정</button>' +
      '<button class="btn btn--danger btn--sm" data-act="delete-region">삭제</button>' +
      '</div>';

    // 설명
    html += '<div class="desc-block">' +
      (r.description
        ? "<p>" + esc(r.description) + "</p>"
        : '<p class="muted">아직 설명이 없어요. ‘정보 수정’에서 이 여행에 대한 메모를 남겨보세요.</p>') +
      "</div>";

    // 방문 기록 (재방문)
    html += '<div class="section-head"><div><h2>방문 기록</h2><p>같은 지역의 재방문을 한곳에 모아 관리</p></div>' +
      '<button class="btn btn--sm" data-act="add-visit"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>재방문 추가</button></div>';
    html += '<div class="visit-list" id="visitList"></div>';

    // 장소
    html += '<div class="section-head"><div><h2>장소 기록</h2><p>맛집 · 카페 · 관광지 · 놀거리 — 사진과 후기를 함께</p></div>' +
      '<button class="btn btn--sm" data-act="add-place"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>장소 추가</button></div>';
    html += '<div class="chips" id="placeChips">' +
      chip("all", "전체", detailFilter) +
      TYPES.map(function (t) { return chip(t.k, t.label, detailFilter); }).join("") + "</div>";
    html += '<div class="place-list" id="placeList"></div>';

    // 숙소 (독립 섹션)
    html += '<div class="section-head"><div><h2>숙소</h2><p>여행 중 묵은 숙소를 따로 기록</p></div>' +
      '<button class="btn btn--sm" data-act="add-stay"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>숙소 추가</button></div>';
    html += '<div class="stay-list" id="stayList"></div>';
    html += "</div>";

    app.innerHTML = html;
    renderVisits(r);
    renderPlaces(r);
    renderStays(r);
    hydrate();
    bindDetail(r);
  }

  function renderVisits(r) {
    var box = document.getElementById("visitList");
    if (!box) return;
    var visits = sortedVisits(r).slice().reverse(); // 최근 방문이 위로
    var multi = visits.length > 1;
    box.innerHTML = visits.map(function (v, i) {
      var label = (i === 0 ? "최근 방문" : "방문 " + (visits.length - i));
      return '<div class="visit">' +
        '<div class="visit__dot"></div>' +
        '<div class="visit__body"><div class="visit__label">' + label + "</div>" +
        '<div class="visit__date">' + esc(fmtVisit(v)) + "</div></div>" +
        '<div class="place__acts">' +
        '<button class="place__act" data-edit-visit="' + esc(v.id) + '" title="수정"><svg viewBox="0 0 24 24"><path d="M4 20h4L18 10l-4-4L4 16v4Z"/></svg></button>' +
        (multi ? '<button class="place__act" data-del-visit="' + esc(v.id) + '" title="삭제"><svg viewBox="0 0 24 24"><path d="M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13"/></svg></button>' : "") +
        "</div></div>";
    }).join("");
  }

  function renderStays(r) {
    var box = document.getElementById("stayList");
    if (!box) return;
    var list = r.stays || [];
    if (!list.length) {
      box.innerHTML = '<p style="color:var(--text-2)">아직 등록한 숙소가 없어요. ‘숙소 추가’를 눌러보세요.</p>';
      return;
    }
    box.innerHTML = list.map(function (s) {
      var stars = s.rating ? '<span class="place__stars">' + "★".repeat(s.rating) + "</span>" : "";
      var first = (s.photos || [])[0];
      var thumb = first ? '<div class="place__thumb-sm" data-img-key="' + esc(first.key) + '"></div>' : "";
      return '<div class="place stay" data-open-stay="' + esc(s.id) + '" role="button" tabindex="0">' + thumb +
        '<div class="place__body">' +
        '<div class="place__head"><span class="stay__tag">' + stayIcon() + "숙소</span>" + stars + "</div>" +
        '<div class="place__name">' + esc(s.name) + "</div>" +
        (s.note ? '<div class="place__note place__note--clip">' + esc(s.note) + "</div>" : "") +
        "</div>" +
        '<div class="place__acts">' +
        '<button class="place__act" data-edit-stay="' + esc(s.id) + '" title="수정"><svg viewBox="0 0 24 24"><path d="M4 20h4L18 10l-4-4L4 16v4Z"/></svg></button>' +
        '<button class="place__act" data-del-stay="' + esc(s.id) + '" title="삭제"><svg viewBox="0 0 24 24"><path d="M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13"/></svg></button>' +
        "</div></div>";
    }).join("");
    hydrate(box);
  }

  // 숙소 상세 모달 — 이름/별점/한 줄 평 + 모든 사진
  function openStayDetail(r, s) {
    var stars = s.rating ? '<div class="pd__stars">' + "★".repeat(s.rating) + "</div>" : "";
    var photos = s.photos || [];
    var grid = photos.length
      ? '<div class="pd__photos">' + photos.map(function (ph, i) {
          return '<div class="pd__photo" data-idx="' + i + '"><img data-img-key="' + esc(ph.key) + '" alt="숙소 사진"></div>';
        }).join("") + "</div>"
      : '<p class="pd__nophoto">등록된 사진이 없어요.</p>';
    openModal(
      '<div class="stay__tag" style="margin-bottom:4px">' + stayIcon() + "숙소</div>" +
      "<h3>" + esc(s.name) + "</h3>" + stars +
      (s.note ? '<p class="pd__note">' + esc(s.note) + "</p>" : "") + grid +
      '<div class="modal__actions">' +
      '<button class="btn btn--ghost btn--sm" id="sdEdit"><svg viewBox="0 0 24 24" style="width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.8"><path d="M4 20h4L18 10l-4-4L4 16v4Z"/></svg>수정</button>' +
      '<button class="btn btn--danger btn--sm" id="sdDel">삭제</button>' +
      '<button class="btn btn--sm" data-close>닫기</button></div>'
    );
    hydrate(modalPanel);
    document.getElementById("sdEdit").onclick = function () {
      var cur = Data.get(r.id);
      openStayForm(cur, (cur.stays || []).find(function (x) { return x.id === s.id; }));
    };
    document.getElementById("sdDel").onclick = function () { confirmDeleteStay(r, s); };
    modalPanel.querySelectorAll(".pd__photo").forEach(function (el) {
      el.onclick = function () {
        openLightbox(photos.map(function (ph) { return { key: ph.key, cap: r.name + " · " + s.name }; }), Number(el.getAttribute("data-idx")));
      };
    });
  }

  function confirmDeleteStay(r, s) {
    openConfirm("‘" + s.name + "’ 삭제", "이 숙소 기록과 사진이 함께 삭제됩니다.", function () {
      var c2 = Data.get(r.id);
      var tp = (c2.stays || []).find(function (x) { return x.id === s.id; });
      if (tp) (tp.photos || []).forEach(function (ph) { if (ph.key) window.ImgDB.delImage(ph.key); });
      c2.stays = (c2.stays || []).filter(function (x) { return x.id !== s.id; });
      Data.upsert(c2); closeModal(); renderStays(Data.get(r.id)); toast("숙소를 삭제했어요");
    });
  }

  function renderPlaces(r) {
    var box = document.getElementById("placeList");
    if (!box) return;
    var list = (r.places || []).filter(function (p) { return detailFilter === "all" || p.type === detailFilter; });
    if (!list.length) {
      box.innerHTML = '<p style="color:var(--text-2)">' +
        (detailFilter === "all" ? "아직 장소 기록이 없어요. ‘장소 추가’를 눌러보세요." : "이 분류에는 기록이 없어요.") + "</p>";
      return;
    }
    box.innerHTML = list.map(function (p) {
      var tm = typeMeta[p.type] || { label: "장소", cls: "" };
      var stars = p.rating ? '<span class="place__stars">' + "★".repeat(p.rating) + "</span>" : "";
      var first = (p.photos || [])[0];
      var thumb = first ? '<div class="place__thumb-sm" data-img-key="' + esc(first.key) + '"></div>' : "";
      return '<div class="place" data-open-place="' + esc(p.id) + '" role="button" tabindex="0">' + thumb +
        '<div class="place__body">' +
        '<div class="place__head"><span class="place__type ' + tm.cls + '">' + tm.label + "</span>" + stars + "</div>" +
        '<div class="place__name">' + esc(p.name) + "</div>" +
        (p.note ? '<div class="place__note place__note--clip">' + esc(p.note) + "</div>" : "") +
        "</div>" +
        '<div class="place__acts">' +
        '<button class="place__act" data-edit-place="' + esc(p.id) + '" title="수정"><svg viewBox="0 0 24 24"><path d="M4 20h4L18 10l-4-4L4 16v4Z"/></svg></button>' +
        '<button class="place__act" data-del-place="' + esc(p.id) + '" title="삭제"><svg viewBox="0 0 24 24"><path d="M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13"/></svg></button>' +
        "</div></div>";
    }).join("");
    hydrate(box);
  }

  // 장소 상세 모달 — 종류/이름/별점/한 줄 평 + 모든 사진
  function openPlaceDetail(r, p) {
    var tm = typeMeta[p.type] || { label: "장소", cls: "" };
    var stars = p.rating ? '<div class="pd__stars">' + "★".repeat(p.rating) + "</div>" : "";
    var photos = p.photos || [];
    var grid = photos.length
      ? '<div class="pd__photos">' + photos.map(function (ph, i) {
          return '<div class="pd__photo" data-idx="' + i + '"><img data-img-key="' + esc(ph.key) + '" alt="장소 사진"></div>';
        }).join("") + "</div>"
      : '<p class="pd__nophoto">등록된 사진이 없어요.</p>';
    openModal(
      '<div class="pd__type ' + tm.cls + '">' + tm.label + "</div>" +
      "<h3>" + esc(p.name) + "</h3>" + stars +
      (p.note ? '<p class="pd__note">' + esc(p.note) + "</p>" : "") + grid +
      '<div class="modal__actions">' +
      '<button class="btn btn--ghost btn--sm" id="pdEdit"><svg viewBox="0 0 24 24" style="width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.8"><path d="M4 20h4L18 10l-4-4L4 16v4Z"/></svg>수정</button>' +
      '<button class="btn btn--danger btn--sm" id="pdDel">삭제</button>' +
      '<button class="btn btn--sm" data-close>닫기</button></div>'
    );
    hydrate(modalPanel);
    document.getElementById("pdEdit").onclick = function () {
      var cur = Data.get(r.id);
      openPlaceForm(cur, (cur.places || []).find(function (x) { return x.id === p.id; }));
    };
    document.getElementById("pdDel").onclick = function () { confirmDeletePlace(r, p); };
    modalPanel.querySelectorAll(".pd__photo").forEach(function (el) {
      el.onclick = function () {
        openLightbox(photos.map(function (ph) { return { key: ph.key, cap: r.name + " · " + p.name }; }), Number(el.getAttribute("data-idx")));
      };
    });
  }

  function confirmDeletePlace(r, p) {
    openConfirm("‘" + p.name + "’ 삭제", "이 장소 기록과 사진이 함께 삭제됩니다.", function () {
      var c2 = Data.get(r.id);
      var tp = (c2.places || []).find(function (x) { return x.id === p.id; });
      if (tp) (tp.photos || []).forEach(function (ph) { if (ph.key) window.ImgDB.delImage(ph.key); });
      c2.places = (c2.places || []).filter(function (x) { return x.id !== p.id; });
      Data.upsert(c2); closeModal(); renderPlaces(Data.get(r.id)); toast("장소를 삭제했어요");
    });
  }

  function bindDetail(r) {
    document.querySelector('[data-act="edit-region"]').onclick = function () { openRegionForm(r); };
    document.querySelector('[data-act="delete-region"]').onclick = function () {
      openConfirm("‘" + r.name + "’ 기록 삭제", "이 지역의 모든 장소와 사진이 함께 삭제됩니다. 되돌릴 수 없어요.", function () {
        Data.remove(r.id); closeModal(); toast("삭제했어요"); go("/");
      });
    };
    document.querySelector('[data-act="add-place"]').onclick = function () { openPlaceForm(r, null); };

    document.querySelector('[data-act="add-visit"]').onclick = function () { openVisitForm(Data.get(r.id), null); };
    document.getElementById("visitList").addEventListener("click", function (e) {
      var edit = e.target.closest("[data-edit-visit]");
      if (edit) {
        var cur = Data.get(r.id);
        var v = getVisits(cur).find(function (x) { return x.id === edit.getAttribute("data-edit-visit"); });
        if (v) openVisitForm(cur, v);
        return;
      }
      var del = e.target.closest("[data-del-visit]");
      if (del) {
        var vid = del.getAttribute("data-del-visit");
        var cur2 = Data.get(r.id);
        materializeVisits(cur2);
        if (cur2.visits.length <= 1) { toast("최소 한 번의 방문 기록은 필요해요"); return; }
        var vv = cur2.visits.find(function (x) { return x.id === vid; });
        openConfirm("방문 기록 삭제", "‘" + esc(fmtVisit(vv)) + "’ 방문 기록을 삭제할까요?", function () {
          var c3 = Data.get(r.id);
          materializeVisits(c3);
          c3.visits = c3.visits.filter(function (x) { return x.id !== vid; });
          syncRegionDates(c3); Data.upsert(c3); closeModal(); renderRegion(r.id); toast("방문 기록을 삭제했어요");
        });
      }
    });

    document.getElementById("placeChips").addEventListener("click", function (e) {
      var c = e.target.closest(".chip"); if (!c) return;
      detailFilter = c.getAttribute("data-val");
      document.querySelectorAll("#placeChips .chip").forEach(function (x) { x.classList.toggle("is-active", x === c); });
      renderPlaces(Data.get(r.id));
    });

    // 장소 카드: 수정 / 삭제 / 클릭 시 상세 (위임)
    document.getElementById("placeList").addEventListener("click", function (e) {
      var edit = e.target.closest("[data-edit-place]");
      if (edit) {
        var cur = Data.get(r.id);
        var p = (cur.places || []).find(function (x) { return x.id === edit.getAttribute("data-edit-place"); });
        if (p) openPlaceForm(cur, p);
        return;
      }
      var del = e.target.closest("[data-del-place]");
      if (del) {
        var place = (Data.get(r.id).places || []).find(function (x) { return x.id === del.getAttribute("data-del-place"); });
        if (place) confirmDeletePlace(r, place);
        return;
      }
      var card = e.target.closest("[data-open-place]");
      if (card) {
        var p2 = (Data.get(r.id).places || []).find(function (x) { return x.id === card.getAttribute("data-open-place"); });
        if (p2) openPlaceDetail(Data.get(r.id), p2);
      }
    });

    document.querySelector('[data-act="add-stay"]').onclick = function () { openStayForm(Data.get(r.id), null); };

    // 숙소 카드: 수정 / 삭제 / 클릭 시 상세 (위임)
    document.getElementById("stayList").addEventListener("click", function (e) {
      var edit = e.target.closest("[data-edit-stay]");
      if (edit) {
        var cur = Data.get(r.id);
        var s = (cur.stays || []).find(function (x) { return x.id === edit.getAttribute("data-edit-stay"); });
        if (s) openStayForm(cur, s);
        return;
      }
      var del = e.target.closest("[data-del-stay]");
      if (del) {
        var stay = (Data.get(r.id).stays || []).find(function (x) { return x.id === del.getAttribute("data-del-stay"); });
        if (stay) confirmDeleteStay(r, stay);
        return;
      }
      var card = e.target.closest("[data-open-stay]");
      if (card) {
        var s2 = (Data.get(r.id).stays || []).find(function (x) { return x.id === card.getAttribute("data-open-stay"); });
        if (s2) openStayDetail(Data.get(r.id), s2);
      }
    });
  }

  /* ---------- 장소 추가/수정 폼 (정보 + 사진 통합) ---------- */
  function openPlaceForm(r, existing) {
    var isEdit = !!existing;
    var photos = isEdit ? (existing.photos || []).map(function (p) { return { id: p.id, key: p.key }; }) : []; // IDB에 저장됨
    var newItems = [];   // { tid, file, url } — 아직 저장 안 된 새 사진
    var removedKeys = []; // 삭제할 기존 사진 key
    var tidc = 0;

    var ratingOpts = ["0", "5", "4", "3", "2", "1"].map(function (v) {
      var cur = isEdit ? String(existing.rating || 0) : "0";
      return '<option value="' + v + '"' + (cur === v ? " selected" : "") + ">" +
        (v === "0" ? "없음" : "★".repeat(Number(v))) + "</option>";
    }).join("");

    openModal(
      '<h3>' + (isEdit ? "장소 수정" : "장소 추가") + '</h3>' +
      '<p class="modal__sub">' + esc(r.name) + '에서 다녀온 곳을 기록하세요.</p>' +
      '<div class="field"><label>장소 종류</label><select id="pType">' +
      TYPES.map(function (t) { return '<option value="' + t.k + '"' + (isEdit && existing.type === t.k ? " selected" : "") + ">" + t.label + "</option>"; }).join("") +
      '</select></div>' +
      '<div class="field"><label>장소 이름</label><input id="pName" type="text" placeholder="예) 광장시장 육회골목" autocomplete="off" value="' + (isEdit ? esc(existing.name) : "") + '"></div>' +
      '<div class="field"><label>평점 · 만족도 <span style="color:var(--text-3)">(선택)</span></label><select id="pRating">' + ratingOpts + '</select></div>' +
      '<div class="field"><label>후기 · 메모 <span style="color:var(--text-3)">(선택)</span></label><textarea id="pNote" placeholder="맛, 분위기, 추천 메뉴 등">' + (isEdit ? esc(existing.note || "") : "") + '</textarea></div>' +
      '<div class="field"><label>사진 <span style="color:var(--text-3)">(여러 장 가능)</span></label>' +
      '<label class="filedrop"><span>클릭해서 사진 추가</span><input type="file" id="pPhotos" accept="image/*" multiple></label>' +
      '<div class="photo-grid" id="photoGrid"></div></div>' +
      '<div class="modal__actions"><button class="btn btn--ghost" data-close>취소</button>' +
      '<button class="btn" id="pSave">' + (isEdit ? "저장" : "추가") + "</button></div>"
    );

    var grid = document.getElementById("photoGrid");
    function renderGrid() {
      grid.innerHTML =
        photos.map(function (ph) {
          return '<div class="photo-grid__item"><img data-img-key="' + esc(ph.key) + '" alt="">' +
            '<button class="photo-grid__rm" data-rm-ex="' + esc(ph.key) + '" title="삭제">&times;</button></div>';
        }).join("") +
        newItems.map(function (it) {
          return '<div class="photo-grid__item"><img src="' + it.url + '" alt="">' +
            '<button class="photo-grid__rm" data-rm-new="' + it.tid + '" title="삭제">&times;</button></div>';
        }).join("");
      hydrate(grid);
      grid.querySelectorAll("[data-rm-ex]").forEach(function (b) {
        b.onclick = function () {
          var k = b.getAttribute("data-rm-ex");
          removedKeys.push(k);
          photos = photos.filter(function (p) { return p.key !== k; });
          renderGrid();
        };
      });
      grid.querySelectorAll("[data-rm-new]").forEach(function (b) {
        b.onclick = function () {
          var t = b.getAttribute("data-rm-new");
          var it = newItems.find(function (x) { return String(x.tid) === t; });
          if (it) URL.revokeObjectURL(it.url);
          newItems = newItems.filter(function (x) { return String(x.tid) !== t; });
          renderGrid();
        };
      });
    }
    renderGrid();

    document.getElementById("pPhotos").onchange = function (e) {
      Array.prototype.slice.call(e.target.files || []).forEach(function (f) {
        newItems.push({ tid: ++tidc, file: f, url: URL.createObjectURL(f) });
      });
      e.target.value = "";
      renderGrid();
    };
    document.getElementById("pName").focus();

    document.getElementById("pSave").onclick = function () {
      var name = document.getElementById("pName").value.trim();
      if (!name) { toast("장소 이름을 입력해 주세요"); return; }
      var type = document.getElementById("pType").value;
      var note = document.getElementById("pNote").value.trim();
      var rating = Number(document.getElementById("pRating").value) || 0;

      var saveOps = newItems.map(function (it) {
        var key = Data.uid("img_");
        return window.ImgDB.putImage(key, it.file).then(function () { return { id: Data.uid("ph_"), key: key }; });
      });
      Promise.all(saveOps).then(function (saved) {
        removedKeys.forEach(function (k) { window.ImgDB.delImage(k); });
        var finalPhotos = photos.concat(saved);
        var cur = Data.get(r.id);
        cur.places = cur.places || [];
        if (isEdit) {
          var tp = cur.places.find(function (p) { return p.id === existing.id; });
          if (!tp) { tp = { id: existing.id }; cur.places.push(tp); }
          tp.type = type; tp.name = name; tp.note = note; tp.rating = rating; tp.photos = finalPhotos;
        } else {
          cur.places.push({ id: Data.uid("p_"), type: type, name: name, note: note, rating: rating, photos: finalPhotos });
        }
        Data.upsert(cur);
        newItems.forEach(function (it) { URL.revokeObjectURL(it.url); });
        closeModal();
        toast(isEdit ? "수정했어요" : "장소를 추가했어요");
        if (location.hash.indexOf("#/region/") === 0) { detailFilter = "all"; renderRegion(r.id); }
      });
    };
  }

  /* ---------- 숙소 추가/수정 폼 (독립 영역) ---------- */
  function openStayForm(r, existing) {
    var isEdit = !!existing;
    var photos = isEdit ? (existing.photos || []).map(function (p) { return { id: p.id, key: p.key }; }) : [];
    var newItems = [];
    var removedKeys = [];
    var tidc = 0;

    var ratingOpts = ["5", "4", "3", "2", "1"].map(function (v) {
      var cur = isEdit ? String(existing.rating || 5) : "5";
      return '<option value="' + v + '"' + (cur === v ? " selected" : "") + ">" + "★".repeat(Number(v)) + "</option>";
    }).join("");

    openModal(
      '<h3>' + (isEdit ? "숙소 수정" : "숙소 추가") + '</h3>' +
      '<p class="modal__sub">' + esc(r.name) + '에서 묵은 숙소를 기록하세요.</p>' +
      '<div class="field"><label>숙소 이름</label><input id="sName" type="text" placeholder="예) 롯데호텔 부산" autocomplete="off" value="' + (isEdit ? esc(existing.name) : "") + '"></div>' +
      '<div class="field"><label>별점</label><select id="sRating">' + ratingOpts + '</select></div>' +
      '<div class="field"><label>한 줄 평 · 후기 <span style="color:var(--text-3)">(선택)</span></label><textarea id="sNote" placeholder="위치, 객실 컨디션, 조식 등">' + (isEdit ? esc(existing.note || "") : "") + '</textarea></div>' +
      '<div class="field"><label>숙소 사진 <span style="color:var(--text-3)">(여러 장 가능)</span></label>' +
      '<label class="filedrop"><span>클릭해서 사진 추가</span><input type="file" id="sPhotos" accept="image/*" multiple></label>' +
      '<div class="photo-grid" id="stayPhotoGrid"></div></div>' +
      '<div class="modal__actions"><button class="btn btn--ghost" data-close>취소</button>' +
      '<button class="btn" id="sSave">' + (isEdit ? "저장" : "추가") + "</button></div>"
    );

    var grid = document.getElementById("stayPhotoGrid");
    function renderGrid() {
      grid.innerHTML =
        photos.map(function (ph) {
          return '<div class="photo-grid__item"><img data-img-key="' + esc(ph.key) + '" alt="">' +
            '<button class="photo-grid__rm" data-rm-ex="' + esc(ph.key) + '" title="삭제">&times;</button></div>';
        }).join("") +
        newItems.map(function (it) {
          return '<div class="photo-grid__item"><img src="' + it.url + '" alt="">' +
            '<button class="photo-grid__rm" data-rm-new="' + it.tid + '" title="삭제">&times;</button></div>';
        }).join("");
      hydrate(grid);
      grid.querySelectorAll("[data-rm-ex]").forEach(function (b) {
        b.onclick = function () {
          var k = b.getAttribute("data-rm-ex");
          removedKeys.push(k);
          photos = photos.filter(function (p) { return p.key !== k; });
          renderGrid();
        };
      });
      grid.querySelectorAll("[data-rm-new]").forEach(function (b) {
        b.onclick = function () {
          var t = b.getAttribute("data-rm-new");
          var it = newItems.find(function (x) { return String(x.tid) === t; });
          if (it) URL.revokeObjectURL(it.url);
          newItems = newItems.filter(function (x) { return String(x.tid) !== t; });
          renderGrid();
        };
      });
    }
    renderGrid();

    document.getElementById("sPhotos").onchange = function (e) {
      Array.prototype.slice.call(e.target.files || []).forEach(function (f) {
        newItems.push({ tid: ++tidc, file: f, url: URL.createObjectURL(f) });
      });
      e.target.value = "";
      renderGrid();
    };
    document.getElementById("sName").focus();

    document.getElementById("sSave").onclick = function () {
      var name = document.getElementById("sName").value.trim();
      if (!name) { toast("숙소 이름을 입력해 주세요"); return; }
      var rating = Number(document.getElementById("sRating").value) || 0;
      var note = document.getElementById("sNote").value.trim();

      var saveOps = newItems.map(function (it) {
        var key = Data.uid("img_");
        return window.ImgDB.putImage(key, it.file).then(function () { return { id: Data.uid("ph_"), key: key }; });
      });
      Promise.all(saveOps).then(function (saved) {
        removedKeys.forEach(function (k) { window.ImgDB.delImage(k); });
        var finalPhotos = photos.concat(saved);
        var cur = Data.get(r.id);
        cur.stays = cur.stays || [];
        if (isEdit) {
          var tp = cur.stays.find(function (p) { return p.id === existing.id; });
          if (!tp) { tp = { id: existing.id }; cur.stays.push(tp); }
          tp.name = name; tp.rating = rating; tp.note = note; tp.photos = finalPhotos;
        } else {
          cur.stays.push({ id: Data.uid("s_"), name: name, rating: rating, note: note, photos: finalPhotos });
        }
        Data.upsert(cur);
        newItems.forEach(function (it) { URL.revokeObjectURL(it.url); });
        closeModal();
        toast(isEdit ? "수정했어요" : "숙소를 추가했어요");
        if (location.hash.indexOf("#/region/") === 0) renderRegion(r.id);
      });
    };
  }

  /* ---------- 재방문(방문 기록) 추가/수정 폼 ---------- */
  function openVisitForm(r, existing) {
    var isEdit = !!existing;
    openModal(
      '<h3>' + (isEdit ? "방문 기록 수정" : "재방문 추가") + '</h3>' +
      '<p class="modal__sub">' + esc(r.name) + '을(를) 방문한 날짜를 기록하세요.</p>' +
      '<div class="field--row"><div class="field"><label>방문 시작일</label><input id="vDate" type="date" value="' + (isEdit ? esc(existing.date || "") : "") + '"></div>' +
      '<div class="field"><label>종료일 <span style="color:var(--text-3)">(선택)</span></label><input id="vEnd" type="date" value="' + (isEdit ? esc(existing.endDate || "") : "") + '"></div></div>' +
      '<div class="modal__actions"><button class="btn btn--ghost" data-close>취소</button>' +
      '<button class="btn" id="vSave">' + (isEdit ? "저장" : "추가") + "</button></div>"
    );
    document.getElementById("vSave").onclick = function () {
      var date = document.getElementById("vDate").value;
      if (!date) { toast("방문 시작일을 선택해 주세요"); return; }
      var end = document.getElementById("vEnd").value || "";
      if (end && end < date) { toast("종료일이 시작일보다 빠를 수 없어요"); return; }
      var cur = Data.get(r.id);
      materializeVisits(cur);
      if (isEdit) {
        var v = cur.visits.find(function (x) { return x.id === existing.id; });
        if (v) { v.date = date; v.endDate = end; }
      } else {
        cur.visits.push({ id: Data.uid("v_"), date: date, endDate: end });
      }
      syncRegionDates(cur); Data.upsert(cur); closeModal();
      toast(isEdit ? "수정했어요" : "재방문 기록을 추가했어요");
      renderRegion(r.id);
    };
  }

  /* =====================================================
     지역 등록/수정 폼
     ===================================================== */
  function bindAdd() {
    app.querySelectorAll('[data-act="add-region"]').forEach(function (b) {
      b.onclick = function () { openRegionForm(null); };
    });
  }

  function openRegionForm(existing) {
    var isEdit = !!existing;
    var r = existing || {};
    var coverBlob = null; // 크롭 완료된 16:9 Blob (있으면 저장 시 사용)

    var dateFields = isEdit ? "" :
      '<div class="field--row"><div class="field"><label>방문 시작일</label><input id="rDate" type="date"></div>' +
      '<div class="field"><label>종료일 <span style="color:var(--text-3)">(선택)</span></label><input id="rEnd" type="date"></div></div>';

    openModal(
      '<h3>' + (isEdit ? "여행 정보 수정" : "여행 지역 추가") + '</h3>' +
      '<p class="modal__sub">' + (isEdit ? "지역명·설명·대표 이미지를 수정합니다. (날짜는 ‘방문 기록’에서 관리)" : "방문한 지역과 날짜, 대표 사진을 등록하세요.") + '</p>' +
      '<div class="field"><label>방문 지역</label>' +
      '<input id="rName" type="text" list="cityList" placeholder="예) 부산, 강릉, 제주…" autocomplete="off" value="' + esc(r.name || "") + '">' +
      '<datalist id="cityList">' + Geo.cityNames().map(function (c) { return '<option value="' + c + '">'; }).join("") + '</datalist>' +
      '<div class="hint" id="coordHint"></div></div>' +
      dateFields +
      '<div class="field"><label>한줄 설명 <span style="color:var(--text-3)">(선택)</span></label>' +
      '<textarea id="rDesc" placeholder="이 여행을 한마디로 남긴다면?">' + esc(r.description || "") + '</textarea></div>' +
      '<div class="field"><label>대표 이미지 <span style="color:var(--text-3)">(선택 · 16:9)</span></label>' +
      '<div class="cover-pick" id="coverPick"><div class="cover-pick__thumb" id="coverThumb"></div>' +
      '<div class="cover-pick__txt"><strong id="coverText">' + (isEdit && r.cover ? "대표 이미지 변경" : "대표 이미지 선택") + '</strong>' +
      '<span>사진을 고르고 영역을 직접 맞출 수 있어요</span></div>' +
      '<input type="file" id="rCover" accept="image/*" hidden></div></div>' +
      '<div class="modal__actions"><button class="btn btn--ghost" data-close>취소</button>' +
      '<button class="btn" id="rSave">' + (isEdit ? "저장" : "추가") + "</button></div>"
    );

    var nameInput = document.getElementById("rName");
    var hint = document.getElementById("coordHint");
    function updateHint() {
      var c = Geo.coordsOf(nameInput.value.trim());
      hint.textContent = c
        ? "지도에 표시됩니다 · " + Geo.regionOf(nameInput.value.trim()) + " 권역"
        : (nameInput.value.trim() ? "목록에 없는 지역은 지도 핀 없이 저장돼요(목록·타임라인·갤러리에는 표시)." : "");
    }
    nameInput.oninput = updateHint; updateHint();

    // 대표 이미지 썸네일(기존 또는 새로 크롭한 것)
    var coverThumb = document.getElementById("coverThumb");
    if (isEdit && r.cover) { coverThumb.setAttribute("data-img-key", r.cover); hydrate(coverThumb.parentNode); }
    function showCoverThumb(blob) {
      coverThumb.removeAttribute("data-img-key");
      coverThumb.style.backgroundImage = "url(" + URL.createObjectURL(blob) + ")";
      document.getElementById("coverText").textContent = "대표 이미지 변경";
    }

    document.getElementById("coverPick").onclick = function (e) {
      if (e.target.tagName === "INPUT") return;
      document.getElementById("rCover").click();
    };
    document.getElementById("rCover").onchange = function (e) {
      var file = e.target.files[0];
      e.target.value = "";
      if (!file) return;
      openCropper(file).then(function (blob) { if (blob) { coverBlob = blob; showCoverThumb(blob); } });
    };

    document.getElementById("rSave").onclick = function () {
      var name = nameInput.value.trim();
      if (!name) { toast("방문 지역을 입력해 주세요"); return; }

      // 추가 모드: 중복 지역이면 새 카드 대신 기존 카드에 재방문 추가
      if (!isEdit) {
        var date = document.getElementById("rDate").value;
        if (!date) { toast("방문 시작일을 선택해 주세요"); return; }
        var end = document.getElementById("rEnd").value || "";
        if (end && end < date) { toast("종료일이 시작일보다 빠를 수 없어요"); return; }
        var dup = Data.all().find(function (x) {
          return (x.name || "").trim().toLowerCase() === name.toLowerCase();
        });
        if (dup) {
          addVisit(dup, date, end);
          closeModal();
          toast("이미 등록된 지역이에요 · 재방문 기록을 추가했어요");
          go("/region/" + dup.id);
          return;
        }
      }

      var region = isEdit ? Data.get(r.id) : { id: Data.uid("r_"), places: [], stays: [], visits: [], createdAt: Date.now() };
      region.name = name;
      region.region = Geo.regionOf(name);
      var c = Geo.coordsOf(name);
      region.lat = c ? c[0] : null;
      region.lng = c ? c[1] : null;
      region.description = document.getElementById("rDesc").value.trim();
      if (!isEdit) {
        region.visits = [{ id: Data.uid("v_"), date: document.getElementById("rDate").value, endDate: document.getElementById("rEnd").value || "" }];
        syncRegionDates(region);
      }

      var finish = function () {
        Data.upsert(region); closeModal();
        toast(isEdit ? "수정했어요" : "여행 지역을 추가했어요");
        if (isEdit) renderRegion(region.id);
        else go("/region/" + region.id);
      };

      if (coverBlob) {
        var oldCover = region.cover;
        var newCoverKey = Data.uid("img_");
        window.ImgDB.putImage(newCoverKey, coverBlob).then(function () {
          region.cover = newCoverKey;
          if (oldCover) window.ImgDB.delImage(oldCover);
          finish();
        });
      } else { finish(); }
    };
  }

  /* =====================================================
     대표 이미지 에디터 (확대/축소 · 드래그 · 16:9 크롭)
     외부 라이브러리 없이 canvas로 구현. Promise<Blob|null> 반환.
     ===================================================== */
  function openCropper(file) {
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(file);
      var imgEl = new Image();
      imgEl.onload = function () { build(); };
      imgEl.onerror = function () { URL.revokeObjectURL(url); toast("이미지를 불러오지 못했어요"); resolve(null); };
      imgEl.src = url;

      function build() {
        var ov = document.createElement("div");
        ov.className = "cropper";
        ov.innerHTML =
          '<div class="cropper__panel">' +
          '<h3>대표 이미지 편집</h3>' +
          '<p class="modal__sub">드래그로 위치를, 슬라이더(또는 휠)로 크기를 맞추세요. 파란 영역이 대표 이미지로 저장됩니다.</p>' +
          '<div class="cropper__frame" id="cropFrame"><img id="cropImg" alt="" draggable="false"></div>' +
          '<div class="cropper__zoom"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3-3M8 11h6"/></svg>' +
          '<input type="range" id="cropZoom" min="1" max="4" step="0.01" value="1">' +
          '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3-3M11 8v6M8 11h6"/></svg></div>' +
          '<div class="modal__actions"><button class="btn btn--ghost" id="cropCancel">취소</button>' +
          '<button class="btn" id="cropApply">적용</button></div></div>';
        document.body.appendChild(ov);
        document.body.style.overflow = "hidden";

        var frame = ov.querySelector("#cropFrame");
        var im = ov.querySelector("#cropImg");
        var zoom = ov.querySelector("#cropZoom");
        var FW, FH, IW = imgEl.naturalWidth, IH = imgEl.naturalHeight;
        var baseScale, scale, ox, oy;

        var ready = false;
        function layout() {
          FW = frame.clientWidth; FH = frame.clientHeight;
          if (!FW || !FH) { setTimeout(layout, 16); return; } // 프레임 크기 준비될 때까지
          baseScale = Math.max(FW / IW, FH / IH);
          scale = baseScale * parseFloat(zoom.value);
          ox = (FW - IW * scale) / 2; oy = (FH - IH * scale) / 2; // 중앙 정렬
          ready = true;
          apply();
        }
        function clamp() {
          var w = IW * scale, h = IH * scale;
          ox = Math.min(0, Math.max(FW - w, ox));
          oy = Math.min(0, Math.max(FH - h, oy));
        }
        function apply() {
          clamp();
          im.style.width = (IW * scale) + "px";
          im.style.height = (IH * scale) + "px";
          im.style.transform = "translate(" + ox + "px," + oy + "px)";
        }
        im.onload = layout;
        im.src = url;
        // rAF가 헤드리스/백그라운드에서 안 돌 수 있어 타이머로도 시도
        layout();
        setTimeout(layout, 30);

        zoom.oninput = function () {
          if (!ready) return;
          var prev = scale, cx = FW / 2, cy = FH / 2;
          scale = baseScale * parseFloat(zoom.value);
          // 중심 기준 확대
          ox = cx - (cx - ox) * (scale / prev);
          oy = cy - (cy - oy) * (scale / prev);
          apply();
        };
        frame.addEventListener("wheel", function (e) {
          e.preventDefault();
          var d = e.deltaY < 0 ? 1.06 : 1 / 1.06;
          var nz = Math.min(4, Math.max(1, parseFloat(zoom.value) * d));
          zoom.value = nz; zoom.oninput();
        }, { passive: false });

        // 드래그(포인터)
        var drag = null;
        frame.addEventListener("pointerdown", function (e) {
          if (!ready) return;
          drag = { x: e.clientX, y: e.clientY }; frame.setPointerCapture(e.pointerId);
        });
        frame.addEventListener("pointermove", function (e) {
          if (!drag) return;
          ox += e.clientX - drag.x; oy += e.clientY - drag.y;
          drag.x = e.clientX; drag.y = e.clientY; apply();
        });
        frame.addEventListener("pointerup", function () { drag = null; });
        frame.addEventListener("pointercancel", function () { drag = null; });

        function done(blob) {
          URL.revokeObjectURL(url);
          ov.remove();
          if (modal.hidden && lb.hidden) document.body.style.overflow = "";
          resolve(blob);
        }
        ov.querySelector("#cropCancel").onclick = function () { done(null); };
        ov.querySelector("#cropApply").onclick = function () {
          if (!ready) { layout(); }
          var OUT_W = 1280, OUT_H = 720;
          var cv = document.createElement("canvas");
          cv.width = OUT_W; cv.height = OUT_H;
          var ctx = cv.getContext("2d");
          var sx = -ox / scale, sy = -oy / scale, sw = FW / scale, sh = FH / scale;
          ctx.drawImage(imgEl, sx, sy, sw, sh, 0, 0, OUT_W, OUT_H);
          cv.toBlob(function (blob) { done(blob || null); }, "image/jpeg", 0.9);
        };
      }
    });
  }

  /* =====================================================
     지도
     ===================================================== */
  function renderMap() {
    var regions = Data.all();
    var pinned = regions.filter(function (r) { return r.lat != null && r.lng != null; });

    // 같은 좌표 겹침 방지: 약간씩 분산
    var groups = {};
    pinned.forEach(function (r) {
      var k = r.lat.toFixed(2) + "," + r.lng.toFixed(2);
      (groups[k] = groups[k] || []).push(r);
    });
    var pins = [];
    Object.keys(groups).forEach(function (k) {
      var arr = groups[k];
      arr.forEach(function (r, i) {
        var p = Geo.project(r.lat, r.lng);
        if (arr.length > 1) { var ang = (i / arr.length) * Math.PI * 2; p.x += Math.cos(ang) * 9; p.y += Math.sin(ang) * 9; }
        pins.push({ r: r, x: p.x, y: p.y });
      });
    });

    var svg = '<svg viewBox="0 0 600 760" role="img" aria-label="방문한 지역 지도">' +
      '<path class="kr-land" d="' + Geo.KR_PATH + '"/>' +
      '<ellipse class="kr-land" cx="' + Geo.JEJU.cx + '" cy="' + Geo.JEJU.cy + '" rx="' + Geo.JEJU.rx + '" ry="' + Geo.JEJU.ry + '"/>' +
      pins.map(function (p) {
        var z = zoneOfRegion(p.r.region);
        return '<g class="kr-pin" data-id="' + esc(p.r.id) + '" transform="translate(' + p.x + ',' + p.y + ')">' +
          '<circle class="ring" r="14" style="stroke:' + z.color + '"/>' +
          '<circle class="dot" r="6.5" style="fill:' + z.color + '"/>' +
          '<text x="0" y="-13" text-anchor="middle">' + esc(p.r.name) + "</text></g>";
      }).join("") + "</svg>";

    // 권역 범례
    var hasEtc = pins.some(function (p) { return zoneOfRegion(p.r.region).key === "etc"; });
    var legendZones = ZONES.concat(hasEtc ? [ZONE_ETC] : []);
    var legend = '<div class="map-legend">' + legendZones.map(function (z) {
      return '<div class="map-legend__item"><span class="map-legend__dot" style="background:' + z.color + '"></span>' + z.label + "</div>";
    }).join("") + "</div>";

    var html = '<div class="wrap view">' +
      '<div class="section-head"><div><h2>여행 지도</h2><p>방문한 지역을 지도에서 한눈에. 핀을 누르면 그곳의 기록이 보여요.</p></div>' +
      '<button class="btn btn--sm" data-act="add-region"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>지역 추가</button></div>';

    if (!regions.length) {
      html += emptyState("지도에 표시할 기록이 없어요", "지역을 추가하면 지도에 핀으로 표시됩니다.", "add-region", "여행 지역 추가");
      html += "</div>"; app.innerHTML = html; bindAdd(); return;
    }

    html += '<div class="map-layout"><div class="map-stage">' + svg + legend + "</div>" +
      '<div class="map-panel" id="mapPanel"><p class="map-panel__hint">지도에서 핀을 선택하면 해당 지역의 맛집·놀거리 기록이 여기에 표시됩니다.</p></div></div>';

    if (pinned.length < regions.length) {
      html += '<p class="hint" style="margin-top:14px">* 좌표가 등록되지 않은 지역 ' + (regions.length - pinned.length) +
        '곳은 지도에 표시되지 않아요(목록의 도시명을 입력하면 자동 표시).</p>';
    }
    html += "</div>";
    app.innerHTML = html;
    bindAdd();

    app.querySelectorAll(".kr-pin").forEach(function (g) {
      g.addEventListener("click", function () {
        app.querySelectorAll(".kr-pin").forEach(function (x) { x.classList.remove("is-active"); });
        g.classList.add("is-active");
        showMapPanel(g.getAttribute("data-id"));
      });
    });
  }

  function showMapPanel(id) {
    var r = Data.get(id); if (!r) return;
    var panel = document.getElementById("mapPanel");
    var places = r.places || [];
    var stays = r.stays || [];
    var body = places.slice(0, 8).map(function (p) {
      var tm = typeMeta[p.type] || { label: "장소", cls: "" };
      return '<div class="mini-place"><span>' + esc(p.name) + '</span><span class="mp-type ' + tm.cls + '">' + tm.label + "</span></div>";
    }).join("");
    if (places.length > 8) body += '<div class="mini-place"><span style="color:var(--text-2)">외 ' + (places.length - 8) + "곳</span><span></span></div>";
    body += stays.map(function (s) {
      return '<div class="mini-place"><span>' + esc(s.name) + '</span><span class="mp-type" style="color:var(--accent)">숙소</span></div>';
    }).join("");
    if (!body) body = '<p class="map-panel__hint">아직 등록된 기록이 없어요.</p>';
    var photoCount = regionPhotoCount(r);
    panel.innerHTML = '<h3>' + esc(r.name) + "</h3>" +
      '<div class="sub">' + esc(r.region || "") + " · " + esc(fmtVisit(latestVisit(r))) +
        (getVisits(r).length > 1 ? " · " + getVisits(r).length + "회" : "") + " · 사진 " + photoCount + "장</div>" +
      body +
      '<a class="btn btn--block" style="margin-top:16px" href="#/region/' + esc(r.id) + '">기록 전체 보기</a>';
  }

  /* =====================================================
     갤러리 (전체 사진)
     ===================================================== */
  var galleryFilter = "all";

  function renderGallery() {
    var regions = Data.all();
    var photos = [];
    regions.forEach(function (r) {
      (r.places || []).forEach(function (pl) {
        (pl.photos || []).forEach(function (ph) {
          photos.push({ key: ph.key, region: r.name, place: pl.name, cat: pl.type });
        });
      });
      (r.stays || []).forEach(function (st) {
        (st.photos || []).forEach(function (ph) {
          photos.push({ key: ph.key, region: r.name, place: st.name, cat: "stay" });
        });
      });
    });

    var html = '<div class="wrap view">' +
      '<div class="section-head"><div><h2>사진 갤러리</h2><p>' + photos.length + '장의 여행 사진</p></div></div>';

    if (!photos.length) {
      html += emptyState("사진이 아직 없어요", "장소를 기록할 때 사진을 함께 올리면 여기에 모여요.", null, null);
      html += "</div>"; app.innerHTML = html; return;
    }

    // 카테고리 필터
    var cats = [{ k: "all", label: "전체" }]
      .concat(TYPES.map(function (t) { return { k: t.k, label: t.label }; }))
      .concat([{ k: "stay", label: "숙소" }]);
    html += '<div class="chips" id="galChips">' + cats.map(function (c) {
      return chip(c.k, c.label, galleryFilter);
    }).join("") + "</div>";
    html += '<div class="gphoto-grid" id="allGallery"></div></div>';

    app.innerHTML = html;
    renderGalleryGrid(photos);

    document.getElementById("galChips").addEventListener("click", function (e) {
      var c = e.target.closest(".chip"); if (!c) return;
      galleryFilter = c.getAttribute("data-val");
      document.querySelectorAll("#galChips .chip").forEach(function (x) { x.classList.toggle("is-active", x === c); });
      renderGalleryGrid(photos);
    });
  }

  function renderGalleryGrid(photos) {
    var grid = document.getElementById("allGallery");
    if (!grid) return;
    var list = photos.filter(function (p) { return galleryFilter === "all" || p.cat === galleryFilter; });
    if (!list.length) {
      grid.innerHTML = '<p style="color:var(--text-2);grid-column:1/-1;padding:20px 0">이 분류에는 사진이 없어요.</p>';
      return;
    }
    grid.innerHTML = list.map(function (p, i) {
      return '<div class="gphoto" data-idx="' + i + '"><img data-img-key="' + esc(p.key) + '" alt="여행 사진"></div>';
    }).join("");
    hydrate(grid);
    grid.querySelectorAll(".gphoto").forEach(function (item) {
      item.onclick = function () { openLightbox(list, Number(item.getAttribute("data-idx"))); };
    });
  }

  /* =====================================================
     타임라인 (연도별)
     ===================================================== */
  function renderTimeline() {
    var regions = Data.all();
    // 방문별로 항목 펼치기(재방문은 각 연도에 표시)
    var entries = [];
    regions.forEach(function (r) {
      getVisits(r).forEach(function (v) { if (v.date) entries.push({ r: r, v: v }); });
    });
    entries.sort(function (a, b) { return (b.v.date || "").localeCompare(a.v.date || ""); });

    var html = '<div class="wrap view">' +
      '<div class="section-head"><div><h2>여행 타임라인</h2><p>연도별로 정리된 나의 여행 기록 (재방문 포함)</p></div>' +
      '<button class="btn btn--sm" data-act="add-region"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>지역 추가</button></div>';

    if (!entries.length) {
      html += emptyState("타임라인이 비어 있어요", "방문일을 입력해 지역을 추가하면 연도별로 정리됩니다.", "add-region", "여행 지역 추가");
      html += "</div>"; app.innerHTML = html; bindAdd(); return;
    }

    var byYear = {};
    entries.forEach(function (e) { var y = e.v.date.slice(0, 4); (byYear[y] = byYear[y] || []).push(e); });
    var years = Object.keys(byYear).sort(function (a, b) { return b.localeCompare(a); });

    years.forEach(function (y) {
      html += '<div class="tl-year"><h2>' + y + '</h2><span>' + byYear[y].length + '건</span></div><div class="tl">';
      byYear[y].forEach(function (e) {
        var r = e.r;
        var counts = {};
        (r.places || []).forEach(function (p) { counts[p.type] = (counts[p.type] || 0) + 1; });
        var tags = TYPES.filter(function (t) { return counts[t.k]; })
          .map(function (t) { return '<span class="tag">' + t.label + " " + counts[t.k] + "</span>"; }).join("");
        var thumb = r.cover
          ? '<img class="tl-card__thumb" data-img-key="' + esc(r.cover) + '" alt="">'
          : '<div class="tl-card__thumb tl-card__thumb--empty">' + placeIcon() + "</div>";
        html += '<div class="tl-item"><a class="tl-card" href="#/region/' + esc(r.id) + '">' + thumb +
          '<div><div class="tl-card__date">' + esc(fmtVisit(e.v)) + " · " + esc(r.region || "") + "</div>" +
          '<div class="tl-card__title">' + esc(r.name) + "</div>" +
          '<div class="tl-card__tags">' + (tags || '<span class="tag">기록</span>') + "</div></div></a></div>";
      });
      html += "</div>";
    });
    html += "</div>";
    app.innerHTML = html;
    hydrate();
    bindAdd();
  }

  /* =====================================================
     라이트박스
     ===================================================== */
  var lb = document.getElementById("lightbox");
  var lbImg = document.getElementById("lbImg");
  var lbCap = document.getElementById("lbCaption");
  var lbSet = [], lbIdx = 0;

  function openLightbox(set, idx) {
    lbSet = set; lbIdx = idx; lb.hidden = false;
    document.body.style.overflow = "hidden";
    showLB();
  }
  function showLB() {
    var item = lbSet[lbIdx]; if (!item) return;
    lbImg.removeAttribute("src");
    getURL(item.key).then(function (u) { if (u) lbImg.src = u; });
    var count = '<span class="lb-count">' + (lbIdx + 1) + " / " + lbSet.length + "</span>";
    if (item.region || item.place) {
      var cm = item.cat ? catMeta(item.cat) : null;
      var loc = '<span class="lb-line"><svg viewBox="0 0 24 24"><path d="M12 21s-6-5.7-6-10a6 6 0 0 1 12 0c0 4.3-6 10-6 10Z"/><circle cx="12" cy="11" r="2.4"/></svg>' + esc(item.region || "") + "</span>";
      var pl = item.place ? '<span class="lb-line lb-place"><span class="lb-dot" style="background:' + (cm ? cm.color : "#888") + '"></span>' + esc(item.place) + "</span>" : "";
      lbCap.innerHTML = '<div class="lb-meta">' + loc + pl + "</div>" + count;
    } else {
      lbCap.innerHTML = '<span class="lb-line">' + esc(item.cap || "") + "</span>" + count;
    }
  }
  function closeLB() { lb.hidden = true; if (modal.hidden) document.body.style.overflow = ""; }
  function moveLB(d) { lbIdx = (lbIdx + d + lbSet.length) % lbSet.length; showLB(); }

  document.getElementById("lbClose").onclick = closeLB;
  document.getElementById("lbPrev").onclick = function () { moveLB(-1); };
  document.getElementById("lbNext").onclick = function () { moveLB(1); };
  lb.addEventListener("click", function (e) { if (e.target === lb) closeLB(); });
  document.addEventListener("keydown", function (e) {
    if (lb.hidden) return;
    if (e.key === "ArrowLeft") moveLB(-1);
    else if (e.key === "ArrowRight") moveLB(1);
  });

  /* =====================================================
     공통 컴포넌트 헬퍼
     ===================================================== */
  function stat(n, label) {
    return '<div class="stat"><div class="stat__num">' + n + '</div><div class="stat__label">' + label + "</div></div>";
  }
  function chip(val, label, active) {
    return '<button class="chip' + (active === val ? " is-active" : "") + '" data-val="' + val + '">' + label + "</button>";
  }
  function opt(v, label, cur) {
    return '<option value="' + v + '"' + (cur === v ? " selected" : "") + ">" + label + "</option>";
  }
  function emptyState(title, desc, act, actLabel) {
    return '<div class="empty"><svg viewBox="0 0 24 24"><path d="M3 7l9-4 9 4-9 4-9-4Zm0 0v10l9 4 9-4V7"/></svg>' +
      "<h3>" + title + "</h3><p>" + desc + "</p>" +
      (act ? '<button class="btn" data-act="' + act + '">' + actLabel + "</button>" : "") + "</div>";
  }
  function openConfirm(title, msg, onYes) {
    openModal('<h3>' + esc(title) + '</h3><p class="modal__sub">' + esc(msg) + '</p>' +
      '<div class="modal__actions"><button class="btn btn--ghost" data-close>취소</button>' +
      '<button class="btn btn--danger" id="cYes">삭제</button></div>');
    document.getElementById("cYes").onclick = onYes;
  }
  function uniq(arr) { return arr.filter(function (v, i) { return arr.indexOf(v) === i; }); }

  /* =====================================================
     공유 모듈 연동
     ===================================================== */
  if (window.Share) {
    // 원격(상대) 변경이 로컬에 반영되면 현재 화면을 다시 그림
    window.Share.onRemoteData = function () { router(); };
    // 공유 상태 변화 → 설정 화면이면 갱신 + 안내 토스트 (콜백 등록)
    window.Share.onChange(function (state, evt) {
      if (evt === "remote") toast("공유 내용이 업데이트되었어요");
      else if ((evt === "ended" || evt === "error") && state.error) toast(state.error);
      if (location.hash.slice(1) === "/settings") renderSettings();
    });
    try { window.Share.init(); } catch (e) {}
  }

  /* =====================================================
     시작
     ===================================================== */
  window.addEventListener("hashchange", router);
  router();
})();

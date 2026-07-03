/* ===========================================================
   data.js — 여행 지역 메타데이터 (localStorage)
   사진/대표이미지 자체는 ImgDB(IndexedDB)에 저장하고,
   여기에는 그 key 참조와 텍스트 정보만 둔다.

   Region 형태:
   {
     id, name, region, lat, lng,
     date, endDate, cover (imgKey|null),
     description,
     places: [{ id, type:'food'|'cafe'|'spot'|'play', name, note, rating,
                photos:[{ id, key }] }],
     stays:  [{ id, name, rating, note, photos:[{ id, key }] }],
     createdAt
   }
   =========================================================== */
(function (global) {
  "use strict";

  var KEY = "travel.regions.v1";

  function all() {
    try { return JSON.parse(localStorage.getItem(KEY)) || []; }
    catch (e) { return []; }
  }
  function saveAll(list) {
    localStorage.setItem(KEY, JSON.stringify(list));
    // 로컬에서 발생한 변경을 외부(공유 모듈 등)에 통지 — 공유 연결 시 Firestore로 push
    if (global.Data && typeof global.Data._onSave === "function") {
      try { global.Data._onSave(list); } catch (e) { /* 무시 */ }
    }
  }
  // 원격(공유 상대)에서 받은 데이터를 통지 없이 그대로 반영 (push 루프 방지)
  function replaceAll(list) { localStorage.setItem(KEY, JSON.stringify(list || [])); }
  function get(id) { return all().find(function (r) { return r.id === id; }) || null; }

  function upsert(region) {
    var list = all();
    var i = list.findIndex(function (r) { return r.id === region.id; });
    if (i >= 0) list[i] = region; else list.push(region);
    saveAll(list);
    return region;
  }

  // 지역과 연결된 모든 이미지(대표+사진)를 IndexedDB에서 제거 후 삭제
  function remove(id) {
    var r = get(id);
    var keys = [];
    if (r) {
      if (r.cover) keys.push(r.cover);
      (r.photos || []).forEach(function (p) { if (p.key) keys.push(p.key); }); // 레거시
      (r.places || []).forEach(function (pl) {
        (pl.photos || []).forEach(function (ph) { if (ph.key) keys.push(ph.key); });
      });
      (r.stays || []).forEach(function (st) {
        (st.photos || []).forEach(function (ph) { if (ph.key) keys.push(ph.key); });
      });
    }
    keys.forEach(function (k) { global.ImgDB.delImage(k); });
    saveAll(all().filter(function (x) { return x.id !== id; }));
  }

  function uid(prefix) {
    return (prefix || "") + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  global.Data = {
    all: all, get: get, upsert: upsert, remove: remove, uid: uid,
    saveAll: saveAll, replaceAll: replaceAll
  };
})(window);

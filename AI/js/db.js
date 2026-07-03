/* ===========================================================
   db.js — IndexedDB 이미지 저장소 (사진/대표 이미지 Blob 보관)
   사진은 용량이 크므로 localStorage 대신 IndexedDB에 저장한다.
   외부 라이브러리 없이 브라우저 기본 API만 사용.
   =========================================================== */
(function (global) {
  "use strict";

  var DB_NAME = "travel-archive";
  var DB_VER = 1;
  var STORE = "images";
  var dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = function (e) {
        var db = e.target.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
    return dbPromise;
  }

  function tx(mode) {
    return open().then(function (db) {
      return db.transaction(STORE, mode).objectStore(STORE);
    });
  }

  function putImage(key, blob) {
    return tx("readwrite").then(function (store) {
      return new Promise(function (resolve, reject) {
        var r = store.put(blob, key);
        r.onsuccess = function () { resolve(key); };
        r.onerror = function () { reject(r.error); };
      });
    });
  }

  function getImage(key) {
    if (!key) return Promise.resolve(null);
    return tx("readonly").then(function (store) {
      return new Promise(function (resolve, reject) {
        var r = store.get(key);
        r.onsuccess = function () { resolve(r.result || null); };
        r.onerror = function () { reject(r.error); };
      });
    });
  }

  function delImage(key) {
    if (!key) return Promise.resolve();
    return tx("readwrite").then(function (store) {
      return new Promise(function (resolve, reject) {
        var r = store.delete(key);
        r.onsuccess = function () { resolve(); };
        r.onerror = function () { reject(r.error); };
      });
    });
  }

  global.ImgDB = { putImage: putImage, getImage: getImage, delImage: delImage };
})(window);

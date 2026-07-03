/* ===========================================================
   share.js — 공유(협업) 엔진
   Firebase Authentication(익명) + Cloud Firestore 기반.

   동작 개요
   - 기본은 "개인 모드": Firebase를 전혀 불러오지 않고 기존처럼 로컬에서만 동작.
   - "공유 시작": 6자리 코드로 shares/{코드} 문서를 만들고 내 데이터를 올림.
   - "코드로 연결": 상대의 shares/{코드}에 참여, 데이터를 함께 봄.
   - 연결 중에는 로컬 변경 → Firestore push, Firestore 변경 → 로컬 반영(실시간).
   - "공유 종료": 연결 해제 후 개인 데이터(백업)로 복원.
   - 로그인(익명 uid)과 공유 상태는 새로고침/재실행 후에도 유지.

   ※ 사진 원본(IndexedDB Blob)은 용량 때문에 동기화하지 않습니다.
     텍스트·평점·메모·구조 등 기록 데이터만 공유됩니다.
   =========================================================== */
(function (global) {
  "use strict";

  /* -------------------------------------------------------
     1) Firebase 설정 — 본인 프로젝트 값으로 교체하세요.
        (Firebase 콘솔 → 프로젝트 설정 → "내 앱" → 웹 앱 SDK 구성)
     ------------------------------------------------------- */
  var FIREBASE_CONFIG = {
    apiKey: "AIzaSyCpQw1rS9qNaILdYf5t5GgKPgGKuvdhGWw",
    authDomain: "pjm-app-71059.firebaseapp.com",
    projectId: "pjm-app-71059",
    storageBucket: "pjm-app-71059.firebasestorage.app",
    messagingSenderId: "885335572335",
    appId: "1:885335572335:web:d2ef1659db2a741670f29a"
  };

  var SDK_VER = "10.12.2";
  var SDK = [
    "https://www.gstatic.com/firebasejs/" + SDK_VER + "/firebase-app-compat.js",
    "https://www.gstatic.com/firebasejs/" + SDK_VER + "/firebase-auth-compat.js",
    "https://www.gstatic.com/firebasejs/" + SDK_VER + "/firebase-firestore-compat.js"
  ];

  var LS_SHARE = "travel.share.v1";        // { code, role }
  var LS_BACKUP = "travel.regions.backup.v1";

  /* -------------------------------------------------------
     상태
     ------------------------------------------------------- */
  var st = {
    mode: "personal",   // 'personal' | 'sharing'
    code: null,
    role: null,         // 'owner' | 'guest'
    connected: false,   // Firestore 리스너 연결됨
    members: [],
    error: null
  };
  var fb = null;        // { app, auth, db }
  var uid = null;
  var unsub = null;     // onSnapshot 해제 함수
  var pushTimer = null;
  var listeners = [];   // onChange 콜백

  function emit(evt) {
    listeners.forEach(function (cb) { try { cb(getState(), evt); } catch (e) {} });
  }
  function getState() {
    return {
      mode: st.mode, code: st.code, role: st.role,
      connected: st.connected, members: st.members.slice(), error: st.error,
      uid: uid, available: configured()
    };
  }
  function configured() {
    return FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.apiKey.indexOf("YOUR_") !== 0;
  }

  /* -------------------------------------------------------
     Firebase 지연 로딩 + 초기화
     ------------------------------------------------------- */
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = src; s.async = true;
      s.onload = resolve;
      s.onerror = function () { reject(new Error("스크립트 로드 실패: " + src)); };
      document.head.appendChild(s);
    });
  }
  var fbReady = null;
  function ensureFirebase() {
    if (fbReady) return fbReady;
    if (!configured()) {
      return Promise.reject(new Error("NO_CONFIG"));
    }
    fbReady = (function () {
      var p = Promise.resolve();
      SDK.forEach(function (src) { p = p.then(function () { return loadScript(src); }); });
      return p.then(function () {
        var firebase = global.firebase;
        var app = firebase.apps && firebase.apps.length ? firebase.app() : firebase.initializeApp(FIREBASE_CONFIG);
        var auth = firebase.auth();
        var db = firebase.firestore();
        fb = { firebase: firebase, app: app, auth: auth, db: db };
        return new Promise(function (resolve, reject) {
          // 익명 로그인 — 이미 로그인되어 있으면 그대로 사용(영속)
          auth.onAuthStateChanged(function (user) {
            if (user) { uid = user.uid; resolve(); }
          });
          auth.signInAnonymously().catch(reject);
        });
      });
    })();
    return fbReady;
  }

  /* -------------------------------------------------------
     Firestore 헬퍼
     ------------------------------------------------------- */
  function shareRef(code) { return fb.db.collection("shares").doc(String(code)); }

  function gen6() {
    var n = Math.floor(100000 + Math.random() * 900000);
    return String(n);
  }
  function newUniqueCode() {
    // 충돌 확률은 낮지만 안전하게 미존재 코드 탐색
    var tries = 0;
    function attempt() {
      var code = gen6();
      return shareRef(code).get().then(function (snap) {
        if (!snap.exists) return code;
        if (++tries > 8) throw new Error("코드 생성에 실패했어요. 다시 시도해 주세요.");
        return attempt();
      });
    }
    return attempt();
  }

  function attachListener(code) {
    if (unsub) { unsub(); unsub = null; }
    unsub = shareRef(code).onSnapshot(function (snap) {
      if (!snap.exists) {
        // 공유 문서가 사라짐(상대가 정리) → 개인 모드 복귀
        st.error = "공유가 종료되었습니다.";
        endShare(true);
        return;
      }
      var d = snap.data() || {};
      st.members = d.members || [];
      st.connected = true;
      // 내 로컬 쓰기의 에코는 무시(이미 로컬에 있음)
      if (snap.metadata && snap.metadata.hasPendingWrites) { emit("members"); return; }
      if (d.updatedBy && d.updatedBy === uid) { emit("members"); return; }
      // 상대의 변경 → 로컬 반영 후 화면 갱신
      if (d.regions) {
        global.Data.replaceAll(d.regions);
        if (typeof Share.onRemoteData === "function") Share.onRemoteData();
      }
      emit("remote");
    }, function (err) {
      st.error = "동기화 오류: " + (err && err.message || err);
      emit("error");
    });
  }

  function pushNow(list) {
    if (!fb || !st.code || !st.connected && st.mode !== "sharing") return;
    shareRef(st.code).set({
      regions: list,
      updatedBy: uid,
      updatedAt: fb.firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true }).catch(function (e) {
      st.error = "전송 실패: " + (e && e.message || e); emit("error");
    });
  }
  // data.js가 로컬 저장 시 호출 → 공유 중이면 디바운스 push
  function onLocalSave(list) {
    if (st.mode !== "sharing" || !fb) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(function () { pushNow(list); }, 350);
  }

  /* -------------------------------------------------------
     개인 데이터 백업/복원
     ------------------------------------------------------- */
  function backupPersonal() {
    if (localStorage.getItem(LS_BACKUP) == null) {
      localStorage.setItem(LS_BACKUP, JSON.stringify(global.Data.all()));
    }
  }
  function restorePersonal() {
    var raw = localStorage.getItem(LS_BACKUP);
    var list = [];
    if (raw != null) { try { list = JSON.parse(raw) || []; } catch (e) {} }
    global.Data.replaceAll(list);
    localStorage.removeItem(LS_BACKUP);
  }

  function persistShare() {
    localStorage.setItem(LS_SHARE, JSON.stringify({ code: st.code, role: st.role }));
  }
  function clearPersistedShare() { localStorage.removeItem(LS_SHARE); }

  /* -------------------------------------------------------
     공개 동작
     ------------------------------------------------------- */
  function start() {
    st.error = null;
    return ensureFirebase().then(function () {
      backupPersonal();
      return newUniqueCode();
    }).then(function (code) {
      return shareRef(code).set({
        code: code,
        owner: uid,
        members: [uid],
        regions: global.Data.all(),     // 내 현재 기록을 공유 공간에 올림
        updatedBy: uid,
        updatedAt: fb.firebase.firestore.FieldValue.serverTimestamp(),
        createdAt: fb.firebase.firestore.FieldValue.serverTimestamp()
      }).then(function () {
        st.mode = "sharing"; st.code = code; st.role = "owner"; st.connected = true;
        st.members = [uid];
        persistShare();
        attachListener(code);
        emit("started");
        return code;
      });
    });
  }

  function join(code) {
    st.error = null;
    code = String(code || "").trim();
    if (!/^\d{6}$/.test(code)) return Promise.reject(new Error("6자리 숫자 코드를 입력해 주세요."));
    return ensureFirebase().then(function () {
      return shareRef(code).get();
    }).then(function (snap) {
      if (!snap.exists) throw new Error("해당 코드의 공유를 찾을 수 없어요.");
      var d = snap.data() || {};
      var members = d.members || [];
      if (members.indexOf(uid) < 0 && members.length >= 2) {
        throw new Error("이미 두 명이 연결된 공유예요.");
      }
      backupPersonal();
      return shareRef(code).set({
        members: fb.firebase.firestore.FieldValue.arrayUnion(uid)
      }, { merge: true }).then(function () {
        // 공유 데이터를 로컬에 반영(상대가 올린 기록을 함께 봄)
        if (d.regions) global.Data.replaceAll(d.regions);
        st.mode = "sharing"; st.code = code; st.role = "guest"; st.connected = true;
        st.members = members.indexOf(uid) < 0 ? members.concat([uid]) : members;
        persistShare();
        attachListener(code);
        if (typeof Share.onRemoteData === "function") Share.onRemoteData();
        emit("joined");
      });
    });
  }

  // silent=true: 원격 종료 등으로 내부 호출(상대 문서 수정 시도 안 함)
  function endShare(silent) {
    var code = st.code;
    if (unsub) { unsub(); unsub = null; }
    clearTimeout(pushTimer);
    var leave = Promise.resolve();
    if (!silent && fb && code && uid) {
      // 멤버에서 나를 제거(상대에게 떠난 것 알림). 실패해도 무시.
      leave = shareRef(code).set({
        members: fb.firebase.firestore.FieldValue.arrayRemove(uid)
      }, { merge: true }).catch(function () {});
    }
    return leave.then(function () {
      restorePersonal();
      st.mode = "personal"; st.code = null; st.role = null;
      st.connected = false; st.members = [];
      clearPersistedShare();
      if (typeof Share.onRemoteData === "function") Share.onRemoteData();
      emit("ended");
    });
  }

  /* -------------------------------------------------------
     초기화 — 저장된 공유 세션이 있으면 자동 재연결
     ------------------------------------------------------- */
  function init() {
    // 로컬 저장 훅 연결(공유 중일 때만 실제 push)
    global.Data._onSave = onLocalSave;

    var raw = localStorage.getItem(LS_SHARE);
    if (!raw) return;                       // 개인 모드 — Firebase 미로딩
    var saved;
    try { saved = JSON.parse(raw); } catch (e) { clearPersistedShare(); return; }
    if (!saved || !saved.code) { clearPersistedShare(); return; }

    // 즉시 UI는 마지막 로컬 데이터로 동작, 백그라운드에서 재연결
    st.mode = "sharing"; st.code = saved.code; st.role = saved.role || "guest";
    emit("reconnecting");
    ensureFirebase().then(function () {
      attachListener(saved.code);
    }).catch(function (e) {
      st.error = (e && e.message === "NO_CONFIG")
        ? "Firebase 설정이 필요합니다."
        : "재연결 실패: " + (e && e.message || e);
      emit("error");
    });
  }

  var Share = {
    init: init,
    start: start,
    join: join,
    end: function () { return endShare(false); },
    state: getState,
    isConnected: function () { return st.mode === "sharing"; },
    available: configured,
    onChange: function (cb) { if (typeof cb === "function") listeners.push(cb); },
    onRemoteData: null   // app.js가 화면 갱신 함수를 할당
  };
  global.Share = Share;
})(window);
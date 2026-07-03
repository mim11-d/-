# 여행 아카이브 (Travel Archive)

내가 다녀온 지역의 **맛집·카페·관광지·놀거리·사진·후기**를 한 곳에서 기록하고 관리하는 개인 여행 다이어리 웹앱.

순수 **HTML / CSS / JavaScript** 로만 작성되어 빌드 과정 없이 그대로 동작하며, **GitHub Pages**에 바로 배포할 수 있습니다.

## 주요 기능

| 기능 | 설명 |
|------|------|
| **여행 지역 등록** | 방문 지역·날짜·한줄 설명 입력 + **대표 이미지 직접 편집**(확대/축소·드래그로 16:9 영역 지정) |
| **재방문 관리** | 같은 지역을 다시 추가하면 새 카드 대신 기존 카드에 **방문 기록 추가**(중복 방지). 방문 기록 추가/수정/삭제 |
| **장소 기록(사진 통합)** | 한 장소 카드에 종류/이름/평점/후기/**사진 여러 장**을 함께 저장. 카드별 **수정·삭제**, 편집 시 사진 추가/삭제 |
| **숙소 관리(독립 섹션)** | 장소와 분리된 영역에서 숙소 이름/별점/한 줄 평/**사진 여러 장**을 카드로 관리. 카드별 **수정·삭제** |
| **사진 갤러리** | 모든 장소의 사진을 한데 모아 보는 카드형 갤러리, 클릭 시 확대(라이트박스, ←/→ 이동) |
| **지도** | 자체 SVG 한국 지도에 방문 지역을 핀으로 표시, 핀 클릭 시 그곳의 장소 목록 |
| **타임라인** | 연도별로 자동 정리되는 여행 기록 |

## 디자인

Minimal / Modern / Premium / Apple UI / Card Layout. 시스템 폰트, 절제된 색상과 그림자, 미니멀한 인터페이스. PC·모바일 모두 대응(모바일은 하단 탭바). 지역 카드는 컴팩트한 16:9 썸네일 그리드로, 한 화면에 더 많은 지역이 보입니다.

대표 이미지는 자동으로 잘리지 않고, 업로드 시 **직접 영역을 지정하는 편집기**(Instagram/Airbnb 방식의 확대·드래그)를 거쳐 모든 카드가 동일한 16:9 비율로 저장됩니다 — 외부 라이브러리 없이 `<canvas>`로 구현.

## 데이터 저장

- **텍스트 메타데이터** → `localStorage`
- **사진·대표 이미지(Blob)** → `IndexedDB`

모두 **브라우저 안에만** 저장됩니다(서버 없음). 같은 브라우저에서만 보이며, 시크릿 모드/브라우저 데이터 삭제 시 사라집니다. 외부 라이브러리·CDN 의존성이 전혀 없습니다.

## 실행

- 로컬: `index.html` 더블클릭(혹은 임의의 정적 서버로 열기)
- 배포: 이 폴더를 GitHub 저장소에 올린 뒤 **Settings → Pages**에서 브랜치를 선택하면 끝.

## 파일 구조

```
index.html       앱 셸 + 네비게이션 + 라이트박스/모달 + PWA 메타/등록
styles.css       디자인 토큰 및 전체 스타일
manifest.json    PWA 설치 정보(이름·아이콘·standalone)
sw.js            서비스워커(앱 셸 캐시 → 오프라인)
icons/           앱 아이콘(192·512·maskable·apple-touch·favicon)
js/
  cities.js      한국 주요 도시 좌표 + SVG 지도 투영
  db.js          IndexedDB 이미지 저장소
  data.js        지역 메타데이터(localStorage) CRUD + 변경 통지 훅
  share.js       공유(협업) 엔진 — Firebase Auth + Firestore
  app.js         라우터 / 뷰 / 폼 / 지도 / 갤러리 / 라이트박스 / 설정
.nojekyll        GitHub Pages가 js/ 폴더를 그대로 서빙하도록
```

## 앱처럼 설치(PWA)

`manifest.json` + `sw.js`로 **홈 화면 설치 · 오프라인 · 전체화면** 실행을 지원합니다.

- **iPhone(Safari)**: 공유 → "홈 화면에 추가"
- **Android(Chrome)**: 설치 배너 또는 설정 화면의 "앱 설치" 버튼
- 서비스워커는 `http(s)`(또는 `localhost`)에서만 동작합니다. `file://`(파일 더블클릭)에서는 캐시·설치가 비활성화되며, 앱 자체는 그대로 동작합니다.

## 공유(협업) 기능 · Firebase 설정

기본은 **개인 모드**(나만 보는 로컬 기록)입니다. 설정 화면에서 **공유를 시작**하면 6자리 코드로 다른 사람과 기록을 **실시간으로 함께 작성·수정**할 수 있습니다. 사용하려면 무료 Firebase 프로젝트가 필요합니다.

1. [Firebase 콘솔](https://console.firebase.google.com)에서 프로젝트 생성 → **웹 앱(</>)** 추가 → SDK 구성값 복사
2. `js/share.js` 상단 `FIREBASE_CONFIG`에 붙여넣기
3. **Authentication → 로그인 방법 → 익명(Anonymous)** 사용 설정
4. **Cloud Firestore** 생성 후 보안 규칙을 아래로 설정(로그인한 사용자가 자신이 속한 공유만 읽고 쓰도록):

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /shares/{code} {
      // 로그인(익명 포함) 사용자만, 멤버이거나 신규/참여 시 접근 허용
      allow read: if request.auth != null;
      allow create: if request.auth != null
        && request.resource.data.members.hasOnly([request.auth.uid]);
      allow update: if request.auth != null
        && (request.auth.uid in resource.data.members
            || request.auth.uid in request.resource.data.members);
      allow delete: if false;
    }
  }
}
```

### 동작 방식 / 한계

- **익명 인증**으로 로그인 정보가 기기에 영속 저장되어, 앱을 껐다 켜도 **로그인·공유 상태가 유지**됩니다.
- 전체 기록(`localStorage`)을 `shares/{코드}` 문서에 미러링합니다. 양쪽 변경은 **마지막 저장 우선(last-write-wins)** 으로 실시간 반영됩니다(2인 캐주얼 협업 기준).
- **공유 시작 시 개인 데이터를 백업**하고, **공유 종료 시 복원**합니다. 함께 작성한 내용은 공유 공간(`shares/{코드}`)에 남아 같은 코드로 다시 연결하면 볼 수 있습니다.
- **사진 원본(Blob)은 동기화하지 않습니다**(용량·비용). 글·평점·메모·구조 등 텍스트 기록만 공유되며, 상대 기기에 없는 사진은 빈 상태로 표시됩니다.
- Firebase 설정이 없으면 공유 메뉴에 안내만 표시되고, **개인 모드 앱은 전과 동일하게** 동작합니다.

## 지도 도시 추가/확장

지도 핀은 `js/cities.js`의 `CITIES`(도시→위경도)와 `REGION_OF`(도시→권역) 표를 기준으로 찍힙니다. 새 도시를 추가하려면 두 표에 한 줄씩 넣으면 됩니다. 목록에 없는 지역명으로도 기록은 저장되며(목록·타임라인·갤러리에 표시), 좌표가 있는 지역만 지도에 핀으로 나타납니다.

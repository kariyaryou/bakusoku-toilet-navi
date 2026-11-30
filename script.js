
// ==============================
// Firebaseを読み込む
// ==============================

import { initializeApp } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-app.js";

import {
    getFirestore,
    collection,
    addDoc,
    getDocs
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";


// ==============================
// Firebaseの設定
// ==============================

const firebaseConfig = {
    apiKey: "AIzaSyBk1BBUSi1bXEAifzwUzEdIZYhLQxjEL60",
    authDomain: "bakusoku-toilet-navi.firebaseapp.com",
    projectId: "bakusoku-toilet-navi",
    storageBucket: "bakusoku-toilet-navi.firebasestorage.app",
    messagingSenderId: "599765814060",
    appId: "1:599765814060:web:f6716d7d5cd518269a3a89"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

console.log("Firebaseに接続しました！");


// ==============================
// 清潔度の平均評価を表示
// ==============================

async function loadAverageRating() {
    try {
        const facilityId = getFacilityId(nearestFacility);

        if (!facilityId) return;

        const querySnapshot = await getDocs(
            collection(db, "ratings")
        );

        let total = 0;
        let count = 0;

        querySnapshot.forEach((doc) => {
            const data = doc.data();

            if (
                data.facilityId === facilityId &&
                typeof data.value === "number"
            ) {
                total += data.value;
                count++;
            }
        });

        const averageRatingElement =
            document.getElementById("average-rating");

        if (!averageRatingElement) return;

        if (count > 0) {
            const average = total / count;
            averageRatingElement.textContent =
                `★ ${average.toFixed(1)} / 5`;
        } else {
            averageRatingElement.textContent =
                "まだ評価がありません";
        }

    } catch (error) {
        console.error("評価の読み込みに失敗しました:", error);
    }
}


/* ==========================================================
   🚻 爆速トイレナビ
   IBS緊急回避システム
   GPS・周辺施設検索・徒歩ルート案内
   ========================================================== */


// ==============================
// 1. 地図設定
// ==============================

const map = L.map("map").setView(
    [35.1796, 136.9066],
    16
);

L.tileLayer(
    "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    {
        attribution: "© OpenStreetMap contributors"
    }
).addTo(map);


// ==============================
// 2. 状態を保存する変数
// ==============================

let currentMarker = null;
let toiletMarker = null;
let routeLine = null;

let nearestFacility = null;

// 徒歩ルートの検索結果
let routeResults = [];

// 現在案内している施設の番号
let currentRouteIndex = -1;

// 現在表示している徒歩ルート
let activeRouteData = null;

let isSwitchingFacility = false;

// 残りの施設を検索中かどうか
let isBulkRouteSearching = false;

let nextFacilityButton = null;
let previousFacilityButton = null;

let hasSearched = false;
let hasMovedToDestination = false;

let latestPosition = null;

let routeRequestInProgress = false;
let lastRouteRequestTime = 0;
let lastRouteStart = null;

// ルートの再取得間隔
const ROUTE_UPDATE_INTERVAL = 15000;

// 現在地が前回の取得位置からこの距離以上動いたら再取得
const ROUTE_UPDATE_DISTANCE = 25;

// 徒歩速度（メートル/分）
const WALKING_SPEED = 80;

// 残りの施設を検索するときの待ち時間
const ROUTE_SEARCH_INTERVAL = 2500;


// ==============================
// 3. HTML要素を取得
// ==============================

const arrowElement =
    document.getElementById("direction-arrow");

const distanceElement =
    document.querySelector(".distance-text");

const alertBadge =
    document.querySelector(".alert-badge");

const arrivalElement =
    document.getElementById("arrival-time");

const targetPlace =
    document.querySelector(".target-place");

const stars =
    document.querySelectorAll(".star-input");


// 案内文を表示する要素
let guidanceElement =
    document.getElementById("route-guidance");

if (!guidanceElement) {
    const mapContainer = document.getElementById("map");

    if (mapContainer) {
        guidanceElement = document.createElement("div");
        guidanceElement.id = "route-guidance";

        guidanceElement.style.cssText = `
            position: absolute;
            z-index: 1000;
            top: 12px;
            left: 50%;
            transform: translateX(-50%);
            width: calc(100% - 32px);
            max-width: 360px;
            box-sizing: border-box;
            padding: 12px 16px;
            border-radius: 12px;
            background: #ffffff;
            color: #183b4e;
            box-shadow: 0 3px 12px rgba(0,0,0,0.18);
            font-size: 15px;
            line-height: 1.6;
            pointer-events: none;
        `;

        mapContainer.appendChild(guidanceElement);
    }
}


// ==============================
// 次へ・戻るボタンを作成
// ==============================

const mapContainerForButton = document.getElementById("map");

if (mapContainerForButton) {

    previousFacilityButton = document.createElement("button");
    previousFacilityButton.type = "button";
    previousFacilityButton.textContent = "前の施設へ戻る";

    previousFacilityButton.style.cssText = `
        position: absolute;
        z-index: 1000;
        left: 12px;
        bottom: 18px;
        padding: 13px 14px;
        border: none;
        border-radius: 999px;
        background: #607d8b;
        color: #ffffff;
        font-size: 13px;
        font-weight: bold;
        box-shadow: 0 3px 12px rgba(0,0,0,0.22);
        cursor: pointer;
        white-space: nowrap;
        display: none;
    `;

    previousFacilityButton.addEventListener(
        "click",
        goToPreviousFacility
    );

    mapContainerForButton.appendChild(previousFacilityButton);


    nextFacilityButton = document.createElement("button");
    nextFacilityButton.type = "button";
    nextFacilityButton.textContent = "次の施設へ";

    nextFacilityButton.style.cssText = `
        position: absolute;
        z-index: 1000;
        right: 12px;
        bottom: 18px;
        padding: 13px 14px;
        border: none;
        border-radius: 999px;
        background: #183b4e;
        color: #ffffff;
        font-size: 13px;
        font-weight: bold;
        box-shadow: 0 3px 12px rgba(0,0,0,0.22);
        cursor: pointer;
        white-space: nowrap;
        display: none;
    `;

    nextFacilityButton.addEventListener(
        "click",
        goToNextFacility
    );

    mapContainerForButton.appendChild(nextFacilityButton);
}


// ==============================
// 4. 表示を安全に更新する関数
// ==============================

function setStatus(message, color = "#2563eb") {
    if (alertBadge) {
        alertBadge.textContent = message;
        alertBadge.style.backgroundColor = color;
    }
}

function setGuidance(message) {
    if (guidanceElement) {
        guidanceElement.textContent = message;
    }
}


// ==============================
// 5. GPSを開始
// ==============================

if ("geolocation" in navigator) {
    navigator.geolocation.watchPosition(
        successGPS,
        errorGPS,
        {
            enableHighAccuracy: true,
            maximumAge: 3000,
            timeout: 15000
        }
    );
} else {
    setStatus("❌ この端末はGPSに対応していません", "#ef4444");
}


// ==============================
// 6. GPS取得成功
// ==============================

async function successGPS(position) {

    const userLat = position.coords.latitude;
    const userLng = position.coords.longitude;

    latestPosition = {
        lat: userLat,
        lng: userLng
    };

    console.log("現在地:", userLat, userLng);
    console.log("GPS精度:", position.coords.accuracy, "m");

    if (currentMarker) {
        currentMarker.setLatLng([userLat, userLng]);
    } else {
        currentMarker = L.marker([userLat, userLng])
            .addTo(map)
            .bindPopup("📍 現在地");
    }

    if (!nearestFacility) {
        if (!hasSearched) {
            map.setView([userLat, userLng], 18);
            hasSearched = true;

            await searchNearbyToilets(userLat, userLng);
        }

        return;
    }

    updateNavigation(userLat, userLng);

    // 残りの施設を検索中はルートを再取得しない
    if (!isSwitchingFacility && !isBulkRouteSearching) {
        requestRouteIfNeeded(userLat, userLng);
    }
}


// ==============================
// 7. 周辺施設を検索
// ==============================

async function searchNearbyToilets(userLat, userLng) {

    setStatus("🔎 周辺施設を検索中...", "#f59e0b");
    setGuidance("近くの施設を探しています...");

    try {

        const url =
            `/api/toilets?lat=${encodeURIComponent(userLat)}` +
            `&lng=${encodeURIComponent(userLng)}`;

        const response = await fetch(url);

        console.log("施設APIステータス:", response.status);

        const data = await response.json();

        console.log("施設検索結果:", data);

        if (!response.ok || !data.success) {
            throw new Error(data.error || `APIエラー: ${response.status}`);
        }

        if (!Array.isArray(data.facilities) || data.facilities.length === 0) {
            setStatus("⚠️ 周辺施設が見つかりません", "#f59e0b");
            setGuidance("周辺に案内できる施設が見つかりませんでした。");
            hasSearched = false;
            return;
        }

        // 有効な座標を持つ施設だけを候補にする
        const validFacilities = data.facilities
            .filter((facility) => {
                return (
                    Number.isFinite(Number(facility.lat)) &&
                    Number.isFinite(Number(facility.lng)) &&
                    Number(facility.lat) >= -90 &&
                    Number(facility.lat) <= 90 &&
                    Number(facility.lng) >= -180 &&
                    Number(facility.lng) <= 180
                );
            })
            .map(facility => ({
                ...facility,
                lat: Number(facility.lat),
                lng: Number(facility.lng)
            }));

        if (validFacilities.length === 0) {
            setStatus("⚠️ 有効な施設情報がありません", "#f59e0b");
            setGuidance("有効な施設情報が見つかりませんでした。");
            hasSearched = false;
            return;
        }

        console.log("徒歩ルート検索対象:", validFacilities.length, "件");

        // 直線距離が近い順に並べる
        validFacilities.sort((a, b) => {

            const distanceA = calculateDistance(
                userLat,
                userLng,
                a.lat,
                a.lng
            );

            const distanceB = calculateDistance(
                userLat,
                userLng,
                b.lat,
                b.lng
            );

            return distanceA - distanceB;
        });


        // --------------------------------
        // まず一番近い施設を選択
        // --------------------------------

        nearestFacility = validFacilities[0];

        currentRouteIndex = -1;
        routeResults = [];
        activeRouteData = null;

        isBulkRouteSearching = true;

        updateFacilityButtons();

        console.log("最初に案内する施設:", nearestFacility);

        // 先に施設のマーカーを表示
        showNearestFacility(
            userLat,
            userLng,
            nearestFacility,
            null,
            false
        );

        loadAverageRating();

        setStatus(
            `🟢 ${nearestFacility.name || "施設"}のルートを検索中`,
            "#2563eb"
        );

        setGuidance(
            "最も近い施設の徒歩ルートを取得しています..."
        );


        // --------------------------------
        // 最初の施設の徒歩ルートを最優先で取得
        // --------------------------------

        let firstRouteResult = null;

        try {

            const firstRoute = await fetchWalkingRouteData(
                userLat,
                userLng,
                nearestFacility
            );

            firstRouteResult = {
                facility: nearestFacility,
                route: firstRoute
            };

            // 最初の施設のルートを保存
            routeResults = [firstRouteResult];
            currentRouteIndex = 0;
            activeRouteData = firstRoute;

            console.log(
                "最初の徒歩ルート取得成功:",
                nearestFacility.name,
                Math.round(firstRoute.distance),
                "m"
            );

            // 最初の徒歩ルートをすぐに表示
            displayWalkingRoute(firstRoute);

            setStatus(
                `🟢 ${nearestFacility.name || "施設"}を案内中`,
                "#2563eb"
            );

            setGuidance(
                "最寄りの施設への徒歩ルートを表示しました。ほかの施設も検索しています..."
            );

        } catch (error) {

            console.error(
                "最初の施設の徒歩ルート取得失敗:",
                error
            );

            setGuidance(
                "最寄りの施設の徒歩ルートを取得できませんでした。ほかの施設を検索しています..."
            );
        }


        // --------------------------------
        // 最初のルート表示後に残りを検索
        // --------------------------------

        const remainingFacilities = validFacilities.slice(1);

        console.log(
            "残りの施設の検索を開始:",
            remainingFacilities.length,
            "件"
        );

        const remainingResults = await getRoutesForFacilities(
            userLat,
            userLng,
            remainingFacilities
        );


        // --------------------------------
        // すべての検索が終了
        // --------------------------------

        if (firstRouteResult) {

            // 最初の施設はそのまま先頭に残す
            // 残りの施設は徒歩距離が短い順に並べる

            remainingResults.sort(
                (a, b) => a.route.distance - b.route.distance
            );

            routeResults = [
                firstRouteResult,
                ...remainingResults
            ];

            // 最初に案内した施設から勝手に切り替えない
            currentRouteIndex = 0;
            nearestFacility = firstRouteResult.facility;
            activeRouteData = firstRouteResult.route;

        } else if (remainingResults.length > 0) {

            // 最初の施設のルート取得に失敗した場合
            // 取得できた施設の中で徒歩距離が最も短い施設を案内する

            remainingResults.sort(
                (a, b) => a.route.distance - b.route.distance
            );

            routeResults = remainingResults;

            currentRouteIndex = 0;
            nearestFacility = routeResults[0].facility;
            activeRouteData = routeResults[0].route;

            const currentPosition = latestPosition || {
                lat: userLat,
                lng: userLng
            };

            showNearestFacility(
                currentPosition.lat,
                currentPosition.lng,
                nearestFacility,
                activeRouteData
            );

            loadAverageRating();

        } else {

            // どの施設も徒歩ルートを取得できなかった場合
            routeResults = [];
            currentRouteIndex = -1;
            activeRouteData = null;

            isBulkRouteSearching = false;

            updateFacilityButtons();

            setStatus(
                "⚠️ 徒歩ルートを取得できません",
                "#f59e0b"
            );

            setGuidance(
                "施設は表示されていますが、徒歩ルートを取得できませんでした。"
            );

            return;
        }


        // --------------------------------
        // 検索終了後にボタンを表示
        // --------------------------------

        isBulkRouteSearching = false;

        updateFacilityButtons();

        console.log(
            "すべての徒歩ルート検索が終了しました:",
            routeResults.length,
            "件"
        );

        console.log("施設一覧:", routeResults);

        if (firstRouteResult) {

            setStatus(
                `🟢 ${nearestFacility.name || "施設"}を案内中`,
                "#2563eb"
            );

            setGuidance(
                `最寄りの施設を案内中です。検索完了：全${routeResults.length}件。次の施設へ進めます。`
            );

        } else {

            setStatus(
                `🟢 ${nearestFacility.name || "施設"}を案内中`,
                "#2563eb"
            );

            setGuidance(
                `徒歩ルートを取得できた施設は${routeResults.length}件です。次の施設へ進めます。`
            );
        }

    } catch (error) {

        isBulkRouteSearching = false;

        console.error("周辺施設検索エラー:", error);

        setStatus(
            "❌ 周辺施設の検索に失敗しました",
            "#ef4444"
        );

        setGuidance(
            "施設を検索できませんでした。通信状況を確認してください。"
        );

        hasSearched = false;

        updateFacilityButtons();
    }
}


// ==============================
// 8. 目的地を地図に表示
// ==============================

function showNearestFacility(
    userLat,
    userLng,
    facility,
    routeData = null,
    fetchRouteIfMissing = true
) {

    if (toiletMarker) {
        map.removeLayer(toiletMarker);
    }

    toiletMarker = L.marker([
        facility.lat,
        facility.lng
    ], {
        icon: L.divIcon({
            html: '<span style="font-size: 40px;">🚻</span>',
            className: "toilet-marker",
            iconSize: [50, 50],
            iconAnchor: [20, 20]
        })
    })
        .addTo(map)
        .bindPopup(
            `📍 ${escapeHTML(facility.name || "周辺施設")}`
        );

    const bounds = L.latLngBounds(
        [userLat, userLng],
        [facility.lat, facility.lng]
    );

    map.fitBounds(bounds, {
        padding: [50, 50],
        maxZoom: 18
    });

    hasMovedToDestination = true;

    if (routeData) {
        activeRouteData = routeData;
        displayWalkingRoute(routeData);
    } else {
        activeRouteData = null;

        if (routeLine) {
            map.removeLayer(routeLine);
            routeLine = null;
        }

        updateNavigation(userLat, userLng);

        if (fetchRouteIfMissing) {
            requestRouteIfNeeded(userLat, userLng, true);
        }
    }
}


// ==============================
// 9. 次へ・前へ施設を切り替える
// ==============================

async function goToNextFacility() {

    if (isSwitchingFacility || isBulkRouteSearching) return;

    const nextIndex = currentRouteIndex + 1;

    if (nextIndex >= routeResults.length) {
        finishFacilityGuidance();
        return;
    }

    await changeFacility(nextIndex);
}


async function goToPreviousFacility() {

    if (isSwitchingFacility || isBulkRouteSearching) return;

    const previousIndex = currentRouteIndex - 1;

    if (previousIndex < 0) return;

    await changeFacility(previousIndex);
}


async function changeFacility(index) {

    if (
        index < 0 ||
        index >= routeResults.length ||
        isSwitchingFacility ||
        isBulkRouteSearching
    ) {
        return;
    }

    if (!latestPosition) {
        setGuidance(
            "現在地を取得できていません。GPSを確認してください。"
        );
        return;
    }

    isSwitchingFacility = true;
    updateFacilityButtons();

    try {

        const selectedResult = routeResults[index];

        currentRouteIndex = index;
        nearestFacility = selectedResult.facility;
        activeRouteData = selectedResult.route;

        if (routeLine) {
            map.removeLayer(routeLine);
            routeLine = null;
        }

        lastRouteStart = null;
        lastRouteRequestTime = Date.now();

        console.log("切り替え先の施設:", nearestFacility);

        loadAverageRating();

        showNearestFacility(
            latestPosition.lat,
            latestPosition.lng,
            nearestFacility,
            selectedResult.route
        );

        setStatus(
            `🟢 ${nearestFacility.name || "施設"}を案内中`,
            "#2563eb"
        );

        setGuidance(
            `${index + 1}番目の施設を案内しています。青い線に沿って進んでください。`
        );

    } catch (error) {

        console.error("施設の切り替えに失敗:", error);

        setStatus(
            "❌ 施設を切り替えられませんでした",
            "#ef4444"
        );

    } finally {

        isSwitchingFacility = false;
        updateFacilityButtons();
    }
}


// ==============================
// 10. ボタンの表示を更新
// ==============================

function updateFacilityButtons() {

    if (!nextFacilityButton || !previousFacilityButton) {
        return;
    }

    // 検索中はボタンを表示しない
    if (isBulkRouteSearching) {

        nextFacilityButton.style.display = "none";
        previousFacilityButton.style.display = "none";

        return;
    }

    const hasPrevious = currentRouteIndex > 0;

    const hasNext =
        currentRouteIndex >= 0 &&
        currentRouteIndex < routeResults.length - 1;

    previousFacilityButton.style.display =
        hasPrevious ? "block" : "none";

    previousFacilityButton.disabled =
        isSwitchingFacility || !hasPrevious;

    previousFacilityButton.style.opacity =
        previousFacilityButton.disabled ? "0.5" : "1";

    previousFacilityButton.textContent =
        isSwitchingFacility ? "切り替え中..." : "前の施設へ戻る";

    nextFacilityButton.style.display =
        hasNext ? "block" : "none";

    nextFacilityButton.disabled =
        isSwitchingFacility || !hasNext;

    nextFacilityButton.style.opacity =
        nextFacilityButton.disabled ? "0.5" : "1";

    nextFacilityButton.textContent =
        isSwitchingFacility ? "切り替え中..." : "次の施設へ";
}


// ==============================
// 11. すべての候補を案内し終えたとき
// ==============================

function finishFacilityGuidance() {

    setStatus("案内終了", "#16a34a");

    setGuidance(
        "周辺の候補施設をすべて案内しました。前の施設に戻ることもできます。"
    );

    updateFacilityButtons();
}


// ==============================
// 12. 徒歩ルート取得の必要性を確認
// ==============================

function requestRouteIfNeeded(userLat, userLng, force = false) {

    if (
        !nearestFacility ||
        routeRequestInProgress ||
        isBulkRouteSearching ||
        isSwitchingFacility
    ) {
        return;
    }

    const now = Date.now();

    if (
        !force &&
        now - lastRouteRequestTime < ROUTE_UPDATE_INTERVAL
    ) {
        return;
    }

    if (!force && lastRouteStart) {

        const movedDistance = calculateDistance(
            lastRouteStart.lat,
            lastRouteStart.lng,
            userLat,
            userLng
        );

        if (movedDistance < ROUTE_UPDATE_DISTANCE) {
            return;
        }
    }

    getWalkingRoute(userLat, userLng);
}


// ==============================
// 13. 徒歩ルートを取得
// ==============================

async function fetchWalkingRouteData(
    userLat,
    userLng,
    facility
) {

    const params = new URLSearchParams({
        startLat: String(userLat),
        startLng: String(userLng),
        endLat: String(facility.lat),
        endLng: String(facility.lng)
    });

    const response = await fetch(
        `/api/route?${params.toString()}`
    );

    const responseText = await response.text();

    let data;

    try {
        data = JSON.parse(responseText);
    } catch (error) {
        console.error("APIから返された内容:", responseText);

        throw new Error(
            `APIがJSON以外を返しました。ステータス: ${response.status}`
        );
    }

    if (!response.ok || !data.success) {

        console.error("徒歩ルートAPIの詳細:", data);

        throw new Error(
            data.detail || data.error || `ルートAPIエラー: ${response.status}`
        );
    }

    if (
        !Number.isFinite(Number(data.distance)) ||
        !Number.isFinite(Number(data.duration)) ||
        !Array.isArray(data.coordinates) ||
        data.coordinates.length < 2
    ) {
        throw new Error("徒歩ルートのデータが正しくありません");
    }

    const coordinates = data.coordinates
        .filter(point => (
            Array.isArray(point) &&
            point.length >= 2 &&
            Number.isFinite(Number(point[0])) &&
            Number.isFinite(Number(point[1])) &&
            Math.abs(Number(point[0])) <= 90 &&
            Math.abs(Number(point[1])) <= 180
        ))
        .map(point => [
            Number(point[0]),
            Number(point[1])
        ]);

    if (coordinates.length < 2) {
        throw new Error("表示できるルート座標がありません");
    }

    return {
        ...data,
        distance: Number(data.distance),
        duration: Number(data.duration),
        coordinates
    };
}


// ==============================
// 14. 残りの施設の徒歩ルートを取得
// 1件ずつ間隔を空けて取得する
// ==============================

async function getRoutesForFacilities(
    userLat,
    userLng,
    facilities
) {

    const results = [];

    for (let i = 0; i < facilities.length; i++) {

        const item = facilities[i];

        const facility = {
            ...item,
            lat: Number(item.lat),
            lng: Number(item.lng)
        };

        console.log(
            `残りの徒歩ルート取得中: ${i + 1}/${facilities.length}件`,
            facility.name
        );

        try {

            const route = await fetchWalkingRouteData(
                userLat,
                userLng,
                facility
            );

            console.log(
                "徒歩ルート取得成功:",
                facility.name,
                Math.round(route.distance),
                "m"
            );

            results.push({
                facility: facility,
                route: route
            });

        } catch (error) {

            console.warn(
                "この施設の徒歩ルートを取得できませんでした:",
                facility.name,
                error
            );
        }

        // 次の施設を検索する前に少し待つ
        if (i < facilities.length - 1) {

            console.log(
                `${ROUTE_SEARCH_INTERVAL / 1000}秒待って次の施設を検索します`
            );

            await new Promise(resolve =>
                setTimeout(resolve, ROUTE_SEARCH_INTERVAL)
            );
        }
    }

    // 徒歩距離が短い順に並べる
    results.sort(
        (a, b) => a.route.distance - b.route.distance
    );

    return results;
}


// ==============================
// 15. 取得した徒歩ルートを地図と画面に反映
// ==============================

function displayWalkingRoute(data) {

    if (routeLine) {
        map.removeLayer(routeLine);
    }

    activeRouteData = data;

    routeLine = L.polyline(data.coordinates, {
        color: "#1677ff",
        weight: 6,
        opacity: 0.85,
        lineCap: "round",
        lineJoin: "round"
    }).addTo(map);

    if (distanceElement) {
        distanceElement.innerHTML =
            `徒歩ルート ${Math.round(data.distance)} <span>m</span>`;
    }

    if (arrivalElement) {
        const minutes = Math.max(
            1,
            Math.ceil(data.duration / 60)
        );

        arrivalElement.textContent = `徒歩 約${minutes}分`;
    }

    const instructions = Array.isArray(data.instructions)
        ? data.instructions
        : [];

    if (instructions.length > 0) {

        const firstInstruction = instructions[0];

        const instructionText =
            firstInstruction.text ||
            firstInstruction.instruction ||
            "ルートに沿って進んでください";

        const stepDistance = Number(firstInstruction.distance);

        const distanceText = Number.isFinite(stepDistance)
            ? `（約${Math.round(stepDistance)}m）`
            : "";

        setGuidance(`${instructionText}${distanceText}`);

    } else {

        setGuidance("青い線に沿って進んでください");
    }

    console.log("徒歩ルートを地図に表示しました:", data);
}


// ==============================
// 16. 現在案内中の施設のルートを更新
// ==============================

async function getWalkingRoute(userLat, userLng) {

    if (
        !nearestFacility ||
        routeRequestInProgress ||
        isBulkRouteSearching ||
        isSwitchingFacility
    ) {
        return;
    }

    routeRequestInProgress = true;
    lastRouteRequestTime = Date.now();

    lastRouteStart = {
        lat: userLat,
        lng: userLng
    };

    try {

        const data = await fetchWalkingRouteData(
            userLat,
            userLng,
            nearestFacility
        );

        displayWalkingRoute(data);

    } catch (error) {

        console.warn(
            "徒歩ルートを取得できません。直線案内に切り替えます。",
            error
        );

        activeRouteData = null;

        updateNavigation(userLat, userLng);

        setGuidance(
            "徒歩ルートを取得できません。矢印と距離を参考にしてください。"
        );

    } finally {

        routeRequestInProgress = false;
    }
}


// ==============================
// 17. ナビゲーション表示を更新
// ==============================

function updateNavigation(userLat, userLng) {

    if (!nearestFacility) return;

    const distance = calculateDistance(
        userLat,
        userLng,
        nearestFacility.lat,
        nearestFacility.lng
    );

    nearestFacility.distance = distance;

    // 徒歩ルートが表示されていない場合だけ直線距離を表示
    if (!activeRouteData) {

        if (distanceElement) {
            distanceElement.innerHTML =
                ` ${Math.round(distance)} <span>m</span>`;
        }

        const minutes = Math.max(
            1,
            Math.ceil(distance / WALKING_SPEED)
        );

        if (arrivalElement) {
            arrivalElement.textContent = `徒歩 約${minutes}分`;
        }
    }

    if (targetPlace) {
        targetPlace.textContent =
            `📍 ${nearestFacility.name || "周辺施設"}`;
    }

    if (distance < 10) {

        setStatus("🎉 目的地に到着しました", "#16a34a");

    } else if (distance < 50) {

        setStatus("🚻 まもなく到着します", "#22c55e");

    } else {

        setStatus(
            `🟢 ${nearestFacility.name || "施設"}を案内中`,
            "#2563eb"
        );
    }

    const bearing = calculateBearing(
        userLat,
        userLng,
        nearestFacility.lat,
        nearestFacility.lng
    );

    setArrowByBearing(bearing);
}


// ==============================
// 18. 2地点間の距離（メートル）
// ==============================

function calculateDistance(lat1, lng1, lat2, lng2) {

    const R = 6371000;

    const toRadians = (degrees) => degrees * Math.PI / 180;

    const dLat = toRadians(lat2 - lat1);
    const dLng = toRadians(lng2 - lng1);

    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRadians(lat1)) *
        Math.cos(toRadians(lat2)) *
        Math.sin(dLng / 2) ** 2;

    return R * 2 * Math.atan2(
        Math.sqrt(a),
        Math.sqrt(1 - a)
    );
}


// ==============================
// 19. 目的地の方角を計算
// ==============================

function calculateBearing(lat1, lng1, lat2, lng2) {

    const toRadians = (degrees) => degrees * Math.PI / 180;

    const lat1Rad = toRadians(lat1);
    const lat2Rad = toRadians(lat2);
    const dLng = toRadians(lng2 - lng1);

    const y = Math.sin(dLng) * Math.cos(lat2Rad);

    const x =
        Math.cos(lat1Rad) * Math.sin(lat2Rad) -
        Math.sin(lat1Rad) * Math.cos(lat2Rad) * Math.cos(dLng);

    return (
        Math.atan2(y, x) * 180 / Math.PI + 360
    ) % 360;
}


// ==============================
// 20. 方向矢印を変更
// ==============================

function setArrowByBearing(bearing) {

    if (!arrowElement) return;

    if (bearing >= 337.5 || bearing < 22.5) {
        arrowElement.textContent = "⬆";
    } else if (bearing < 67.5) {
        arrowElement.textContent = "↗";
    } else if (bearing < 112.5) {
        arrowElement.textContent = "➡";
    } else if (bearing < 157.5) {
        arrowElement.textContent = "↘";
    } else if (bearing < 202.5) {
        arrowElement.textContent = "⬇";
    } else if (bearing < 247.5) {
        arrowElement.textContent = "↙";
    } else if (bearing < 292.5) {
        arrowElement.textContent = "⬅";
    } else {
        arrowElement.textContent = "↖";
    }
}


// ==============================
// 21. GPSエラー処理
// ==============================

function errorGPS(error) {

    console.error("GPSエラー:", error);

    let message = "⚠️ GPSを取得できません";

    if (error.code === 1) {
        message = "⚠️ 位置情報の使用を許可してください";
    } else if (error.code === 2) {
        message = "⚠️ 現在地を確認できません";
    } else if (error.code === 3) {
        message = "⚠️ GPS取得がタイムアウトしました";
    }

    setStatus(message, "#f59e0b");

    if (arrivalElement) {
        arrivalElement.textContent = "位置情報待機中";
    }
}


// ==============================
// 22. 星評価機能
// ==============================

stars.forEach((star) => {

    star.addEventListener("click", async () => {

        const value = Number(star.dataset.value);

        stars.forEach((item) => {

            const starValue = Number(item.dataset.value);

            if (starValue <= value) {
                item.textContent = "★";
                item.classList.add("active");
            } else {
                item.textContent = "☆";
                item.classList.remove("active");
            }
        });

        try {

            const facilityId = getFacilityId(nearestFacility);

            if (!facilityId) {
                alert("評価する施設が選択されていません。");
                return;
            }

            await addDoc(collection(db, "ratings"), {
                facilityId: facilityId,
                value: value,
                createdAt: new Date()
            });

            alert(`星${value}個の評価を保存しました！`);

        } catch (error) {

            console.error("評価の保存に失敗しました:", error);

            alert("評価の保存に失敗しました。");
        }
    });
});


// ==============================
// 23. 施設ごとのIDを作成
// ==============================

function getFacilityId(facility) {

    if (!facility) return null;

    if (facility.id) {
        return String(facility.id);
    }

    return `${facility.name}_${facility.lat}_${facility.lng}`;
}


// ==============================
// 24. 施設名をHTMLとして扱わないための処理
// ==============================

function escapeHTML(value) {

    return String(value).replace(/[&<>"']/g, (character) => {

        const replacements = {
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        };

        return replacements[character];
    });
}


// ==============================
// ページを開いたら平均を読み込む
// ==============================

loadAverageRating();

        if (!Array.isArray(data.facilities) || data.facilities.length === 0) {
            setStatus("⚠️ 周辺施設が見つかりません", "#f59e0b");
            setGuidance("周辺に案内できる施設が見つかりませんでした。");
            return;
        }

        // 有効な座標を持つ施設だけを候補にする
        const validFacilities = data.facilities.filter((facility) => {
            return (
                Number.isFinite(Number(facility.lat)) &&
                Number.isFinite(Number(facility.lng)) &&
                Number(facility.lat) >= -90 &&
                Number(facility.lat) <= 90 &&
                Number(facility.lng) >= -180 &&
                Number(facility.lng) <= 180
            );
        });

        if (validFacilities.length === 0) {
            setStatus("⚠️ 有効な施設情報がありません", "#f59e0b");
            return;
        }

        // 施設ごとの実際の徒歩ルートを取得して距離を比較
        setStatus("🚶 徒歩ルートを比較中...", "#f59e0b");
        setGuidance("候補施設までの徒歩ルートを調べています...");

        const routeResults = await getRoutesForFacilities(
            userLat,
            userLng,
            validFacilities
        );

        if (routeResults.length === 0) {
            setStatus("⚠️ 徒歩ルートを取得できません", "#f59e0b");
            setGuidance("候補施設までの徒歩ルートを取得できませんでした。少し時間をおいて再度お試しください。");
            hasSearched = false;
            return;
        }

        // 徒歩距離が短い順に並べる
        routeResults.sort((a, b) => a.route.distance - b.route.distance);

        const firstResult = routeResults.shift();
        nearestFacility = firstResult.facility;
        remainingFacilities = routeResults.map(item => item.facility);

        console.log("徒歩距離で選択した施設:", nearestFacility);
        console.log("残りの候補施設:", remainingFacilities);

        updateNextFacilityButton();
        loadAverageRating();

        showNearestFacility(
            userLat,
            userLng,
            nearestFacility,
            firstResult.route
        );

    } catch (error) {
        console.error("周辺施設検索エラー:", error);

        setStatus(
            "❌ 周辺施設の検索に失敗しました",
            "#ef4444"
        );

        setGuidance(
            "施設を検索できませんでした。通信状況を確認してください。"
        );

        // 失敗時は次のGPS更新で再検索できるようにする
        hasSearched = false;
    }
}

// ==============================
// 8. 目的地を地図に表示
// ==============================

function showNearestFacility(userLat, userLng, facility, routeData = null) {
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

    updateNavigation(userLat, userLng);

    // 比較時に取得済みのルートがあれば再利用する
    if (routeData) {
        displayWalkingRoute(routeData);
    } else {
        requestRouteIfNeeded(userLat, userLng, true);
    }
}

// ==============================
// 9. 次の施設へ切り替える
// ==============================

async function goToNextFacility() {
    if (isSwitchingFacility || !nearestFacility) {
        return;
    }

    if (remainingFacilities.length === 0) {
        finishFacilityGuidance();
        return;
    }

    if (!latestPosition) {
        setGuidance("現在地を取得できていません。GPSを確認してください。");
        return;
    }

    isSwitchingFacility = true;
    updateNextFacilityButton();
    setStatus("🚶 次の施設を探しています...", "#f59e0b");
    setGuidance("残りの施設までの徒歩ルートを再計算しています...");

    // 今案内している施設は候補から完全に除外
    const currentId = getFacilityId(nearestFacility);
    remainingFacilities = remainingFacilities.filter(
        facility => getFacilityId(facility) !== currentId
    );

    try {
        const routeResults = await getRoutesForFacilities(
            latestPosition.lat,
            latestPosition.lng,
            remainingFacilities
        );

        if (routeResults.length === 0) {
            remainingFacilities = [];
            finishFacilityGuidance("残りの施設への徒歩ルートを取得できませんでした。");
            return;
        }

        routeResults.sort((a, b) => a.route.distance - b.route.distance);

        const nextResult = routeResults.shift();

        nearestFacility = nextResult.facility;
        remainingFacilities = routeResults.map(item => item.facility);

        console.log("次の目的地:", nearestFacility);
        console.log("残りの候補:", remainingFacilities);

        // 前のルート線を削除
        if (routeLine) {
            map.removeLayer(routeLine);
            routeLine = null;
        }

        // ルート再取得のタイマーをリセット
        lastRouteRequestTime = 0;
        lastRouteStart = null;

        loadAverageRating();

        showNearestFacility(
            latestPosition.lat,
            latestPosition.lng,
            nearestFacility,
            nextResult.route
        );

        updateNextFacilityButton();

        setStatus(
            `🟢 ${nearestFacility.name || "施設"}を案内中`,
            "#2563eb"
        );

    } catch (error) {
        console.error("次の施設への切り替えに失敗:", error);

        setStatus("❌ 次の施設を取得できませんでした", "#ef4444");
        setGuidance("通信状況を確認して、もう一度お試しください。");

    } finally {
        isSwitchingFacility = false;
        updateNextFacilityButton();
    }
}


// ==============================
// 10. すべての施設を案内し終えた場合
// ==============================

function finishFacilityGuidance(message = "周辺の候補施設をすべて案内しました。") {
    nearestFacility = null;
    remainingFacilities = [];

    if (toiletMarker) {
        map.removeLayer(toiletMarker);
        toiletMarker = null;
    }

    if (routeLine) {
        map.removeLayer(routeLine);
        routeLine = null;
    }

    if (nextFacilityButton) {
        nextFacilityButton.style.display = "none";
    }

    if (targetPlace) {
        targetPlace.textContent = "案内終了";
    }

    if (distanceElement) {
        distanceElement.textContent = "--";
    }

    if (arrivalElement) {
        arrivalElement.textContent = "案内できる施設はありません";
    }

    setStatus("🏁 案内終了", "#16a34a");
    setGuidance(message);
}


// ==============================
// 11. 次のボタンの表示を更新
// ==============================

function updateNextFacilityButton() {
    if (!nextFacilityButton) {
        return;
    }

    if (isSwitchingFacility) {
        nextFacilityButton.disabled = true;
        nextFacilityButton.textContent = "次の施設を検索中...";
        nextFacilityButton.style.opacity = "0.6";
        nextFacilityButton.style.display = "block";
        return;
    }

    if (remainingFacilities.length > 0) {
        nextFacilityButton.disabled = false;
        nextFacilityButton.textContent = "次の場所へ案内する";
        nextFacilityButton.style.opacity = "1";
        nextFacilityButton.style.display = "block";
    } else {
        nextFacilityButton.style.display = "none";
    }
}


// ==============================
// 12. 複数施設の徒歩ルートを取得
// ==============================

// APIへの同時アクセスを3件までに制限する
async function getRoutesForFacilities(userLat, userLng, facilities) {
    const results = [];
    let currentIndex = 0;

    async function worker() {
        while (currentIndex < facilities.length) {
            const index = currentIndex;
            currentIndex++;

            const facility = facilities[index];

            try {
                const route = await fetchWalkingRouteData(
                    userLat,
                    userLng,
                    facility
                );

                if (
                    route &&
                    Number.isFinite(Number(route.distance)) &&
                    Number(route.distance) >= 0
                ) {
                    results.push({
                        facility: {
                            ...facility,
                            lat: Number(facility.lat),
                            lng: Number(facility.lng)
                        },
                        route: route
                    });
                }

            } catch (error) {
                console.warn(
                    "徒歩ルート取得失敗:",
                    facility.name,
                    error
                );
            }
        }
    }

    const workerCount = Math.min(3, facilities.length);

    const workers = [];

    for (let i = 0; i < workerCount; i++) {
        workers.push(worker());
    }

    await Promise.all(workers);

    return results;
}


// ==============================
// 13. 1つの施設の徒歩ルート情報を取得
// ==============================

async function fetchWalkingRouteData(userLat, userLng, facility) {
    const params = new URLSearchParams({
        startLat: String(userLat),
        startLng: String(userLng),
        endLat: String(facility.lat),
        endLng: String(facility.lng)
    });

    const response = await fetch(`/api/route?${params.toString()}`);

    if (!response.ok) {
        throw new Error(`ルートAPIエラー: ${response.status}`);
    }

    const data = await response.json();

    if (
        !data.success ||
        !Array.isArray(data.coordinates) ||
        data.coordinates.length < 2 ||
        !Number.isFinite(Number(data.distance))
    ) {
        throw new Error("徒歩ルートのデータが正しくありません");
    }

    const coordinates = data.coordinates
        .filter((point) => {
            return (
                Array.isArray(point) &&
                point.length >= 2 &&
                Number.isFinite(Number(point[0])) &&
                Number.isFinite(Number(point[1])) &&
                Math.abs(Number(point[0])) <= 90 &&
                Math.abs(Number(point[1])) <= 180
            );
        })
        .map((point) => [
            Number(point[0]),
            Number(point[1])
        ]);

    if (coordinates.length < 2) {
        throw new Error("表示できるルート座標がありません");
    }

    return {
        distance: Number(data.distance),
        duration: Number(data.duration),
        coordinates: coordinates,
        instructions: Array.isArray(data.instructions)
            ? data.instructions
            : []
    };
}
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


// Firebaseを開始
const app = initializeApp(firebaseConfig);


// Firestoreを使えるようにする
const db = getFirestore(app);

console.log("Firebaseに接続しました！");


// ==============================
// 清潔度の平均評価を表示
// ==============================

async function loadAverageRating() {
    try {
        // 現在表示している施設のIDを取得
        const facilityId = getFacilityId(nearestFacility);

        // まだ施設が選択されていない場合
        if (!facilityId) {
            return;
        }

        // Firestoreからすべての評価を取得
        const querySnapshot = await getDocs(
            collection(db, "ratings")
        );

        let total = 0;
        let count = 0;

        // 保存されている評価を1つずつ確認
        querySnapshot.forEach((doc) => {
            const data = doc.data();

            // 今表示している施設と同じIDの評価だけ集計
            if (
                data.facilityId === facilityId &&
                typeof data.value === "number"
            ) {
                total += data.value;
                count++;
            }
        });

        // HTMLの清潔度欄を取得
        const averageRatingElement =
            document.getElementById("average-rating");

        if (!averageRatingElement) {
            return;
        }

        // 評価がある場合は平均を表示
        if (count > 0) {
            const average = total / count;

            averageRatingElement.textContent =
                `★ ${average.toFixed(1)} / 5`;
        } else {
            // まだ評価がない場合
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

// まだ案内していない施設の一覧
let remainingFacilities = [];

// 次の施設を選んでいる間の二重操作を防ぐ
let isSwitchingFacility = false;

// 「次の場所へ案内する」ボタン
let nextFacilityButton = null;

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
// HTMLに専用要素がなくても自動で作成する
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

// 「次の場所へ案内する」ボタンを地図上に作成
const mapContainerForButton = document.getElementById("map");

if (mapContainerForButton) {
    nextFacilityButton = document.createElement("button");
    nextFacilityButton.type = "button";
    nextFacilityButton.textContent = "次の場所へ案内する";
    nextFacilityButton.style.cssText = `
        position: absolute;
        z-index: 1000;
        left: 50%;
        bottom: 18px;
        transform: translateX(-50%);
        padding: 13px 22px;
        border: none;
        border-radius: 999px;
        background: #183b4e;
        color: #ffffff;
        font-size: 15px;
        font-weight: bold;
        box-shadow: 0 3px 12px rgba(0,0,0,0.22);
        cursor: pointer;
        white-space: nowrap;
        display: none;
    `;
    nextFacilityButton.addEventListener("click", goToNextFacility);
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

    // 現在地マーカーを更新
    if (currentMarker) {
        currentMarker.setLatLng([userLat, userLng]);
    } else {
        currentMarker = L.marker([userLat, userLng])
            .addTo(map)
            .bindPopup("📍 現在地");
    }

    // まだ目的地が決まっていない場合
    if (!nearestFacility) {
        if (!hasSearched) {
            map.setView([userLat, userLng], 18);

            hasSearched = true;

            await searchNearbyToilets(userLat, userLng);
        }

        return;
    }

    // 目的地が決まっている場合は案内を更新
    updateNavigation(userLat, userLng);

    // 次の施設を選んでいる間はルート取得を重ねない
    if (!isSwitchingFacility) {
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
        if (!Array.isArray(data.facilities) || data.facilities.length === 0) {
            setStatus("⚠️ 周辺施設が見つかりません", "#f59e0b");
            setGuidance("周辺に案内できる施設が見つかりませんでした。");
            return;
        }

        // 有効な座標を持つ施設だけを候補にする
        const validFacilities = data.facilities.filter((facility) => {
            return (
                Number.isFinite(Number(facility.lat)) &&
                Number.isFinite(Number(facility.lng)) &&
                Number(facility.lat) >= -90 &&
                Number(facility.lat) <= 90 &&
                Number(facility.lng) >= -180 &&
                Number(facility.lng) <= 180
            );
        });

        if (validFacilities.length === 0) {
            setStatus("⚠️ 有効な施設情報がありません", "#f59e0b");
            return;
        }

        // 施設ごとの実際の徒歩ルートを取得して距離を比較
        setStatus("🚶 徒歩ルートを比較中...", "#f59e0b");
        setGuidance("候補施設までの徒歩ルートを調べています...");

        const routeResults = await getRoutesForFacilities(
            userLat,
            userLng,
            validFacilities
        );

        if (routeResults.length === 0) {
            setStatus("⚠️ 徒歩ルートを取得できません", "#f59e0b");
            setGuidance("候補施設までの徒歩ルートを取得できませんでした。少し時間をおいて再度お試しください。");
            hasSearched = false;
            return;
        }

        // 徒歩距離が短い順に並べる
        routeResults.sort((a, b) => a.route.distance - b.route.distance);

        const firstResult = routeResults.shift();
        nearestFacility = firstResult.facility;
        remainingFacilities = routeResults.map(item => item.facility);

        console.log("徒歩距離で選択した施設:", nearestFacility);
        console.log("残りの候補施設:", remainingFacilities);

        updateNextFacilityButton();
        loadAverageRating();

        showNearestFacility(
            userLat,
            userLng,
            nearestFacility,
            firstResult.route
        );

    } catch (error) {
        console.error("周辺施設検索エラー:", error);

        setStatus(
            "❌ 周辺施設の検索に失敗しました",
            "#ef4444"
        );

        setGuidance(
            "施設を検索できませんでした。通信状況を確認してください。"
        );

        // 失敗時は次のGPS更新で再検索できるようにする
        hasSearched = false;
    }
}

// ==============================
// 8. 目的地を地図に表示
// ==============================

function showNearestFacility(userLat, userLng, facility, routeData = null) {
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

    updateNavigation(userLat, userLng);

    // 比較時に取得済みのルートがあれば再利用する
    if (routeData) {
        displayWalkingRoute(routeData);
    } else {
        requestRouteIfNeeded(userLat, userLng, true);
    }
}

// ==============================
// 9. 次の施設へ切り替える
// ==============================

async function goToNextFacility() {
    if (isSwitchingFacility || !nearestFacility) {
        return;
    }

    if (remainingFacilities.length === 0) {
        finishFacilityGuidance();
        return;
    }

    if (!latestPosition) {
        setGuidance("現在地を取得できていません。GPSを確認してください。");
        return;
    }

    isSwitchingFacility = true;
    updateNextFacilityButton();
    setStatus("🚶 次の施設を探しています...", "#f59e0b");
    setGuidance("残りの施設までの徒歩ルートを再計算しています...");

    // 今案内している施設は候補から完全に除外
    const currentId = getFacilityId(nearestFacility);
    remainingFacilities = remainingFacilities.filter(
        facility => getFacilityId(facility) !== currentId
    );

    try {
        const routeResults = await getRoutesForFacilities(
            latestPosition.lat,
            latestPosition.lng,
            remainingFacilities
        );

        if (routeResults.length === 0) {
            remainingFacilities = [];
            finishFacilityGuidance("残りの施設への徒歩ルートを取得できませんでした。");
            return;
        }

        routeResults.sort((a, b) => a.route.distance - b.route.distance);
        const nextResult = routeResults.shift();

        nearestFacility = nextResult.facility;
        remainingFacilities = routeResults.map(item => item.facility);

        // 古いルート線を消してから新しい施設を表示
        if (routeLine) {
            map.removeLayer(routeLine);
            routeLine = null;
        }

        lastRouteStart = null;
        lastRouteRequestTime = Date.now();

        console.log("次に案内する施設:", nearestFacility);

        loadAverageRating();
        updateNextFacilityButton();

        showNearestFacility(
            latestPosition.lat,
            latestPosition.lng,
            nearestFacility,
            nextResult.route
        );

        setStatus(`🟢 ${nearestFacility.name || "施設"}を案内中`, "#2563eb");

    } catch (error) {
        console.error("次の施設への切り替えに失敗:", error);
        setStatus("❌ 次の施設を選べませんでした", "#ef4444");
        setGuidance("次の施設を選べませんでした。通信状況を確認してください。");
    } finally {
        isSwitchingFacility = false;
        updateNextFacilityButton();
    }
}

// ボタンの表示・有効状態を更新
function updateNextFacilityButton() {
    if (!nextFacilityButton) return;

    if (remainingFacilities.length > 0 || isSwitchingFacility) {
        nextFacilityButton.style.display = "block";
    } else {
        nextFacilityButton.style.display = "none";
    }

    nextFacilityButton.disabled = isSwitchingFacility || remainingFacilities.length === 0;
    nextFacilityButton.textContent = isSwitchingFacility
        ? "次の施設を検索中..."
        : "次の場所へ案内する";
    nextFacilityButton.style.opacity = nextFacilityButton.disabled ? "0.65" : "1";
}

// すべての候補を案内し終えたとき
function finishFacilityGuidance(message = "周辺の候補施設をすべて案内しました。") {
    remainingFacilities = [];
    updateNextFacilityButton();
    setStatus("案内終了", "#16a34a");
    setGuidance(message);
}

// ==============================
// 10. 徒歩ルート取得の必要性を確認
// ==============================

function requestRouteIfNeeded(userLat, userLng, force = false) {
    if (!nearestFacility || routeRequestInProgress) {
        return;
    }

    const now = Date.now();

    if (!force && now - lastRouteRequestTime < ROUTE_UPDATE_INTERVAL) {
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
// 10. 徒歩ルートを取得
// ==============================
//
// ここでは /api/route が次の形式を返す想定：
//
// {
//   "success": true,
//   "distance": 850,
//   "duration": 720,
//   "coordinates": [[緯度, 経度], ...],
//   "instructions": [
//     { "text": "右に曲がる", "distance": 100 }
//   ]
// }
//
// api/route.js は次の段階で作成する。
// APIが未作成、または失敗した場合は、
// 従来の直線距離・方向表示に切り替える。

// 指定した施設までの徒歩ルートを取得する共通関数
// 地図や画面表示は変更せず、ルート情報だけを返す
async function fetchWalkingRouteData(userLat, userLng, facility) {
    const params = new URLSearchParams({
        startLat: String(userLat),
        startLng: String(userLng),
        endLat: String(facility.lat),
        endLng: String(facility.lng)
    });

    const response = await fetch(`/api/route?${params.toString()}`);

    if (!response.ok) {
        throw new Error(`ルートAPIエラー: ${response.status}`);
    }

    const data = await response.json();

    if (
        !data.success ||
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
        .map(point => [Number(point[0]), Number(point[1])]);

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

// 複数施設の徒歩ルートを取得（同時に3件ずつ処理）
async function getRoutesForFacilities(userLat, userLng, facilities) {
    const results = [];
    let nextIndex = 0;

    async function worker() {
        while (nextIndex < facilities.length) {
            const index = nextIndex++;
            const facility = {
                ...facilities[index],
                lat: Number(facilities[index].lat),
                lng: Number(facilities[index].lng)
            };

            try {                const route = await fetchWalkingRouteData(
                    userLat,
                    userLng,
                    facility
                );
                results.push({ facility, route });
            } catch (error) {
                console.warn(
                    "この施設の徒歩ルートを取得できませんでした:",
                    facility.name,
                    error
                );
            }
        }
    }

    const workerCount = Math.min(3, facilities.length);
    await Promise.all(
        Array.from({ length: workerCount }, () => worker())
    );

    return results;
}

// 取得した徒歩ルートを地図と画面に反映
function displayWalkingRoute(data) {
    if (routeLine) {
        map.removeLayer(routeLine);
    }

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
        const minutes = Math.max(1, Math.ceil(data.duration / 60));
        arrivalElement.textContent = `徒歩 約${minutes}分`;
    }

    const instructions = Array.isArray(data.instructions)
        ? data.instructions
        : [];

    if (instructions.length > 0) {
        const firstInstruction = instructions[0];
        const instructionText = firstInstruction.text ||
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

    console.log("徒歩ルート取得成功:", data);
}

// 現在案内中の施設のルートを更新
async function getWalkingRoute(userLat, userLng) {
    if (!nearestFacility) return;

    routeRequestInProgress = true;
    lastRouteRequestTime = Date.now();
    lastRouteStart = { lat: userLat, lng: userLng };

    try {
        const data = await fetchWalkingRouteData(
            userLat,
            userLng,
            nearestFacility
        );
        displayWalkingRoute(data);
    } catch (error) {
        console.warn("徒歩ルートを取得できません。直線案内に切り替えます。", error);
        updateNavigation(userLat, userLng);
        setGuidance("徒歩ルートを取得できません。矢印と距離を参考にしてください。");
    } finally {
        routeRequestInProgress = false;
    }
}

// ==============================
// 11. ナビゲーション表示を更新
// ==============================

function updateNavigation(userLat, userLng) {
    if (!nearestFacility) {
        return;
    }

    const distance = calculateDistance(
        userLat,
        userLng,
        nearestFacility.lat,
        nearestFacility.lng
    );

    nearestFacility.distance = distance;

    // 直線距離を表示
    // 徒歩ルート取得成功時はルート距離に置き換わる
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

    if (targetPlace) {
        targetPlace.textContent =
            `📍 ${nearestFacility.name || "周辺施設"}`;
    }

    // 到着状態
    if (distance < 10) {
        setStatus("🎉 目的地に到着しました", "#16a34a");
        setGuidance("目的地に到着した可能性があります。");

    } else if (distance < 50) {
        setStatus("🚻 まもなく到着します", "#22c55e");

    } else {
        setStatus(
            `🟢 ${nearestFacility.name || "施設"}を案内中`,
            "#2563eb"
        );
    }

    // 目的地の方角を表示
    const bearing = calculateBearing(
        userLat,
        userLng,
        nearestFacility.lat,
        nearestFacility.lng
    );

    setArrowByBearing(bearing);
}

// ==============================
// 12. 2地点間の距離（メートル）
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
// 13. 目的地の方角を計算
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
// 14. 方向矢印を変更
// ==============================

function setArrowByBearing(bearing) {
    if (!arrowElement) {
        return;
    }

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
// 15. GPSエラー処理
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
// 16. 星評価機能
// ==============================

stars.forEach((star) => {
    star.addEventListener("click", async () => {
        const value = Number(star.dataset.value);

        // 星の見た目を変更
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
            // 現在表示している施設のIDを取得
            const facilityId = getFacilityId(nearestFacility);

        // 施設が選択されていない場合は保存しない
        if (!facilityId) {
            alert("評価する施設が選択されていません。");
            return;
        }

        // Firebaseに評価を保存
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
// 17. 施設ごとのIDを作成
// ==============================

function getFacilityId(facility) {
    if (!facility) {
        return null;
    }

    // APIから施設IDがある場合はそれを使用
    if (facility.id) {
        return String(facility.id);
    }

    // IDがない場合は施設名と座標からIDを作成
    return `${facility.name}_${facility.lat}_${facility.lng}`;
}

// ==============================
// 18. 施設名をHTMLとして扱わないための処理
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

// ページを開いたら平均を読み込む
loadAverageRating();            

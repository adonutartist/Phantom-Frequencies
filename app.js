const firebaseConfig = {
    apiKey: "AIzaSyD3ioHmptq7krh8fihMcYdiBZaUufnlp1o",
    authDomain: "phantom-frequencies.firebaseapp.com",
    databaseURL: "https://phantom-frequencies-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "phantom-frequencies",
    storageBucket: "phantom-frequencies.firebasestorage.app",
    messagingSenderId: "246115402465",
    appId: "1:246115402465:web:53d4eda84a6fdf4ba56da0"
};
firebase.initializeApp(firebaseConfig);
const database = firebase.database();
database.ref(".info/connected").on("value", snapshot => {
    console.log(snapshot.val() ? "Firebase connected" : "Firebase disconnected");
});

const ROWS = 24;
const COL = 0.08;
const LOW = 2000;
const HIGH = 5500;
const stations = [
    { id: "hello", freq: 91.3, text: "HELLO" },
    { id: "i-see-you", freq: 99.9, text: "I SEE YOU" },
    { id: "merry-xmas", freq: 104.7, text: "MERRY XMAS" }
];
const screen = document.getElementById("screen");
const g = screen.getContext("2d");
const powerButton = document.getElementById("power");
const dial = document.getElementById("dial");
const freqReadout = document.getElementById("freqReadout");
const signalMeter = document.getElementById("signal");
const foundCount = document.getElementById("foundCount");
const lockStatus = document.getElementById("lockStatus");

let ctx;
let analyser;
let master;
let signalGain;
let noiseGain;
let signalSource;
let noiseSource;
let currentStation = null;
let animationFrame = null;
let lastFrame = 0;
let pixelAccumulator = 0;
let foundStations = new Set();
let lockTimer = null;
let lockedStationId = null;

try {
    const saved = JSON.parse(localStorage.getItem("ghostFrequenciesFound") || "[]");
    if (Array.isArray(saved)) {
        foundStations = new Set(
            saved.filter(id =>
                stations.some(station => station.id === id) ||
                (typeof id === "string" && id.startsWith("visitor-"))
            )
        );
    }
} catch (error) {
    foundStations = new Set();
}

function updateFoundCount() {
    foundCount.textContent = `SIGNALS FOUND: ${foundStations.size}`;
}

function saveFoundStations() {
    try {
        localStorage.setItem(
            "ghostFrequenciesFound",
            JSON.stringify([...foundStations])
        );
    } catch (error) {
    }
}

function updateHiddenStation() {
    if (foundStations.size >= 3 && !stations.some(station => station.id === "nemo")) {
        stations.push({
            id: "nemo",
            freq: 87.5,
            text: "NEMO SEES U",
            hidden: true
        });
    }
}

function clearLockTimer() {
    if (lockTimer !== null) {
        clearTimeout(lockTimer);
        lockTimer = null;
    }
    lockedStationId = null;
}

function markStationFound(station) {
    if (station.hidden || foundStations.has(station.id)) return;
    foundStations.add(station.id);
    saveFoundStations();
    updateFoundCount();
    updateHiddenStation();
    lockStatus.textContent = "SIGNAL FOUND";
    updateTuning();
}

function updateLock(station, distance) {
    if (!ctx || ctx.state !== "running" || distance >= 0.15) {
        clearLockTimer();
        lockStatus.textContent = "SEARCHING...";
        return;
    }
    if (foundStations.has(station.id)) {
        clearLockTimer();
        lockStatus.textContent = "SIGNAL ALREADY FOUND";
        return;
    }
    if (lockedStationId === station.id) return;
    clearLockTimer();
    lockedStationId = station.id;
    lockStatus.textContent = "LOCKING...";
    startSignal(station);
    const playbackDuration = textToPixels(station.text).width * COL * 1000;
    lockTimer = setTimeout(() => {
        lockTimer = null;
        if (!ctx || ctx.state !== "running") return;
        const frequency = Number(dial.value);
        const currentDistance = Math.abs(frequency - station.freq);
        if (currentDistance < 0.15 && currentStation.id === station.id) {
            markStationFound(station);
        } else {
            lockedStationId = null;
            lockStatus.textContent = "SEARCHING...";
        }
    }, playbackDuration);
}

function textToPixels(text) {
    const c = document.createElement("canvas");
    const g = c.getContext("2d", { willReadFrequently: true });
    const font = "bold 20px monospace";
    g.font = font;
    c.width = Math.ceil(g.measureText(text).width) + 2;
    c.height = ROWS;
    g.font = font;
    g.textBaseline = "middle";
    g.fillStyle = "#fff";
    g.fillText(text, 1, ROWS / 2);
    return g.getImageData(0, 0, c.width, ROWS);
}

function textToBuffer(ctx, text) {
    const img = textToPixels(text);
    const rate = ctx.sampleRate;
    const per = Math.floor(rate * COL);
    const gap = Math.floor(rate * 1.5);
    const buf = ctx.createBuffer(1, img.width * per + gap, rate);
    const out = buf.getChannelData(0);
    const fade = Math.floor(rate * 0.005);
    for (let x = 0; x < img.width; x++) {
        for (let y = 0; y < ROWS; y++) {
            if (img.data[(y * img.width + x) * 4 + 3] < 128) continue;

            const f = HIGH - (y / (ROWS - 1)) * (HIGH - LOW);

            for (let i = 0; i < per; i++) {
                const n = x * per + i;
                const env = Math.min(1, i / fade, (per - i) / fade);
                out[n] += Math.sin(2 * Math.PI * f * n / rate) * 0.075 * env;
            }
        }
    }
    return buf;
}

function createNoiseBuffer() {
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
    }
    return buffer;
}

function startNoise() {
    noiseSource = ctx.createBufferSource();
    noiseSource.buffer = createNoiseBuffer();
    noiseSource.loop = true;
    noiseSource.connect(noiseGain);
    noiseSource.start();
}

function startSignal(station) {
    if (signalSource) {
        signalSource.stop();
        signalSource.disconnect();
    }
    signalSource = ctx.createBufferSource();
    signalSource.buffer = textToBuffer(ctx, station.text);
    signalSource.loop = true;
    signalSource.connect(signalGain);
    signalSource.start();
}

function createAudio() {
    ctx = new AudioContext();
    analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0;
    analyser.minDecibels = -80;
    analyser.maxDecibels = -20;
    signalGain = ctx.createGain();
    noiseGain = ctx.createGain();
    master = ctx.createGain();
    master.gain.value = 0.5;
    signalGain.connect(analyser);
    noiseGain.connect(analyser);
    analyser.connect(master);
    master.connect(ctx.destination);
    startNoise();
    currentStation = null;
    updateTuning();
}

function updateTuning() {
    const frequency = Number(dial.value);
    freqReadout.textContent = `${frequency.toFixed(1)} MHz`;
    let nearest = null;
    let nearestDistance = Infinity;
    for (const station of stations) {
        const distance = Math.abs(frequency - station.freq);
        if (distance <= nearestDistance) {
            nearest = station;
            nearestDistance = distance;
        }
    }
    const s = Math.max(0, 1 - nearestDistance / 1.2);
    signalMeter.value = s;
    if (ctx) {
        const now = ctx.currentTime;
        signalGain.gain.setTargetAtTime(s * s, now, 0.05);
        noiseGain.gain.setTargetAtTime(0.015 + 0.2 * (1 - s), now, 0.05);
        if (!currentStation || currentStation.id !== nearest.id) {
            startSignal(nearest);
        }
    }
    currentStation = nearest;
    updateLock(nearest, nearestDistance);
}

function drawSpectrogram(timestamp) {
    if (!ctx || ctx.state !== "running") {
        animationFrame = null;
        lastFrame = 0;
        return;
    }
    if (!lastFrame) lastFrame = timestamp;
    const elapsed = (timestamp - lastFrame) / 1000;
    lastFrame = timestamp;
    pixelAccumulator += elapsed * 70;
    const n = Math.floor(pixelAccumulator);
    pixelAccumulator -= n;
    if (n > 0) {
        g.drawImage(screen, -n, 0);
        const data = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(data);
        for (let x = screen.width - n; x < screen.width; x++) {
            for (let y = 0; y < screen.height; y++) {
                const f = 5700 - (y / 159) * 3900;
                const bin = Math.round(f * analyser.fftSize / ctx.sampleRate);
                const v = data[bin] / 255;
                let r, green, b;
                if (v < 0.5) {
                    const t = v * 2;
                    r = 2 + (118 - 2) * t;
                    green = 8 + (44 - 8) * t;
                    b = 23 + (255 - 23) * t;
                } else {
                    const t = (v - 0.5) * 2;
                    r = 118 * (1 - t);
                    green = 44 + (245 - 44) * t;
                    b = 255;
                }
                g.fillStyle = `rgb(${Math.round(r)},${Math.round(green)},${Math.round(b)})`;
                g.fillRect(x, y, 1, 1);
            }
        }
    }
    animationFrame = requestAnimationFrame(drawSpectrogram);
}

async function togglePower() {
    if (!ctx) {
        createAudio();
    }
    if (ctx.state === "running") {
        await ctx.suspend();
        clearLockTimer();
        lockStatus.textContent = "RADIO OFF";
        if (animationFrame !== null) {
            cancelAnimationFrame(animationFrame);
            animationFrame = null;
        }
        lastFrame = 0;
        powerButton.textContent = "POWER";
    } else {
        await ctx.resume();
        powerButton.textContent = "POWER OFF";
        updateTuning();
        animationFrame = requestAnimationFrame(drawSpectrogram);
    }
}

dial.addEventListener("input", updateTuning);
powerButton.addEventListener("click", togglePower);

database.ref("transmissions").limitToLast(100).on("child_added", snapshot => {
    const transmission = snapshot.val();
    const id = `visitor-${snapshot.key}`;
    if (
        !transmission ||
        typeof transmission.text !== "string" ||
        !/^[A-Z0-9 !?.]{1,12}$/.test(transmission.text) ||
        typeof transmission.freq !== "number" ||
        transmission.freq < 88 ||
        transmission.freq > 108 ||
        stations.some(station => station.id === id)
    ) {
        return;
    }
    stations.push({
        id,
        freq: transmission.freq,
        text: transmission.text
    });
    updateHiddenStation();
    updateTuning();
});

updateFoundCount();
updateHiddenStation();
updateTuning();

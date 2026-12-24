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
    { id: "merry-xmas", freq: 104.7, text: "MERRY XMAS" },
    { id: "music", freq: 106.7, song: true }
];
const screen = document.getElementById("screen");
const g = screen.getContext("2d");
const leftSpeaker = document.getElementById("leftSpeaker");
const rightSpeaker = document.getElementById("rightSpeaker");
const leftSpeakerContext = leftSpeaker.getContext("2d");
const rightSpeakerContext = rightSpeaker.getContext("2d");
const powerButton = document.getElementById("power");
const dial = document.getElementById("dial");
const scaleTicks = document.getElementById("scaleTicks");
const scaleLabels = document.getElementById("scaleLabels");
const freqReadout = document.getElementById("freqReadout");
const signalMeter = document.getElementById("signal");
const foundCount = document.getElementById("foundCount");
const lockStatus = document.getElementById("lockStatus");
const transmitButton = document.getElementById("transmit");
const transmitCountDisplay = document.getElementById("transmitCount");
const transmitDialog = document.getElementById("transmitDialog");
const transmitForm = document.getElementById("transmitForm");
const messageInput = document.getElementById("messageInput");
const frequencyInput = document.getElementById("frequencyInput");
const transmitStatus = document.getElementById("transmitStatus");
const sendTransmissionButton = document.getElementById("sendTransmission");
const closeTransmitButton = document.getElementById("closeTransmit");
const builtInStationIds = ["hello", "i-see-you", "merry-xmas"];
const crtViewport = document.getElementById("crtViewport");
const barrelFilter = document.getElementById("barrelDistortion");
const barrelMap = document.getElementById("barrelMap");
const scaleMin = Number(dial.min);
const scaleMax = Number(dial.max);
const specsOverlay = document.getElementById("specsOverlay");

let ctx;
let analyser;
let speakerAnalyser;
let speakerData;
let master;
let signalGain;
let noiseGain;
let signalSource;
let musicBuffer = null;
let noiseSource;
let currentStation = null;
let animationFrame = null;
let lastFrame = 0;
let pixelAccumulator = 0;
let foundStations = new Set();
let lockTimer = null;
let lockedStationId = null;
let transmissionCount = Number(localStorage.getItem("phantomTransmissionCount") || 0);

for (let i = 0; i <= Math.round((scaleMax - scaleMin) * 10); i++) {
    const frequency = Math.round((scaleMin + i / 10) * 10) / 10;
    const position = i / Math.round((scaleMax - scaleMin) * 10) * 100;
    const tick = document.createElement("span");
    tick.style.position = "absolute";
    tick.style.left = `${position}%`;
    tick.style.height = Number.isInteger(frequency) ? "18px" : Number.isInteger(frequency * 2) ? "12px" : "7px";
    tick.style.width = "1px";
    tick.style.background = Number.isInteger(frequency) ? "#e0ad5a" : Number.isInteger(frequency * 2) ? "#796747" : "#59452b";
    scaleTicks.appendChild(tick);
}

for (let frequency = 88; frequency <= 108; frequency += 2) {
    const label = document.createElement("span");
    const position = (frequency - scaleMin) / (scaleMax - scaleMin) * 100;
    label.textContent = frequency.toFixed(1);
    label.style.position = "absolute";
    label.style.left = `${position}%`;
    label.style.transform = "translateX(-50%)";
    scaleLabels.appendChild(label);
}

if (!Number.isInteger(transmissionCount) || transmissionCount < 0) {
    transmissionCount = 0;
}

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
    updateTransmitButton();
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
    if (station.song) {
        clearLockTimer();
        lockStatus.textContent = "MUSIC SIGNAL";
        return;
    }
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
        signalSource = null;
    }
    if (station.song) {
        if (!musicBuffer) return;
        signalSource = ctx.createBufferSource();
        signalSource.buffer = musicBuffer;
        signalSource.loop = true;
    } else {
        signalSource = ctx.createBufferSource();
        signalSource.buffer = textToBuffer(ctx, station.text);
        signalSource.loop = true;
    }
    signalSource.connect(signalGain);
    signalSource.start();
}

function createAudio() {
    ctx = new AudioContext();
    analyser = ctx.createAnalyser();
    analyser.fftSize = 4096;
    analyser.smoothingTimeConstant = 0;
    analyser.minDecibels = -80;
    analyser.maxDecibels = -20;
    speakerAnalyser = ctx.createAnalyser();
    speakerAnalyser.fftSize = 2048;
    speakerAnalyser.smoothingTimeConstant = 0.75;
    speakerAnalyser.minDecibels = -90;
    speakerAnalyser.maxDecibels = -20;
    speakerData = new Uint8Array(speakerAnalyser.frequencyBinCount);
    signalGain = ctx.createGain();
    noiseGain = ctx.createGain();
    master = ctx.createGain();
    master.gain.value = 0.5;
    signalGain.connect(analyser);
    signalGain.connect(speakerAnalyser);
    noiseGain.connect(analyser);
    analyser.connect(master);
    master.connect(ctx.destination);
    startNoise();
    currentStation = null;
    updateTuning();
    fetch("Calming%20Music.mp3")
        .then(response => {
            if (!response.ok) throw new Error("Music failed to load");
            return response.arrayBuffer();
        })
        .then(buffer => ctx.decodeAudioData(buffer))
        .then(buffer => {
            musicBuffer = buffer;
            if (currentStation?.id === "music" && ctx.state === "running") {
                startSignal(currentStation);
            }
        })
        .catch(error => console.error(error));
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

function getPanelFrequency(panel, position) {
    const displayLow = 2000;
    const displayHigh = 5500;
    const stretchedPosition = Math.pow(position, 2.6);
    if (panel === 0) {
        const minMel = 2595 * Math.log10(1 + displayLow / 700);
        const maxMel = 2595 * Math.log10(1 + displayHigh / 700);
        const mel = maxMel - stretchedPosition * (maxMel - minMel);
        return 700 * (Math.pow(10, mel / 2595) - 1);
    }
    if (panel === 1) {
        return displayHigh * Math.pow(displayLow / displayHigh, stretchedPosition);
    }
    return displayHigh - position * (displayHigh - displayLow);
}

function getBlurredValue(data, bin, radius) {
    let total = 0;
    let weightTotal = 0;
    for (let offset = -radius; offset <= radius; offset++) {
        const index = Math.max(0, Math.min(data.length - 1, bin + offset));
        const weight = Math.exp(-(offset * offset) / (2 * Math.max(1, radius * radius / 4)));
        total += data[index] * weight;
        weightTotal += weight;
    }
    return total / weightTotal / 255;
}

function getSpectrogramColor(value) {
    const stops = [
        [0, 12, 8, 15],
        [0.12, 48, 20, 29],
        [0.28, 104, 35, 39],
        [0.45, 165, 55, 39],
        [0.62, 211, 103, 43],
        [0.8, 239, 163, 75],
        [0.94, 255, 211, 130],
        [1, 255, 242, 196]
    ];
    for (let i = 1; i < stops.length; i++) {
        if (value <= stops[i][0]) {
            const a = stops[i - 1];
            const b = stops[i];
            const t = (value - a[0]) / (b[0] - a[0]);
            return [
                Math.round(a[1] + (b[1] - a[1]) * t),
                Math.round(a[2] + (b[2] - a[2]) * t),
                Math.round(a[3] + (b[3] - a[3]) * t)
            ];
        }
    }
    return [255, 242, 196];
}

function drawSpectrogramGuides() {
    const panelHeight = screen.height / 3;
    const labelWidth = 52;
    g.fillStyle = "#100d08";
    g.fillRect(0, 0, labelWidth, screen.height);
    const names = ["MEL", "LOG", "LINEAR"];
    for (let panel = 0; panel < 3; panel++) {
        const top = panel * panelHeight;
        g.fillStyle = "#e0ad5a";
        g.font = "bold 13px monospace";
        g.fillText(names[panel], 6, top + 17);
        g.fillStyle = "#d6c39a";
        g.font = "11px monospace";
        g.fillText("5.5k", 6, top + 35);
        g.fillText("3.7k", 6, top + panelHeight / 2);
        g.fillText("2.0k", 6, top + panelHeight - 5);
        g.strokeStyle = "rgba(224, 173, 90, 0.2)";
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(labelWidth, top);
        g.lineTo(screen.width, top);
        g.stroke();
        for (let line = 1; line < 4; line++) {
            const y = top + panelHeight * line / 4;
            g.strokeStyle = "rgba(224, 173, 90, 0.12)";
            g.beginPath();
            g.moveTo(labelWidth, y);
            g.lineTo(screen.width, y);
            g.stroke();
        }
    }
    g.strokeStyle = "#59452b";
    g.beginPath();
    g.moveTo(0, panelHeight);
    g.lineTo(screen.width, panelHeight);
    g.moveTo(0, panelHeight * 2);
    g.lineTo(screen.width, panelHeight * 2);
    g.stroke();
}

function drawSpeaker(canvas, speakerContext, data, time, side) {
    const size = canvas.width;
    const center = size / 2;
    const outerRadius = size * 0.46;
    const innerRadius = size * 0.28;
    const rings = 28;
    const points = 240;
    const music = currentStation?.song === true;
    const bass = getSpeakerBandLevel(data, 45, 250);
    const mids = getSpeakerBandLevel(data, 250, 2500);
    const treble = getSpeakerBandLevel(data, 2500, 10000);
    const volume = getSpeakerBandLevel(data, 45, 12000);
    speakerContext.clearRect(0, 0, size, size);
    speakerContext.save();
    speakerContext.translate(center, center);
    const glow = speakerContext.createRadialGradient(0, 0, innerRadius, 0, 0, outerRadius);
    glow.addColorStop(0, `rgba(224, 173, 90, ${0.08 + volume * 0.2})`);
    glow.addColorStop(0.55, `rgba(165, 120, 66, ${0.05 + volume * 0.12})`);
    glow.addColorStop(1, "rgba(16, 13, 8, 0)");
    speakerContext.fillStyle = glow;
    speakerContext.beginPath();
    speakerContext.arc(0, 0, outerRadius, 0, Math.PI * 2);
    speakerContext.fill();
    for (let ring = 0; ring < rings; ring++) {
        const ringPosition = ring / (rings - 1);
        const baseRadius = innerRadius + 3 + ring * (outerRadius - innerRadius - 3) / rings;
        const fade = 1 - ring / rings;
        const bassWeight = Math.pow(ringPosition, 2);
        const midWeight = Math.max(0, 1 - Math.abs(ringPosition - 0.5) * 2);
        const trebleWeight = Math.pow(1 - ringPosition, 2);
        speakerContext.beginPath();
        for (let i = 0; i <= points; i++) {
            const angle = i / points * Math.PI * 2;
            const frequency = 45 * Math.pow(12000 / 45, i / points);
            const spectrum = getSpeakerFrequency(data, frequency);
            const petals =
                Math.sin(angle * 5 + time / 850 + side * 0.2) * 0.55 +
                Math.sin(angle * 3 - time / 1100) * 0.2;
            const local = 0.65 + 0.35 * Math.sin(angle * 7 + time / 300);
            const bandMovement = music
                ? bass * bassWeight * 18 +
                  mids * midWeight * 13 +
                  treble * trebleWeight * 10
                : 0;
            const movement = petals * (5 + spectrum * 20 * local + bandMovement) +
                spectrum * 5 * local +
                bandMovement * 0.45;
            const radius = baseRadius +
                movement * fade +
                Math.sin(angle * 2 + time / 700) * 1.5;
            const x = Math.cos(angle) * radius;
            const y = Math.sin(angle) * radius;
            if (i === 0) {
                speakerContext.moveTo(x, y);
            } else {
                speakerContext.lineTo(x, y);
            }
        }
        speakerContext.closePath();
        speakerContext.strokeStyle = `rgba(224, 173, 90, ${0.12 + fade * 0.48})`;
        speakerContext.lineWidth = 0.8;
        speakerContext.shadowColor = "#c58b45";
        speakerContext.shadowBlur = 3 + volume * 10;
        speakerContext.stroke();
    }
    speakerContext.shadowBlur = 0;
    speakerContext.fillStyle = "#100d08";
    speakerContext.beginPath();
    speakerContext.arc(0, 0, innerRadius - 2, 0, Math.PI * 2);
    speakerContext.fill();
    speakerContext.strokeStyle = "#e0ad5a";
    speakerContext.lineWidth = 1.5;
    speakerContext.beginPath();
    speakerContext.arc(0, 0, innerRadius - 2, 0, Math.PI * 2);
    speakerContext.stroke();
    speakerContext.strokeStyle = "rgba(224, 173, 90, 0.4)";
    speakerContext.lineWidth = 1;
    speakerContext.beginPath();
    speakerContext.arc(0, 0, innerRadius - 6, 0, Math.PI * 2);
    speakerContext.stroke();
    speakerContext.restore();
}

function getSpeakerFrequency(data, frequency) {
    if (!data || !speakerAnalyser || !ctx) return 0;
    const bin = Math.round(frequency * speakerAnalyser.fftSize / ctx.sampleRate);
    let total = 0;
    let count = 0;
    for (let offset = -2; offset <= 2; offset++) {
        const index = bin + offset;
        if (index < 0 || index >= data.length) continue;
        total += data[index];
        count++;
    }
    const average = count ? total / count : 0;
    return Math.max(0, Math.min(1, (average - 18) / 170));
}

function getSpeakerBandLevel(data, low, high) {
    if (!data || !speakerAnalyser || !ctx) return 0;
    const start = Math.max(0, Math.floor(low * speakerAnalyser.fftSize / ctx.sampleRate));
    const end = Math.min(data.length - 1, Math.ceil(high * speakerAnalyser.fftSize / ctx.sampleRate));
    let total = 0;
    let count = 0;
    for (let i = start; i <= end; i++) {
        total += data[i];
        count++;
    }
    const average = count ? total / count : 0;
    return Math.max(0, Math.min(1, (average - 22) / 150));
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
    speakerAnalyser.getByteFrequencyData(speakerData);
    drawSpeaker(leftSpeaker, leftSpeakerContext, speakerData, timestamp, 0);
    drawSpeaker(rightSpeaker, rightSpeakerContext, speakerData, timestamp, 1);
    pixelAccumulator += elapsed * 70;
    const n = Math.floor(pixelAccumulator);
    pixelAccumulator -= n;
    if (n > 0) {
        g.drawImage(screen, -n, 0);
        const data = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(data);
        const panelHeight = screen.height / 3;
        const labelWidth = 52;
        const plotHeight = panelHeight;
        for (let x = screen.width - n; x < screen.width; x++) {
            for (let panel = 0; panel < 3; panel++) {
                for (let y = 0; y < plotHeight; y++) {
                    const verticalPosition = y / (plotHeight - 1);
                    const frequency = getPanelFrequency(panel, verticalPosition);
                    const bin = Math.round(frequency * analyser.fftSize / ctx.sampleRate);
                    const blurStrength = panel === 0 ? 90 : panel === 1 ? 70 : 55;
                    const blurRadius = Math.round(2 + Math.pow(1 - verticalPosition, 2) * blurStrength);
                    const rawValue = getBlurredValue(data, bin, blurRadius);
                    const value = Math.min(1, Math.pow(rawValue, 0.7));
                    const color = getSpectrogramColor(value);
                    g.fillStyle = `rgb(${color[0]}, ${color[1]}, ${color[2]})`;
                    g.fillRect(x, panel * panelHeight + y, 1, 1);
                }
            }
        }
        drawSpectrogramGuides();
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

function openTransmitDialog() {
    transmitStatus.textContent = "";
    messageInput.value = "";
    frequencyInput.value = "95.0";
    transmitDialog.showModal();
    messageInput.focus();
}

async function sendTransmission(event) {
    event.preventDefault();
    if (transmissionCount >= 3) {
        transmitStatus.textContent = "TRANSMISSION LIMIT REACHED";
        updateTransmitButton();
        return;
    }
    if (!builtInStationIds.every(id => foundStations.has(id))) {
        transmitStatus.textContent = "FIND ALL THREE NORMAL STATIONS FIRST";
        return;
    }
    const message = messageInput.value.trim().toUpperCase();
    const frequency = Number(frequencyInput.value);
    if (!/^[A-Z0-9 !?.]{1,12}$/.test(message)) {
        transmitStatus.textContent = "INVALID MESSAGE";
        return;
    }
    if (!Number.isFinite(frequency) || frequency < 88 || frequency > 108) {
        transmitStatus.textContent = "FREQUENCY MUST BE 88.0–108.0";
        return;
    }
    if (Math.round(frequency * 10) !== frequency * 10) {
        transmitStatus.textContent = "USE ONE DECIMAL PLACE";
        return;
    }
    sendTransmissionButton.disabled = true;
    transmitStatus.textContent = "CHECKING FREQUENCY...";
    try {
        const snapshot = await database.ref("transmissions").once("value");
        const existing = snapshot.val() || {};
        const occupied =
            stations.some(station => Math.abs(station.freq - frequency) < 0.5) ||
            Object.values(existing).some(transmission =>
                transmission &&
                typeof transmission.freq === "number" &&
                Math.abs(transmission.freq - frequency) < 0.5
            );
        if (occupied) {
            transmitStatus.textContent = "STATION ALREADY OCCUPIED";
            return;
        }
        await database.ref("transmissions").push({
            text: message,
            freq: frequency,
            time: firebase.database.ServerValue.TIMESTAMP
        });
        transmissionCount++;
        localStorage.setItem("phantomTransmissionCount", transmissionCount);
        updateTransmitButton();
        transmitStatus.textContent = `SENT ON ${frequency.toFixed(1)} MHz`;
        transmitDialog.close();
    } catch (error) {
        console.error("Transmission failed:", error);
        transmitStatus.textContent = "TRANSMISSION FAILED. TRY AGAIN.";
    } finally {
        sendTransmissionButton.disabled = false;
    }
}

dial.addEventListener("input", updateTuning);
powerButton.addEventListener("click", togglePower);
transmitButton.addEventListener("click", openTransmitDialog);
transmitForm.addEventListener("submit", sendTransmission);
closeTransmitButton.addEventListener("click", () => transmitDialog.close());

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

function updateTransmitButton() {
    const allFound = builtInStationIds.every(id => foundStations.has(id));
    const remaining = Math.max(0, 3 - transmissionCount);
    transmitButton.disabled = !allFound || remaining === 0;
    if (!allFound) {
        transmitButton.textContent = "TRANSMIT LOCKED";
    } else if (remaining === 0) {
        transmitButton.textContent = "TRANSMIT LIMIT REACHED";
    } else {
        transmitButton.textContent = "TRANSMIT";
    }
    transmitCountDisplay.textContent = `TRANSMISSIONS REMAINING: ${remaining}`;
}

drawSpeaker(leftSpeaker, leftSpeakerContext, null, 0, 0);
drawSpeaker(rightSpeaker, rightSpeakerContext, null, 0, 1);
updateFoundCount();
updateHiddenStation();
updateTuning();
drawSpectrogramGuides();

function updateBarrelDistortion() {
    const width = crtViewport.clientWidth;
    const height = crtViewport.scrollHeight;
    const size = 1024;
    const strength = 0.09;
    const scale = 650;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const mapContext = canvas.getContext("2d");
    const image = mapContext.createImageData(size, size);
    for (let y = 0; y < size; y++) {
        const ny = (y / (size - 1)) * 2 - 1;
        for (let x = 0; x < size; x++) {
            const nx = (x / (size - 1)) * 2 - 1;
            const distance = nx * nx + ny * ny;
            const displacement = strength * distance;
            const dx = nx * displacement * width / 2;
            const dy = ny * displacement * height / 2;
            const index = (y * size + x) * 4;

            image.data[index] = Math.max(0, Math.min(255, 128 + dx / scale * 255));
            image.data[index + 1] = Math.max(0, Math.min(255, 128 + dy / scale * 255));
            image.data[index + 2] = 128;
            image.data[index + 3] = 255;
        }
    }
    mapContext.putImageData(image, 0, 0);
    barrelFilter.setAttribute("x", -scale / 2);
    barrelFilter.setAttribute("y", -scale / 2);
    barrelFilter.setAttribute("width", width + scale);
    barrelFilter.setAttribute("height", height + scale);
    barrelMap.setAttribute("width", width);
    barrelMap.setAttribute("height", height);
    barrelMap.setAttribute("href", canvas.toDataURL());
}

window.addEventListener("resize", updateBarrelDistortion);
window.addEventListener("load", updateBarrelDistortion);
updateBarrelDistortion();

document.getElementById("wearSpecs").addEventListener("click", () => {
    specsOverlay.hidden = true;
});
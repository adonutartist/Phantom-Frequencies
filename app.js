const ROWS = 24;
const COL = 0.08;
const LOW = 2000;
const HIGH = 5500;
const screen = document.getElementById("screen");
const g = screen.getContext("2d");
const powerButton = document.getElementById("power");
let ctx;
let analyser;
let source;
let audioBuffer;
let animationFrame = null;
let lastFrame = 0;
let pixelAccumulator = 0;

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

function startAudio() {
    source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.loop = true;
    source.connect(analyser);
    source.start();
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
        ctx = new AudioContext();
        analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = 0;
        analyser.minDecibels = -80;
        analyser.maxDecibels = -20;
        const master = ctx.createGain();
        master.gain.value = 0.5;
        analyser.connect(master);
        master.connect(ctx.destination);
        audioBuffer = textToBuffer(ctx, "HELLO");
        startAudio();
    }
    if (ctx.state === "running") {
        await ctx.suspend();
        if (animationFrame !== null) {
            cancelAnimationFrame(animationFrame);
            animationFrame = null;
        }
        lastFrame = 0;
        powerButton.textContent = "POWER";
    } else {
        await ctx.resume();
        if (source) {
            source.stop();
        }
        startAudio();
        powerButton.textContent = "POWER OFF";
        animationFrame = requestAnimationFrame(drawSpectrogram);
    }
}

powerButton.addEventListener("click", togglePower);
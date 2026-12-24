# PHANTOM RADIO

<img width="1920" height="959" alt="image" src="https://github.com/user-attachments/assets/9020ae19-9413-44cc-8f09-d4bf8ebed08a" />

An abandoned radio where messages are transmitted as audio signals. Tune through static, find a station, and read its message as it appears on a spectrogram.

## How it works

The radio converts text into sound. Each character is drawn onto a small invisible canvas, and the pixels are translated into audio frequencies. An analyser reads those frequencies and displays them on the radio's spectrogram.
Visitors can also transmit their own short messages through Firebase. Other visitors can tune into those frequencies and decode the messages using the same system.
There is also a music station at 106.7 MHz.

## How to use

1. Press **WEAR SPECS** to enter the radio cuz in here you are an old geezer who has eye problems :b.
2. Press **POWER** to turn it on.
3. Move the frequency dial to search through the available stations.
4. Watch the signal meter as you approach a station.
5. Stay close enough to lock onto the signal. Its message will appear on the spectrogram.
6. Find all three normal built in stations to unlock the transmit feature.
7. Send a message using the TRANSMIT button. Choose a frequency and enter a message of up to 12 characters.
8. Other visitors can find your transmission by tuning to its frequency.

The built in stations are:

| Frequency | Message |
| --- | --- |
| 91.3 MHz | HELLO |
| 99.9 MHz | I SEE YOU |
| 104.7 MHz | MERRY XMAS |
| 87.5 MHz | NEMO SEES U (hidden station) |

The hidden station becomes available after finding three stations.
The music station is at **106.7 MHz**. It plays the included `Calming Music.mp3` file which is a tune I made tday in a hurry to make the project looks more original :3

## Controls and limits

- The dial covers 87.5 to 108.0 MHz in 0.1 MHz increments.
- Messages can contain 1 to 12 characters.
- Allowed characters are uppercase letters, numbers, spaces, `!`, `?`, and `.`.
- Visitor transmissions use frequencies between 88.0 and 108.0 MHz.
- A frequency is treated as occupied when another station is less than 0.5 MHz away.
- Each browser has a limit of three transmissions, stored using localStorage to reduce spam.
- The transmit feature stays locked until all three normal built in stations have been found again to reduce spam and make people actually get curious :3

## Text-to-audio conversion

The text encoding is handled in JavaScript using the Canvas API and Web Audio API.
The message is first drawn onto an invisible canvas:

- Font: bold 20px monospace.
- Canvas height: 24 pixels.
- Each horizontal pixel column represents 0.08 seconds of audio.
- The vertical position of a pixel determines its audio frequency.

The frequency range used for encoding is 2000 to 5500 Hz.
The conversion uses:

```js
const ROWS = 24;
const COL = 0.08;
const LOW = 2000;
const HIGH = 5500;
```

For each visible pixel, the program generates a sine wave. Its frequency is calculated from the pixel's vertical position:

```js
const f = HIGH - (y / (ROWS - 1)) * (HIGH - LOW);
```

This maps the top of the text to 5500 Hz and the bottom to 2000 Hz.

The sine wave is generated using:

```js
Math.sin(2 * Math.PI * f * n / rate)
```

Where:

- `f` is the frequency in Hz.
- `n` is the current audio sample.
- `rate` is the audio sample rate.

Each generated tone has an amplitude of 0.075. A short 5 ms fade is applied at the beginning and end of each column to reduce abrupt transitions.
Pixels in the same column generate their tones at the same time. This means multiple frequencies can play simultaneously, preserving the shape of the original character in the audio signal.
A 1.5 second gap is added after the message.
The resulting audio buffer loops while the radio is tuned to that station.

## Audio and tuning

The Web Audio API handles sound generation, playback, filtering and analysis.
The audio graph has two main sources:

**Signal**
The signal is generated from the selected station. Text stations use generated audio buffers, while the music station uses the decoded MP3 file.

**Static**
A two-second white noise buffer is generated using random values between -1 and 1. It loops continuously while the radio is powered.
Both sources pass through their own gain nodes and into the main analyser. The output then passes through a master gain node set to 0.5 before reaching the speakers.
A separate analyser receives only the signal. It is used by the speaker visualisers so that static does not drive their movement.

### Tuning formula

The radio finds the nearest station and calculates the distance between its frequency and the current dial position:

```js
const d = Math.abs(frequency - station.freq);
const s = Math.max(0, 1 - d / 1.2);
```

Here, `d` is the frequency difference and `s` is the signal strength.

The signal gain is:

```js
signalGain = s * s;
```

The static gain is:

```js
noiseGain = 0.015 + 0.2 * (1 - s);
```

Both gain values use `setTargetAtTime()` with a 0.05-second time constant, allowing the transition between static and signal to be gradual.
A station is considered locked when the dial is within 0.15 MHz of its frequency. The radio waits for the message playback duration before marking a text station as found.
Found station IDs are stored in localStorage so that progress survives a page reload on the same browser.

## Spectrogram

The main spectrogram is drawn using an HTML canvas.
It reads frequency data from an `AnalyserNode` using `getByteFrequencyData()`.
Instead of displaying only one frequency scale, the screen is divided into three panels:

- **MEL:** Uses a mel frequency mapping.
- **LOG:** Uses a logarithmic frequency mapping.
- **LINEAR:** Uses a linear frequency mapping.

All three panels display the 2000–5500 Hz range.

The MEL and LOG panels use a power curve to stretch the frequency positions:

```js
const stretchedPosition = Math.pow(position, 2.6);
```

The mel conversion uses:

```js
const mel = 2595 * Math.log10(1 + frequency / 700);
```

The inverse conversion is:

```js
const frequency = 700 * (Math.pow(10, mel / 2595) - 1);
```

The logarithmic panel uses:

```js
const frequency = HIGH * Math.pow(LOW / HIGH, position);
```

The linear panel maps the position directly across the frequency range.
The spectrogram scrolls horizontally at approximately 70 pixels per second. A fractional pixel accumulator keeps the scrolling speed consistent across different frame rates.
Frequency values are sampled from the analyser's FFT data. The displayed values are blurred using a weighted average of nearby frequency bins to create a softer spectrogram.
The colour palette moves from dark brown-red tones through orange and amber to pale yellow as the signal gets stronger.

## Audio-reactive speakers

Two circular speaker visuals are drawn on separate HTML canvases.
They use the signal only analyser and sample different parts of the audio spectrum.
For music, the visualiser separates the audio into three broad frequency ranges:

| Band | Frequency range | Visual effect |
| --- | --- | --- |
| Bass | 45–250 Hz | Greater movement in the outer rings |
| Mids | 250–2500 Hz | Shapes the middle rings |
| Treble | 2500–10000 Hz | Adds detail to the inner rings |

The overall signal level also affects the glow.
The speaker visualiser samples frequencies across a logarithmic range from 45 Hz to 12 kHz. Nearby FFT bins are averaged to make the response less dependent on a single bin.
The rings are drawn using sine-based angular patterns, with their radii adjusted by the sampled audio values.
For text transmissions, the frequency-specific response remains active, producing patterns related to the tones used to encode the message.

## Firebase and visitor transmissions

Firebase Realtime Database is used to share messages between visitors.
Each transmission is stored under `transmissions` with three fields:

```js
{
    text: message,
    freq: frequency,
    time: firebase.database.ServerValue.TIMESTAMP
}
```

The database listener loads the latest 100 transmissions:

```js
database.ref("transmissions")
    .limitToLast(100)
    .on("child_added", snapshot => {
        // Process the new transmission
    });
```

Each new transmission is checked before being added as a station. Invalid messages and frequencies outside the permitted range are ignored.
When a visitor sends a message:

1. The input is converted to uppercase.
2. The message and frequency are validated.
3. Existing stations and transmissions are checked for frequency conflicts.
4. The message is pushed to Firebase.
5. The local transmission counter is updated.

The database rules are configured separately in Firebase Realtime Database. They allow public reads, restrict writes to new entries, validate the message format and frequency range, require a server timestamp, and reject additional fields.
The three transmission limit is stored locally in the browser. It is a client side limit, not an account based restriction.

## CRT effects

The interface uses CSS and SVG to create its old-radio appearance.
These effects include:

- Horizontal scanlines.
- A dark radial vignette.
- Subtle screen flickering.
- Warm amber lighting.
- SVG displacement mapping for barrel distortion.
- Blurred overlays and the WEAR SPECS entry screen.

The visual style is built around dark brown backgrounds, muted gold text and amber highlights.

## Tech stack

| Technology | Usage |
| --- | --- |
| HTML5 | Page structure, controls, dialogs and canvases |
| CSS3 | Layout, radio styling, CRT effects and responsive presentation |
| JavaScript | Radio logic, text encoding, tuning and visualisation |
| Canvas API | Drawing text, spectrograms and speaker patterns |
| Web Audio API | Audio generation, playback, gain control and analysis |
| Firebase Realtime Database | Sharing visitor transmissions |
| Firebase JavaScript SDK 10.12.2 | Firebase compatibility SDK |
| localStorage | Saving found stations and transmission count |
| SVG | Barrel distortion filter |

No frontend framework or build system is used.


Built for **Hack Club Advent Day 10**.

The project combines ideas from two earlier missions:

**Day 7 Firebase**

Visitor messages are stored in a shared database. New transmissions are received through Firebase listeners, allowing one visitor's message to become another visitor's radio station.

**Day 8 Audio Visualisation**

The Web Audio API analyses sound in real time. Canvas is used to turn the analyser data into a spectrogram and audio reactive speaker visuals.
Day 10 brings these ideas together: Firebase provides the messages, and audio analysis provides a way to read them.

## Credits

Combines Hack Club Advent Day 7 and Day 8 missions.

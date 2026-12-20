# Guitar tuner

A guitar tuner that runs in the browser. It hears which string you plucked and shows, on a 3D guitar, which key to turn and which way. It works for six-string guitar and four-string bass.

![The tuner showing a flat A string and the direction to turn its key](docs/screenshot.png)

- 15 guitar tunings (standard, drop, open, DADGAD and more) and 4 bass tunings, plus one custom tuning for each
- Headstocks with 3 + 3 keys or 6 in line, and 2 + 2 or 4 in line for bass
- Adjustable A4 reference pitch
- Plain HTML, CSS and JavaScript: no libraries, no build step
- Sound is analysed on your device and is never recorded or sent

## Run it

    python3 -m http.server 8000   # then open http://localhost:8000

Browsers allow the microphone only on `localhost` or `https`, so to use it on a phone, host it over https.

## How it works

Sound flows one way: **microphone → which string and pitch → how far off → what to draw**.

### 1. Getting the sound
The microphone is opened with echo cancellation, noise suppression and auto gain off, because they distort notes. About every 45 ms the latest 8,192 samples (about 0.17 s at 48 kHz) are analysed.

### 2. Finding the string
Looking for a single pitch fails when earlier strings are still ringing: low E and B together look like just low E. So the tuner looks at what each pluck *adds*:

1. An FFT splits the sound into its frequencies.
2. A pluck is spotted by its burst of treble, which strings already ringing have mostly lost.
3. The spectrum from just before the pluck is subtracted, leaving mainly the new string.
4. Each string of the tuning is tried at pitches up to 250 cents either side of its target (a cent is a hundredth of a semitone), and scored by how well its overtones fit.
5. At least four overtones must stand clear of the noise, which rules out mains hum, and two checks must agree.

If there was no clear pluck, a backup [YIN](https://en.wikipedia.org/wiki/YIN_(algorithm)) pitch detector, which finds where the sound repeats, takes over.

### 3. Measuring the pitch
The peaks of the first six overtones each give an estimate of the base pitch. A weighted median of these is used, so one disturbed peak does little harm.

    target = A4 × 2^((note − 69) / 12)        note is a MIDI note number
    cents  = 1200 × log2(heard ÷ target)

### 4. Choosing the direction
On a normally strung guitar, turning a key counterclockwise, seen from its end, tightens the string on both sides of the headstock. If yours is different, tick "My keys turn the opposite way". The tuner also warns you if the pitch moves away from the note.

A string is in tune within 5 cents, and is marked as done after half a second there. As the sound fades, the last good reading is held instead of following the noise.

### 5. Drawing the guitar
The 3D guitar is plain WebGL, with every shape generated in code from the same outline and positions as the flat drawing. The camera swings to the side being tuned, so you can see the end of the key. Browsers without WebGL get the flat drawing.

## Files

| File | Job |
|---|---|
| `core.js` | Listening and music logic, with no page code. Add tunings to `TUNINGS` or `BASS_TUNINGS` |
| `app.js` | Microphone, controls, text and the flat drawing |
| `neck3d.js` | The 3D guitar |
| `test.js`, `bench.test.js` | Tests |
| `bench.js` | Simulated playing, to measure string recognition |

## Tests

Needs Node.js, with nothing to install.

    node --test      # all tests, a minute or two
    node bench.js    # string recognition in 15 simulated situations

The tests use simulated strings, not recordings of real guitars.

## License

[MIT](LICENSE)

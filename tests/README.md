# Konverter — smoke tesztek

Headless Chromiumban, a **valós felületet vezérelve** próbálják végig a konverziókat
(Playwright). Két kör:

- `smoke-test.js` — alap: felismerés, kép (PNG→JPG/ICO/BMP/WebP/PDF), CSV/JSON/YAML/MD/XML,
  képek→PDF, PDF→PNG/szöveg round-trip, ZIP be/ki, ffmpeg-hibaút. **29 teszt.**
- `smoke-test-2.js` — bővítések: TIFF, DOCX, EPUB, TAR/TAR.GZ/GZ, font round-trip
  (TTF→WOFF→TTF bájtra pontosan), HTML-táblázat→CSV, PDF oldal-tartomány/kiemelés,
  GIF-videócélok, thumbnail, service worker. **27 teszt.**

- `smoke-test-3.js` — 3. kör: forgatás, cél-fájlméret, többméretű ICO, favicon-csomag,
  szöveg→PDF ékezetes round-trip, Word .doc, MD-táblázat/SQL/XML, VCF/ICS, QR-kód,
  téma-kapcsoló, húzásos átrendezés, vágás-időparser. **19 teszt.**

## Futtatás

```bash
npm install playwright-core        # egyszer
python -m http.server 4189         # a repo gyökeréből
node tests/smoke-test.js
node tests/smoke-test-2.js
node tests/smoke-test-3.js
```

A Chromium a `CHROME_BIN`, az app címe a `KONVERTER_URL` környezeti változóval adható meg
(alapértelmezés: `/opt/pw-browsers/chromium`). A fixture-fájlokat a tesztek
maguk generálják (minimális TIFF/TAR/sfnt Node-oldalon, DOCX/EPUB a lapon
fflate-tel) — nincs bináris tesztadat a repóban.

Megjegyzés: az ffmpeg-teszt hálózat nélkül a szabályos hibaüzenetet várja el;
elérhető CDN mellett valódi WAV→MP3 konverziót végez.

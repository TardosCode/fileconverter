# Fájlkonverter — minden fájl, egy helyen, 100% böngészőben

Statikus, **kliensoldali** fájlkonvertáló webapp. Minden átalakítás a látogató
böngészőjében fut — **a fájlok nem kerülnek feltöltésre sehova** (nincs szerver, nincs API,
nincs regisztráció). Telepíthető **PWA**, az első látogatás után **offline is működik**.

Nincs build-lépés és nincs framework: a repó tartalma pontosan az, amit a böngésző kap.

## Mit tud?

| Terület | Bemenet | Kimenet |
|---|---|---|
| **Kép** | PNG, JPG, WebP, GIF, BMP, SVG, AVIF, HEIC (iPhone), TIFF, ICO | PNG, JPG, WebP, AVIF¹, BMP, többméretű ICO, PDF — átméretezés, minőség, **cél-fájlméret (KB)**, forgatás/tükrözés, EXIF |
| **Animált GIF** | GIF | MP4 / WebM videó (töredék fájlméret) |
| **PDF** | PDF | képek oldalanként (PNG/JPG), szöveg (.txt), oldalak külön PDF-be (ZIP), kijelölt oldalak új PDF-be — **oldal-tartomány** megadható (pl. `1-3,5`) |
| **PDF-eszközök** | több kép / több PDF | képek → egy PDF, PDF-ek összefűzése |
| **Adat** | CSV, TSV, JSON, YAML, XML, XLSX/XLS/ODS, Markdown, HTML | CSV ⇄ XLSX ⇄ JSON ⇄ YAML ⇄ XML, MD → HTML, HTML → MD/szöveg, HTML-táblázatok → CSV, **Markdown-táblázat**, **SQL INSERT**, JSON formázás |
| **Névjegy / naptár** | vCard (VCF), iCalendar (ICS) | CSV, Excel (XLSX), JSON, Markdown-táblázat |
| **Szöveg** | TXT, Markdown | **PDF** (beágyazott Unicode-betűtípussal, magyar ékezetekkel), **Word (.doc)** |
| **Dokumentum** | Word DOCX | HTML, Markdown, sima szöveg (mammoth.js) |
| **E-könyv** | EPUB | sima szöveg, egyoldalas HTML (fejezetek spine-sorrendben) |
| **Betűtípus** | TTF, OTF, WOFF | TTF/OTF → WOFF, WOFF → TTF/OTF, CSS `@font-face` base64 data-URI-val (saját sfnt/WOFF konténer-kód) |
| **Hang** | MP3, WAV, OGG, FLAC, M4A, AAC, Opus | MP3, WAV, OGG, FLAC, M4A (bitráta-választással) |
| **Videó** | MP4, WebM, MOV, AVI, MKV, MPEG, 3GP | MP4 (H.264), WebM, animált GIF, képkockák (ZIP), hang kinyerése (MP3/WAV) |
| **Archívum** | ZIP, TAR, TAR.GZ/TGZ, GZ + bármilyen fájl | ZIP készítés/kicsomagolás, TAR/GZ kibontás, bármely fájl → GZip, tartalomjegyzék |
| **Egyéb** | bármilyen fájl | Base64 / data-URI kódolás és dekódolás |
| **Eszközök** | — | képek → egy PDF, PDF-összefűzés, ZIP-be csomagolás, **favicon-csomag** (ICO + PNG-készlet + HTML-kód), **QR-kód készítő** (PNG + SVG) |

¹ AVIF-kódolást jelenleg a Chrome/Edge támogat; a gomb csak ott jelenik meg.
A WOFF2 Brotli-tömörítést használ, azt böngészőből nem tudjuk kibontani.

**UI:** drag&drop (egész mappákkal), kép-előnézetek, **sorrend-átrendezés húzással**
(a PDF-összefűzéshez), vágólap-beillesztés (Ctrl+V), „minden eredmény ZIP-ben”,
sötét + világos téma **kézi kapcsolóval**, magyar felület. Hang/videó: **vágás**
(kezdet/vég) és felbontás-választó.

## Architektúra

```
├─ index.html            ← az app (egyetlen oldal)
├─ css/app.css           ← sötét téma (Space Grotesk + Inter)
├─ js/
│  ├─ util.js            ← közös helperek (KV namespace)
│  ├─ detect.js          ← fájltípus-felismerés (magic byte + kiterjesztés)
│  ├─ libloader.js       ← lusta script-betöltő (semmi sem töltődik, amíg nem kell)
│  ├─ registry.js        ← melyik fájlhoz milyen célformátumok tartoznak
│  ├─ app.js             ← UI (drag&drop mappákkal, lista + előnézetek, opciók, eszközök, vágólap)
│  └─ convert/
│     ├─ image.js        ← canvas-alapú képkonverzió + saját BMP/ICO encoder + TIFF (UTIF) + EXIF
│     ├─ data.js         ← CSV-parser (idézőjel-kezelő, elválasztó-felismerő), JSON/YAML/XLSX/XML/MD/Base64
│     ├─ pdf.js          ← pdf.js (render/szöveg) + pdf-lib (összefűzés, szétbontás, kiemelés, kép→PDF)
│     ├─ archive.js      ← fflate ZIP be/ki + saját untar + GZip
│     ├─ media.js        ← ffmpeg.wasm hang/videó/képkockák
│     ├─ font.js         ← saját sfnt/WOFF konténer-kód (TTF⇄WOFF, @font-face CSS)
│     ├─ ebook.js        ← EPUB spine-parser → szöveg/HTML
│     └─ doc.js          ← DOCX (mammoth.js) → HTML/MD/szöveg
├─ sw.js                 ← service worker: app-shell precache + offline
├─ manifest.webmanifest  ← telepíthető PWA
├─ tests/                ← Playwright smoke-tesztek (56 db, valós UI-t vezérelnek)
└─ vendor/               ← lokálisan vendorolt könyvtárak
```

Vendorolt könyvtárak: fflate 0.8.2, js-yaml 4.1.0, marked 12, turndown 7.2,
SheetJS (xlsx) 0.18.5, pdf-lib 1.17.1, pdf.js 3.11.174, heic2any 0.0.4, UTIF 3.1,
mammoth 1.8, qrcode-generator 1.4, @pdf-lib/fontkit 1.1 + Inter TTF (a PDF-hez),
@ffmpeg/ffmpeg 0.12.10 (wrapper). Mindegyik **lustán** töltődik be,
csak amikor egy konverziónak tényleg kell. A fájltípus-felismerés magic byte-ok
alapján megy, a kiterjesztés csak megerősítés.

**Kivétel:** az ffmpeg **core** (~31 MB wasm) nincs a repóban — első hang/videó-konverziónál
CDN-ről töltődik (jsdelivr → unpkg fallback), utána a böngésző cache-eli. Ha teljesen
önállóan akarod hostolni, töltsd le a
[`@ffmpeg/core@0.12.6`](https://www.npmjs.com/package/@ffmpeg/core) csomag
`dist/umd/ffmpeg-core.js` és `ffmpeg-core.wasm` fájljait a `vendor/ffmpeg-core/` mappába —
az app ezt a helyet nézi először.

## Futtatás helyben

Bármilyen statikus szerver megteszi:

```
python -m http.server 8080
# → http://localhost:8080/
```

(`file://`-ról nem fut — a fetch/worker hívások miatt szerver kell.)

## Élesítés

- **GitHub Pages:** a repóban lévő workflow (`.github/workflows/pages.yml`) minden
  `main`-re pushnál automatikusan publikál. Ha az első futás jogosultsági hibát adna:
  Settings → Pages → Source: „GitHub Actions”, majd futtasd újra a workflow-t.
- **Netlify / Cloudflare Pages:** a repó bekötése után build-parancs nélkül, gyökér
  kimenettel azonnal működik.

## Tesztek

`tests/` — Playwright-alapú smoke-tesztek headless Chromiumhoz (75 db), a valós felületet
vezérlik; a fixture-fájlokat maguk generálják. Részletek: [`tests/README.md`](tests/README.md).

## Korlátok

- A videó-átkódolás WebAssemblyben fut → a natív ffmpegnél lassabb; hosszú videóknál türelem.
- AVIF-kódolás csak Chrome/Edge; WOFF2-kibontáshoz Brotli kellene (nem támogatott).
- Jelszavas ZIP-et, RAR-t és 7z-t nem tud kibontani.
- DOCX-ből a mammoth a tartalmat hozza (címsorok, listák, táblázatok) — a pixelpontos
  elrendezést nem.
- Nagyon nagy fájloknál (több GB) a böngésző memóriája a korlát.

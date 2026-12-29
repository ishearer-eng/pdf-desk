# PDF Desk

Read PDFs in Obsidian as an open book on a large desk. Write with a pen, keep scrap work beside each spread, and collect pages into booklets.

## Install

On an iPad (or anywhere else):

1. In Obsidian, open Settings > Community plugins, turn community plugins on, then install and enable **BRAT**.
2. Open the command palette and run **BRAT: Plugins: Add a beta plugin for testing**.
3. Paste `https://github.com/ishearer-eng/pdf-desk`, choose the latest version, and add it.
4. If it is not on already, turn on PDF Desk in Settings > Community plugins.

By hand: put `main.js`, `manifest.json` and `styles.css` from the latest release in `.obsidian/plugins/pdf-desk/` inside your vault, then restart Obsidian.

## Books and slides

Portrait PDFs open like a book: two pages side by side, swipe sideways to turn. Landscape PDFs open like a flip chart: two slides stacked, swipe up to flip to the next. The first page decides which. Side notes, a column to write in beside each page, are off until you turn them on in the ⋯ menu. With them on, drag a slide sideways in Focus to reach its column.

PDF Desk opens PDFs in place of Obsidian's own viewer. To change that, use Settings > PDF Desk, or choose "Open in Obsidian's PDF viewer" in a PDF's file menu.

## Clips

With the clip tool, drag a box around part of a page. Then drag the piece onto the desk or the data sheet, or use the buttons beside it. Writing inside the box comes along. Drag a clip on the desk or a sheet with a finger, or with the select tool, to move it. Tap it to show its corners, and drag one to resize it. The corners also resize writing circled with the select tool.

## Bookmarks in Contents

The Original tab of Contents lists each bookmark under the chapter its page is in, with its colour, name and booklet. Tap one to go to that page.

## A second book

Choose Put a second PDF on the desk in the ⋯ menu. Drag its bar to move it and its corner to resize it, and swipe its pages to turn them. Writing on its pages is saved in that PDF's own notes. Clips from it are kept as pictures.

While two PDFs are open, the data sheet has tabs for both: each PDF's sheets carry its name, and the second book's have a small book beside them. What you write there is kept with that PDF.

## Data sheet

Tap Data sheet, or drag it upwards, to pull up a sheet you can write on over any page. "This PDF" is kept with the PDF's notes. "All PDFs" is one sheet for the whole vault, kept in `PDF Desk data sheet.md`. Use + to add more sheets, each with its own name and kept either with this PDF or in every PDF; the ⋯ button renames or deletes the open one. A sheet has no edges: pinch to zoom, scroll with a finger, place things anywhere, and double-tap to return to normal size. To copy writing onto a sheet, circle it with the select tool and choose Save to data sheet.

## Where your work is saved

`Paper.pdf` gets a note beside it called `Paper.desk.md`. It lists your booklets and bookmarks as links, followed by the ink. Anything you write above the PDF Desk section is kept. These files are hidden from the file list; turn on Show notes files in the file list in the plugin's settings to see them. The PDF itself is never changed. If you import a PDF that is already in your vault, it is opened instead of copied; if it has the same name but is different, you can replace the old one and keep your notes. Notes left behind by a deleted PDF are listed in the plugin's settings, where you can give them to another PDF or delete them.

## Develop

`npm install`, `npm run build`, `npm test`. The build writes `main.js`; Obsidian needs that, `manifest.json` and `styles.css`.

To release, change `version` in `manifest.json` and push to `main`. GitHub Actions tests, builds and publishes it.

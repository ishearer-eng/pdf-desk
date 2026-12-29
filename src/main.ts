import { App, FileView, Modal, FuzzySuggestModal, FuzzyMatch, Notice, Plugin, PluginSettingTab, Setting, TFile, WorkspaceLeaf, loadPdfJs, normalizePath } from 'obsidian';
// @ts-ignore plain JavaScript modules
import { mountDesk } from './desk.js';
// @ts-ignore
import { SHARED, companionPath, isBlank, merge, same, parseCompanion, patchCompanion, updateCompanion, updateShared } from './companion.js';

const VIEW = 'pdf-desk';
interface Options { side?: boolean /* notes columns beside the pages */; sideTold?: boolean; guestTold?: boolean; finger?: boolean; paper?: 'light' | 'dark' | null; greeted?: boolean; sheetTab?: string; sheetSize?: number; showNotes?: boolean /* list the notes files in the file explorer */; usual?: boolean /* leave PDFs to Obsidian's own viewer */ }

export default class PdfDesk extends Plugin {
 options: Options = {}; chosen = new WeakSet<WorkspaceLeaf>(); // tabs where the reader asked for Obsidian's own viewer

 async onload() {
  this.options = Object.assign({}, await this.loadData());
  this.registerView(VIEW, leaf => new DeskView(leaf, this));
  this.claim(); this.register(() => this.claim(false)); this.hide(); this.register(() => document.body.classList.remove('pdf-desk-hide-notes')); this.addSettingTab(new DeskSettings(this.app, this));
  this.addRibbonIcon('book-open', 'Open a PDF on the desk', () => this.pick());
  this.addCommand({ id: 'open', name: 'Open a PDF', callback: () => this.pick() });
  this.addCommand({ id: 'import', name: 'Import a PDF from this device', callback: () => this.importPdf() });
  this.addCommand({ id: 'open-current', name: 'Open the current PDF on the desk', checkCallback: checking => {
   const f = this.app.workspace.getActiveFile(); if (f?.extension.toLowerCase() != 'pdf' || this.app.workspace.getActiveViewOfType(DeskView)) return false;
   if (!checking) this.open(f); return true;
  } });
  this.registerEvent(this.app.workspace.on('file-menu', (menu, file) => {
   if (!(file instanceof TFile) || file.extension.toLowerCase() != 'pdf') return;
   menu.addItem(i => i.setTitle('Open on the desk').setIcon('book-open').setSection('open').onClick(() => this.open(file)));
   menu.addItem(i => i.setTitle('Open in Obsidian\'s PDF viewer').setIcon('file-text').setSection('open').onClick(() => { const leaf = this.app.workspace.getLeaf('tab'); this.chosen.add(leaf); void leaf.setViewState({ type: 'pdf', state: { file: file.path }, active: true }); }));
  }));
  this.app.workspace.onLayoutReady(() => {
   this.claim(); this.convert();
   for (const e of ['layout-change', 'active-leaf-change', 'file-open']) this.registerEvent(this.app.workspace.on(e as 'layout-change', () => this.convert()));
  });
  this.registerEvent(this.app.workspace.on('css-change', () => this.each(v => v.desk?.theme())));
  this.registerEvent(this.app.vault.on('modify', f => this.each(v => v.changed(f.path))));
  this.registerEvent(this.app.vault.on('create', f => this.each(v => v.changed(f.path))));
  this.registerEvent(this.app.vault.on('delete', f => { if (f instanceof TFile && f.extension.toLowerCase() == 'pdf') this.deleted(f.path); }));
  this.registerEvent(this.app.workspace.on('quit', tasks => this.each(v => { void tasks.addPromise(v.flush()); })));
  this.registerEvent(this.app.vault.on('rename', (f, old) => { if (f instanceof TFile && f.extension.toLowerCase() == 'pdf') this.follow(f, old); }));
  this.registerObsidianProtocolHandler(VIEW, p => {
   const f = p.file && this.app.vault.getAbstractFileByPath(normalizePath(p.file));
   if (f instanceof TFile) this.open(f, Number(p.page) || undefined); else new Notice('That PDF is not in this vault.');
  });
 }

 // Which view opens a PDF tapped in the file list or reached by a link. Obsidian has no public call for replacing
 // its own viewer, so check that the parts we rely on are there, and always hand PDFs back when the plugin stops.
 claim(on = !this.options.usual) {
  const reg = (this.app as any).viewRegistry, to = on ? VIEW : 'pdf';
  if (typeof reg?.unregisterExtensions != 'function' || typeof reg.registerExtensions != 'function') return;
  const now = reg.getTypeByExtension?.('pdf'); if (now == to || now && now != 'pdf' && now != VIEW) return; // another plugin has it
  try { reg.unregisterExtensions(['pdf']); reg.registerExtensions(['pdf'], to); } catch (e) { console.error(e); }
 }

 // Tabs can still arrive in Obsidian's viewer: ones left open from before, or reached with Back. Move them to the desk in place.
 convert() {
  if (this.options.usual) return;
  for (const leaf of this.app.workspace.getLeavesOfType('pdf')) {
   const file = leaf.getViewState().state?.file; if (!file || this.chosen.has(leaf) || (leaf as any).isDeferred) continue; // sleeping tabs are moved when they wake
   void leaf.setViewState({ type: VIEW, state: { file }, popstate: true } as any); // popstate: replace this step in the tab's history, so Back keeps working
  }
 }

 // Keep the notes files out of the file list. They stay in the vault, so sync, search and links still work.
 hide() { document.body.classList.toggle('pdf-desk-hide-notes', !this.options.showNotes); }

 views() { return this.app.workspace.getLeavesOfType(VIEW).map(l => l.view).filter((v): v is DeskView => v instanceof DeskView); }
 each(f: (v: DeskView) => void) { this.views().forEach(f); }

 pick() { new PdfPicker(this.app, this).open(); }

 async open(file: TFile, page?: number) {
  const { workspace } = this.app, had = workspace.getLeavesOfType(VIEW).find(l => l.view instanceof DeskView && l.view.file == file);
  if (had) { await workspace.revealLeaf(had); if (page) (had.view as DeskView).goto(page); return; }
  const now = workspace.getActiveViewOfType(FileView), leaf = workspace.getLeaf(now && now.file != file && !(now instanceof DeskView) ? 'tab' : false);
  await leaf.setViewState({ type: VIEW, state: { file: file.path }, active: true }, page ? { page } : undefined); await workspace.revealLeaf(leaf);
 }

 importPdf() {
  const input = createEl('input', { type: 'file', attr: { accept: 'application/pdf,.pdf' } });
  input.onchange = async () => {
   const f = input.files?.[0]; if (!f) return;
   try { const bytes = await f.arrayBuffer(); await this.bring(/\.pdf$/i.test(f.name) ? f.name : f.name + '.pdf', bytes); }
   catch (e) { console.error(e); new Notice('That PDF could not be added to the vault.'); }
  };
  input.click();
 }

  // Add a PDF to the vault. If one of that name is there already, do not quietly make a second copy that has none of its notes.
 async bring(name: string, bytes: ArrayBuffer) {
  const { vault } = this.app, twins = vault.getFiles().filter(q => q.name.toLowerCase() == name.toLowerCase());
  for (const q of twins) if (q.stat.size == bytes.byteLength && alike(await vault.readBinary(q), bytes)) { new Notice(`${q.name} is already in your vault, so it was opened instead of being copied.`); return this.open(q); }
  if (twins.length == 1) { const how = await new Promise<string>(done => new TwinModal(this.app, twins[0], done).open()); if (!how) return; if (how == 'replace') { await vault.modifyBinary(twins[0], bytes); return this.open(twins[0]); } }
  await this.open(await vault.createBinary(await this.app.fileManager.getAvailablePathForAttachment(name, this.app.workspace.getActiveFile()?.path), bytes));
 }

 // Notes whose PDF is gone. They are hidden from the file list, so the settings list them.
 leftovers() {
  const files = this.app.vault.getFiles(), have = new Set(files.filter(f => f.extension.toLowerCase() == 'pdf').map(f => companionPath(f.path).toLowerCase()));
  return files.filter(f => f.path.endsWith('.desk.md') && !have.has(f.path.toLowerCase()));
 }
 private gone: string[] = []; private goneT = 0;
 private deleted(path: string) { // a sync service may delete a file only to put it back, so look again before saying anything
  this.gone.push(path); window.clearTimeout(this.goneT);
  this.goneT = window.setTimeout(() => {
   const { vault } = this.app, lost = this.gone.filter(p => !vault.getAbstractFileByPath(p)); this.gone = []; for (const p of lost) this.app.saveLocalStorage('pdf-desk:' + p, null);
   const kept = lost.filter(p => vault.getAbstractFileByPath(companionPath(p))); if (kept.length) new Notice(`Your PDF Desk notes for ${kept.length == 1 ? kept[0].split('/').pop() : kept.length + ' deleted PDFs'} are still here. Give them to another PDF, or delete them, in Settings, PDF Desk.`, 12000);
  }, 3000);
 }
 // Give leftover notes to another PDF, joining them with any it has.
 async give(notes: TFile, pdf: TFile) {
  const { vault } = this.app, to = companionPath(pdf.path), had = vault.getAbstractFileByPath(to); this.each(v => v.file == pdf && v.desk?.flush()); await Promise.all(this.views().map(v => v.flush()));
  const from = parseCompanion(await vault.read(notes)); if (!from) throw new Error('These notes hold nothing that PDF Desk can read');
  if (had instanceof TFile) {
   const now = parseCompanion(await vault.read(had)); if (now?.ink.length && !!now.up != !!from.up) throw new Error('One of these PDFs is slides and the other is not');
   await vault.process(had, text => updateCompanion(text, merge(null, { ...from, titles: undefined }, parseCompanion(text)), pdf.path)); await vault.trash(notes, true);
  } else { await this.app.fileManager.renameFile(notes, to); await vault.process(notes, text => updateCompanion(text, from, pdf.path)); }
  this.each(v => void v.changed(to));
 }

 // Renaming or moving a PDF takes its notes file along.
 async follow(pdf: TFile, old: string) {
  const at = this.app.loadLocalStorage('pdf-desk:' + old); if (at != null) { this.app.saveLocalStorage('pdf-desk:' + pdf.path, at); this.app.saveLocalStorage('pdf-desk:' + old, null); }
  const views: DeskView[] = []; this.each(v => { if (v.file == pdf) views.push(v); });
  const from = this.app.vault.getAbstractFileByPath(companionPath(old)), to = companionPath(pdf.path);
  if (from instanceof TFile && !this.app.vault.getAbstractFileByPath(to)) try { await this.app.fileManager.renameFile(from, to); } catch (e) { console.error(e); new Notice(`The notes for ${pdf.name} could not be moved with it. They are still in ${from.path}.`, 10000); }
  views.forEach(v => v.desk?.rename?.(pdf.basename)); this.each(v => v.desk?.secondMoved?.(old, pdf.path, pdf.basename));
 }

 saveOptions(o: Options) { const next = { ...this.options, ...o }; if (JSON.stringify(next) == JSON.stringify(this.options)) return; this.options = next; void this.saveData(next); }
}

function alike(p: ArrayBuffer, q: ArrayBuffer) { const a = new Uint8Array(p), b = new Uint8Array(q); if (a.length != b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] != b[i]) return false; return true; }

class DeskView extends FileView {
 desk: any = null; private written: string | null = null; private sharedText: string | null = null; private sharedLocked = false; private queue: Promise<void> = Promise.resolve(); private page?: number; private ready = false; private turn = 0; private pdf = ''; private locked = false; private owed = new Map<string, any>(); private reloadT = 0;
 constructor(leaf: WorkspaceLeaf, private plugin: PdfDesk) { super(leaf); this.navigation = true; }
 getViewType() { return VIEW; }
 getIcon() { return 'book-open'; }
 getDisplayText() { return this.file?.basename ?? 'PDF Desk'; }
 canAcceptExtension(ext: string) { return ext == 'pdf'; }

 setEphemeralState(state: any) {
  super.setEphemeralState(state); const n = state?.page ?? Number(/page=(\d+)/.exec(state?.subpath ?? '')?.[1]); if (n) this.goto(n);
 }
 goto(n: number) { if (this.ready) this.desk?.goto(n); else this.page = n; }

 private notes() { const f = this.app.vault.getAbstractFileByPath(companionPath(this.file!.path)); return f instanceof TFile ? f : null; }

 async onLoadFile(file: TFile) {
  const me = ++this.turn, { app, plugin } = this; this.contentEl.empty(); this.written = null; this.locked = false; this.ready = false; this.owed.clear();
  const pane = this.contentEl.createDiv(), desk = this.desk = mountDesk(pane, {
   isDark: () => document.body.classList.contains('theme-dark'),
   options: () => plugin.options, saveOptions: (o: Options) => plugin.saveOptions(o),
   save: (data: any, base: any) => this.keep(companionPath(file.path), base, from => this.write(file, data, from)),
   saveShared: (data: any, base: any) => this.keep(SHARED, base, from => this.writeShared(data, from)),
   savePosition: (spread: number) => app.saveLocalStorage('pdf-desk:' + file.path, { spread }) /* Obsidian drops a bare 0 */,
   pick: () => plugin.pick(),
   pickSecond: () => new PdfPicker(app, plugin, f => { if (f == this.file) new Notice('That PDF is already open here.'); else void this.desk?.addSecond(f.path); }).open(),
   loadSecond: async (path: string) => {
    const all = app.vault.getFiles().filter(q => q.name == path.split('/').pop()), f = app.vault.getAbstractFileByPath(path) ?? (all.length == 1 ? all[0] : null); // it may have been moved while this PDF was closed
    if (!(f instanceof TFile)) throw new Error('Not in this vault'); path = f.path; const notes = app.vault.getAbstractFileByPath(companionPath(path)); let data = null, locked = false;
    if (notes instanceof TFile) try { data = parseCompanion(await app.vault.read(notes)); } catch (e) { console.error(e); locked = true; }
    const [lib, bytes] = await Promise.all([loadPdfJs(), app.vault.readBinary(f)]); return { pdf: await lib.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false }).promise, name: f.basename, path, data, locked };
   },
   saveSecond: (path: string, change: any) => this.keep(companionPath(path), change.was, was => this.patch(path, { ...change, was })),
   copyLink: async (page: number, label: string) => {
    const url = `obsidian://pdf-desk?vault=${encodeURIComponent(app.vault.getName())}&file=${encodeURIComponent(file.path)}&page=${page}`.replace(/[()]/g, c => (c == '(' ? '%28' : '%29'));
    await navigator.clipboard.writeText(`[${file.basename.replace(/[[\]]/g, '')}, ${label}](${url})`); new Notice('Link copied. Paste it into any note.');
   },
   openNotes: async () => { await this.queue; const f = this.notes(); if (f) await app.workspace.getLeaf('tab').openFile(f); else new Notice('Nothing to show yet. The notes file is created when you first write or bookmark.'); },
  });
  try {
   const notes = this.notes(); let data = null;
   if (notes) try { this.written = await app.vault.read(notes); data = parseCompanion(this.written); } catch (e) { console.error(e); this.locked = true; new Notice(`${notes.name} could not be read, so nothing you write now will be saved. ${(e as Error).message}.`, 0); }
   const sheet = this.sheet(); let shared: any = null; this.sharedText = null; this.sharedLocked = false;
   if (sheet) try { this.sharedText = await app.vault.read(sheet); shared = parseCompanion(this.sharedText); } catch (e) { console.error(e); this.sharedLocked = true; new Notice(`${SHARED} could not be read, so changes to the shared data sheet will not be saved. ${(e as Error).message}.`, 0); }
   const [lib, bytes] = await Promise.all([loadPdfJs(), app.vault.readBinary(file)]);
   const pdf = await lib.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false }).promise;
   if (me != this.turn) return void pdf.destroy();
   const at = app.loadLocalStorage('pdf-desk:' + file.path); await desk.open(pdf, file.basename, data, at?.spread ?? -1, this.page, shared); this.page = undefined; if (me == this.turn) { this.ready = true; await this.changed(companionPath(file.path)); await this.changed(SHARED); } // either may have changed while the PDF was opening
  } catch (e) {
   console.error(e); if (me == this.turn) desk.fail((e as Error).name == 'PasswordException' ? 'This PDF needs a password, which PDF Desk cannot ask for yet.' : 'This file could not be opened as a PDF.');
  }
 }

 async onUnloadFile(file: TFile) { window.clearTimeout(this.reloadT); this.turn++; this.ready = false; this.desk?.destroy(); this.desk = null; await this.queue; await this.tidy(file); await super.onUnloadFile(file); }
 async flush() { this.desk?.flush(); await this.queue; }

 // The PDF itself was replaced, for example by a newer version. Show that one, with the same notes.
 private reload() {
  window.clearTimeout(this.reloadT); this.reloadT = window.setTimeout(async () => {
   const file = this.file; if (!file || !this.ready) return; if (this.desk?.busy()) return this.reload(); this.turn++; this.ready = false; this.desk?.destroy(); this.desk = null; await this.queue; if (this.file == file) await this.onLoadFile(file);
  }, 1500);
 }

 // Leave no empty notes file behind once everything in it has been erased, unless you wrote something of your own there.
 private async tidy(file: TFile) {
  if (this.locked || this.owed.size || this.plugin.views().some(v => v != this && v.desk && (v.file == file || v.desk.second() == file.path))) return;
  const f = this.app.vault.getAbstractFileByPath(companionPath(file.path)); if (f instanceof TFile) try { if (isBlank(await this.app.vault.read(f))) await this.app.vault.delete(f); } catch (e) { console.error(e); }
 }

 // Save in turn. If one fails, the next compares with what the file was last known to hold, not with what should have been saved.
 // Answers null, or what to go back to; the desk then tries again.
 private keep(path: string, base: any, work: (from: any) => Promise<void>): Promise<{ base: any } | null> {
  const done = this.queue.then(async () => {
   const again = this.owed.has(path), from = again ? this.owed.get(path) : base;
   try { await work(from); this.owed.delete(path); if (again) new Notice('Saved.'); return null; }
   catch (e) { this.owed.set(path, from); if (!again) { console.error(e); new Notice(`Your latest changes could not be saved to ${path}. ${(e as Error).message}. PDF Desk will keep trying while this tab is open.`, 10000); } return { base: from }; }
  });
  this.queue = done.then(() => {}); return done;
 }

 private async write(file: TFile, data: any, base: any) {
  if (this.locked) throw new Error('The notes file could not be read');
  const { vault } = this.app, path = companionPath(file.path), old = vault.getAbstractFileByPath(path);
   if (old instanceof TFile) {
    let all = data; await vault.process(old, text => { all = merge(base, data, parseCompanion(text)); return (this.written = updateCompanion(text, all, file.path)); });
    if (!same(all, data) && this.file == file) this.desk?.adopt(all); // it held something the desk has not seen
   }
   else if (data.ink.length || data.lists.length || data.marks.length || data.sheets.length || data.guest) { this.written = updateCompanion('', data, file.path); await vault.create(path, this.written!); }
 }

 // Writing on the second book goes into that book's own notes.
 private async patch(pdf: string, change: any) {
  const { vault } = this.app, path = companionPath(pdf), old = vault.getAbstractFileByPath(path);
  if (old instanceof TFile) await vault.process(old, text => patchCompanion(text, change, pdf)); else if (change.now.ink.length || change.now.sheets.length) await vault.create(path, patchCompanion('', change, pdf));
 }

 private sheet() { const f = this.app.vault.getAbstractFileByPath(SHARED); return f instanceof TFile ? f : null; }
 private async writeShared(data: any, base: any) {
  if (this.sharedLocked) throw new Error('The shared data sheet could not be read'); const f = this.sheet();
   if (f) { let all = data; await this.app.vault.process(f, text => { all = merge(base, data, parseCompanion(text)); return (this.sharedText = updateShared(text, all)); }); if (!same(all, data)) this.desk?.adoptShared(all); }
   else if (data.ink.length || data.sheets.length) { this.sharedText = updateShared('', data); await this.app.vault.create(SHARED, this.sharedText!); }
 }

 // Someone else changed the notes file: another device through sync, another pane, or you.
 async changed(path: string) {
  if (!this.ready) return; if (path == this.file?.path) return this.reload();
  if (path == SHARED && this.desk) {
   await this.queue; const f = this.sheet(); if (!f) return; const text = await this.app.vault.read(f); if (text == this.sharedText || !this.desk) return;
   try { const data = parseCompanion(text); this.sharedText = text; this.sharedLocked = false; if (data) this.desk.adoptShared(data); } catch (e) { console.error(e); }
   return;
  }
  const second = this.desk?.second(); if (second && path == companionPath(second)) {
   await this.queue; const f = this.app.vault.getAbstractFileByPath(path); if (f instanceof TFile) try { this.desk?.adoptSecond(second, parseCompanion(await this.app.vault.read(f))); } catch (e) { console.error(e); }
   return;
  }
  if (!this.file || !this.desk || path != companionPath(this.file.path)) return; const f = this.notes(); if (!f) return;
  await this.queue; const text = await this.app.vault.read(f); if (text == this.written || !this.desk) return;
  try { const data = parseCompanion(text); this.written = text; this.locked = false; if (data) this.desk.adopt(data); } catch (e) { console.error(e); }
 }
}

class DeskSettings extends PluginSettingTab {
 constructor(app: App, private plugin: PdfDesk) { super(app, plugin); }
 display() {
  this.containerEl.empty();
  new Setting(this.containerEl).setName('Open PDFs on the desk').setDesc('Use PDF Desk whenever you tap a PDF or a link to one. When this is off, PDFs open in Obsidian\'s own viewer.')
   .addToggle(t => t.setValue(!this.plugin.options.usual).onChange(v => { this.plugin.saveOptions({ usual: !v }); this.plugin.claim(); this.plugin.convert(); }));
  new Setting(this.containerEl).setName('Show notes files in the file list').setDesc('PDF Desk keeps your writing, bookmarks and data sheets in notes beside your PDFs. They are hidden from the file list to keep it tidy.')
   .addToggle(t => t.setValue(!!this.plugin.options.showNotes).onChange(v => { this.plugin.saveOptions({ showNotes: v }); this.plugin.hide(); }));
  const left = this.plugin.leftovers(); if (!left.length) return;
  new Setting(this.containerEl).setName('Notes without a PDF').setDesc('The PDFs these belonged to have been deleted, or renamed outside Obsidian.').setHeading();
  for (const f of left) { let sure = false; new Setting(this.containerEl).setName(f.name.replace(/\.desk\.md$/, '')).setDesc(f.path)
   .addButton(b => b.setButtonText('Give to a PDF…').onClick(() => new PdfPicker(this.app, this.plugin, async pdf => { try { await this.plugin.give(f, pdf); new Notice(`The notes now belong to ${pdf.name}.`); } catch (e) { console.error(e); new Notice(`The notes were not moved. ${(e as Error).message}.`, 8000); } this.display(); }).open()))
   .addButton(b => b.setButtonText('Delete').onClick(async () => { if (!sure) { sure = true; b.setButtonText('Delete these notes?').setWarning(); return; } await this.app.vault.trash(f, true); this.display(); })); }
 }
}

// An imported PDF has the name of one that is in the vault, but is not the same.
class TwinModal extends Modal {
 private how = '';
 constructor(app: App, private twin: TFile, private done: (how: string) => void) { super(app); }
 onOpen() {
  this.setTitle(`You already have ${this.twin.name}`); this.contentEl.createEl('p', { text: 'If this is a newer version, replace the old one and your writing, bookmarks and data sheets stay with it. If it is a different PDF, keep both.' });
  const pick = (how: string) => () => { this.how = how; this.close(); };
  new Setting(this.contentEl).addButton(b => b.setButtonText('Keep both').onClick(pick('both'))).addButton(b => b.setButtonText('Replace, keep my notes').setCta().onClick(pick('replace')));
 }
 onClose() { this.contentEl.empty(); this.done(this.how); }
}

class PdfPicker extends FuzzySuggestModal<TFile | null> {
 constructor(app: App, private plugin: PdfDesk, private then?: (f: TFile) => void) { super(app); this.setPlaceholder('Choose a PDF'); }
 getItems() { return [...(this.then ? [] : [null]), ...this.app.vault.getFiles().filter(f => f.extension.toLowerCase() == 'pdf').sort((a, b) => b.stat.mtime - a.stat.mtime)]; }
 getItemText(f: TFile | null) { return f ? f.path : 'Import from this device…'; }
 renderSuggestion(m: FuzzyMatch<TFile | null>, el: HTMLElement) { super.renderSuggestion(m, el); }
 onChooseItem(f: TFile | null) { if (f && this.then) this.then(f); else if (f) void this.plugin.open(f); else this.plugin.importPdf(); }
}

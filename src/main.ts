import { App, FileView, FuzzySuggestModal, FuzzyMatch, Notice, Plugin, PluginSettingTab, Setting, TFile, WorkspaceLeaf, loadPdfJs, normalizePath } from 'obsidian';
// @ts-ignore plain JavaScript modules
import { mountDesk } from './desk.js';
// @ts-ignore
import { SHARED, companionPath, merge, same, parseCompanion, patchCompanion, updateCompanion, updateShared } from './companion.js';

const VIEW = 'pdf-desk';
interface Options { side?: boolean /* notes columns beside the pages */; sideTold?: boolean; finger?: boolean; paper?: 'light' | 'dark' | null; greeted?: boolean; sheetTab?: string; sheetSize?: number; showNotes?: boolean /* list the notes files in the file explorer */; usual?: boolean /* leave PDFs to Obsidian's own viewer */ }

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

 each(f: (v: DeskView) => void) { for (const l of this.app.workspace.getLeavesOfType(VIEW)) if (l.view instanceof DeskView) f(l.view); }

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
   try {
    const path = await this.app.fileManager.getAvailablePathForAttachment(/\.pdf$/i.test(f.name) ? f.name : f.name + '.pdf', this.app.workspace.getActiveFile()?.path);
    await this.open(await this.app.vault.createBinary(path, await f.arrayBuffer()));
   } catch (e) { console.error(e); new Notice('That PDF could not be added to the vault.'); }
  };
  input.click();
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

class DeskView extends FileView {
 desk: any = null; private written: string | null = null; private sharedText: string | null = null; private sharedLocked = false; private queue: Promise<void> = Promise.resolve(); private page?: number; private ready = false; private turn = 0; private pdf = ''; private locked = false;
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
  const me = ++this.turn, { app, plugin } = this; this.contentEl.empty(); this.written = null; this.locked = false; this.ready = false;
  const pane = this.contentEl.createDiv(), desk = this.desk = mountDesk(pane, {
   isDark: () => document.body.classList.contains('theme-dark'),
   options: () => plugin.options, saveOptions: (o: Options) => plugin.saveOptions(o),
   save: (data: any, base: any) => { this.queue = this.queue.then(() => this.write(file, data, base)); },
   saveShared: (data: any, base: any) => { this.queue = this.queue.then(() => this.writeShared(data, base)); },
   savePosition: (spread: number) => app.saveLocalStorage('pdf-desk:' + file.path, { spread }) /* Obsidian drops a bare 0 */,
   pick: () => plugin.pick(),
   pickSecond: () => new PdfPicker(app, plugin, f => { if (f == this.file) new Notice('That PDF is already open here.'); else void this.desk?.addSecond(f.path); }).open(),
   loadSecond: async (path: string) => {
    const f = app.vault.getAbstractFileByPath(path); if (!(f instanceof TFile)) throw new Error('Not in this vault'); const notes = app.vault.getAbstractFileByPath(companionPath(path)); let data = null, locked = false;
    if (notes instanceof TFile) try { data = parseCompanion(await app.vault.read(notes)); } catch (e) { console.error(e); locked = true; }
    const [lib, bytes] = await Promise.all([loadPdfJs(), app.vault.readBinary(f)]); return { pdf: await lib.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false }).promise, name: f.basename, data, locked };
   },
   saveSecond: (path: string, change: any) => { this.queue = this.queue.then(() => this.patch(path, change)); },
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

 async onUnloadFile(file: TFile) { this.turn++; this.ready = false; this.desk?.destroy(); this.desk = null; await this.queue; await super.onUnloadFile(file); }

 private async write(file: TFile, data: any, base: any) {
  if (this.locked) return;
  const { vault } = this.app, path = companionPath(file.path), old = vault.getAbstractFileByPath(path);
  try {
   if (old instanceof TFile) {
    let all = data; await vault.process(old, text => { all = merge(base, data, parseCompanion(text)); return (this.written = updateCompanion(text, all, file.path)); });
    if (!same(all, data) && this.file == file) this.desk?.adopt(all); // it held something the desk has not seen
   }
   else if (data.ink.length || data.lists.length || data.marks.length || data.sheets.length || data.guest) { this.written = updateCompanion('', data, file.path); await vault.create(path, this.written!); }
  } catch (e) { console.error(e); new Notice(`Your latest changes to ${file.name} were not saved. ${(e as Error).message}.`, 10000); }
 }

 // Writing on the second book goes into that book's own notes.
 private async patch(pdf: string, change: any) {
  const { vault } = this.app, path = companionPath(pdf), old = vault.getAbstractFileByPath(path);
  try { if (old instanceof TFile) await vault.process(old, text => patchCompanion(text, change, pdf)); else if (change.now.ink.length || change.now.sheets.length) await vault.create(path, patchCompanion('', change, pdf)); }
  catch (e) { console.error(e); new Notice(`Your latest changes to ${pdf} were not saved. ${(e as Error).message}.`, 10000); }
 }

 private sheet() { const f = this.app.vault.getAbstractFileByPath(SHARED); return f instanceof TFile ? f : null; }
 private async writeShared(data: any, base: any) {
  if (this.sharedLocked) return; const f = this.sheet();
  try {
   if (f) { let all = data; await this.app.vault.process(f, text => { all = merge(base, data, parseCompanion(text)); return (this.sharedText = updateShared(text, all)); }); if (!same(all, data)) this.desk?.adoptShared(all); }
   else if (data.ink.length || data.sheets.length) { this.sharedText = updateShared('', data); await this.app.vault.create(SHARED, this.sharedText!); }
  } catch (e) { console.error(e); new Notice(`The shared data sheet was not saved. ${(e as Error).message}.`, 10000); }
 }

 // Someone else changed the notes file: another device through sync, another pane, or you.
 async changed(path: string) {
  if (!this.ready) return;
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
 }
}

class PdfPicker extends FuzzySuggestModal<TFile | null> {
 constructor(app: App, private plugin: PdfDesk, private then?: (f: TFile) => void) { super(app); this.setPlaceholder('Choose a PDF'); }
 getItems() { return [...(this.then ? [] : [null]), ...this.app.vault.getFiles().filter(f => f.extension.toLowerCase() == 'pdf').sort((a, b) => b.stat.mtime - a.stat.mtime)]; }
 getItemText(f: TFile | null) { return f ? f.path : 'Import from this device…'; }
 renderSuggestion(m: FuzzyMatch<TFile | null>, el: HTMLElement) { super.renderSuggestion(m, el); }
 onChooseItem(f: TFile | null) { if (f && this.then) this.then(f); else if (f) void this.plugin.open(f); else this.plugin.importPdf(); }
}

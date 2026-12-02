const { BrowserWindow, ipcMain, shell } = require('electron');
const { mkdirSync } = require('node:fs');
const { join } = require('node:path');

function createKnowledgeWindow(app, onOpenChange, onComplete) {
  let window;
  let db;

  function database() {
    if (!db) {
      const directory = app.getPath('userData');
      mkdirSync(directory, { recursive: true });
      const { openKnowledgeDatabase } = require('./database.cjs');
      db = openKnowledgeDatabase(join(directory, 'heritage.sqlite'));
    }
    return db;
  }

  function handle(channel, callback) {
    ipcMain.handle(channel, (event, ...args) => {
      if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) {
        throw new Error('Invalid encyclopedia sender');
      }
      return callback(...args);
    });
  }

  handle('knowledge:list', filters => database().list(filters));
  handle('knowledge:detail', id => database().detail(id));
  handle('knowledge:submit', (id, answers) => {
    const result = database().submit(id, answers);
    if (result.firstCompletion) onComplete();
    return result;
  });
  handle('knowledge:source', id => {
    const url = new URL(database().sourceUrl(id));
    if (url.protocol !== 'https:' || !['ich.unesco.org', 'www.ihchina.cn'].includes(url.host)) throw new Error('Unapproved source');
    return shell.openExternal(url.href);
  });

  app.on('will-quit', () => db?.close());
  return {
    open() {
      if (window) {
        if (window.isMinimized()) window.restore();
        window.focus();
        return;
      }
      window = new BrowserWindow({
        width: 1010, height: 740, minWidth: 430, minHeight: 460,
        backgroundColor: '#fff8ef', title: '艺知伴 · 非遗百科',
        autoHideMenuBar: true,
        webPreferences: {
          preload: join(__dirname, 'preload.cjs'),
          contextIsolation: true, nodeIntegration: false, sandbox: true
        }
      });
      window.setMenu(null);
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      window.webContents.on('will-navigate', event => event.preventDefault());
      window.on('closed', () => { window = null; onOpenChange(false); });
      onOpenChange(true);
      window.loadFile(join(__dirname, 'index.html')).catch(error => console.error('Unable to load encyclopedia', error));
    }
  };
}
module.exports = { createKnowledgeWindow };

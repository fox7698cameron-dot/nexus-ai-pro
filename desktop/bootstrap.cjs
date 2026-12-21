// Restricted desktop client: hosted web UI, no renderer access to OS APIs.
const { app, BrowserWindow, dialog, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

function connection() {
  let configured = process.env.NEXUS_DESKTOP_URL;
  if (!configured) {
    const file = path.join(__dirname, 'connection.json');
    if (fs.existsSync(file)) configured = JSON.parse(fs.readFileSync(file, 'utf8')).url;
  }
  const dev = !app.isPackaged && process.argv.includes('--dev');
  const url = new URL(configured || (dev ? 'http://127.0.0.1:5173/' : ''));
  const local = dev && url.protocol === 'http:' && ['127.0.0.1','localhost'].includes(url.hostname);
  if ((!local && url.protocol !== 'https:') || url.username || url.password) throw new Error('Configure a trusted HTTPS application URL.');
  return url;
}

function createWindow(url) {
  const win = new BrowserWindow({
    width: 1280, height: 900, minWidth: 500, minHeight: 480,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true }
  });
  const allow = (_event, next) => {
    try { if (new URL(next).origin !== url.origin) _event.preventDefault(); }
    catch { _event.preventDefault(); }
  };
  win.webContents.on('will-navigate', allow);
  win.webContents.on('will-redirect', allow);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.loadURL(url.href).catch(() => {
    dialog.showErrorBox('Nexus AI Pro', 'The configured application endpoint could not be loaded. Check the backend and HTTPS configuration.');
  });
}
app.whenReady().then(() => {
  let url;
  try { url = connection(); }
  catch { dialog.showErrorBox('Nexus AI Pro', 'Set NEXUS_DESKTOP_URL to your trusted HTTPS application URL before packaging, or run npm run dev for local development.'); app.quit(); return; }
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  createWindow(url);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(url); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

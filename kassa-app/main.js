const { app, BrowserWindow, Menu, ipcMain, session } = require('electron');
const path = require('path');

// Sayt manzili. Kerak bo'lsa: Kassa.exe --url=https://boshqa-manzil
const urlArg = process.argv.find((a) => a.startsWith('--url='));
const START_URL = urlArg ? urlArg.slice(6) : 'https://www.elektron-savdo.uz/admin';
const ORIGIN = new URL(START_URL).origin;

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  mainWindow.maximize();
  mainWindow.loadURL(START_URL);

  // Chek oynalari (window.open) ruxsat etiladi va ularda print() jim ishlaydi.
  mainWindow.webContents.setWindowOpenHandler(() => ({
    action: 'allow',
    overrideBrowserWindowOptions: {
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, 'preload-print.js'),
        contextIsolation: false,
        nodeIntegration: false,
        sandbox: false,
      },
    },
  }));

  mainWindow.on('closed', () => { mainWindow = null; });
}

// Chop etish: dialogsiz, asosiy (default) printerga.
ipcMain.on('silent-print', (event) => {
  event.sender.print({ silent: true, printBackground: true }, (ok, reason) => {
    if (!ok) console.error('Print failed:', reason);
  });
});

Menu.setApplicationMenu(null);

app.whenReady().then(() => {
  // Kamera (telefon/skaner) va shunga o'xshash ruxsatlar faqat o'z saytimiz uchun.
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => {
    cb(wc.getURL().startsWith(ORIGIN) && ['media', 'fullscreen', 'clipboard-sanitized-write'].includes(permission));
  });
  createWindow();
});

app.on('window-all-closed', () => app.quit());

'use strict';

const path = require('node:path');
const { app, BrowserWindow, Menu, ipcMain, clipboard } = require('electron');

const APP_ID = 'com.local.calculator';
const APP_TITLE = '计算器';
const MAX_CLIPBOARD_LENGTH = 100000;

let mainWindow = null;

function registerIpcHandlers() {
  ipcMain.handle('window:set-always-on-top', (event, flag) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) return false;
    mainWindow.setAlwaysOnTop(flag === true);
    return mainWindow.isAlwaysOnTop();
  });

  ipcMain.handle('window:get-always-on-top', () => {
    return mainWindow ? mainWindow.isAlwaysOnTop() : false;
  });

  ipcMain.handle('clipboard:read', async () => {
    try {
      const text = await clipboard.readText();
      return typeof text === 'string' ? text : '';
    } catch {
      return '';
    }
  });

  ipcMain.handle('clipboard:write', async (event, text) => {
    if (typeof text !== 'string') return false;
    try {
      await clipboard.writeText(text.slice(0, MAX_CLIPBOARD_LENGTH));
      return true;
    } catch {
      return false;
    }
  });
}

// 打包后使用与安装包快捷方式一致的 AppUserModelID，任务栏分组/固定才正常。
if (process.platform === 'win32') {
  app.setAppUserModelId(APP_ID);
}

// 只允许运行一个实例；重复启动时聚焦已有窗口。
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  function createWindow() {
    mainWindow = new BrowserWindow({
      width: 340,
      height: 640,
      useContentSize: true,
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      center: true,
      show: false,
      title: APP_TITLE,
      backgroundColor: '#eef1f6',
      icon: path.join(__dirname, 'renderer', 'assets', 'icon.png'),
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        devTools: !app.isPackaged,
      },
    });

    // 去掉默认菜单栏及其快捷键（如 Ctrl+R 刷新）。
    mainWindow.setMenu(null);

    // 本应用只展示本地页面：禁止打开新窗口和跳转。
    mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    mainWindow.webContents.on('will-navigate', (event) => {
      event.preventDefault();
    });

    mainWindow.once('ready-to-show', () => {
      mainWindow.show();
    });

    mainWindow.on('closed', () => {
      mainWindow = null;
    });

    mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  }

  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    registerIpcHandlers();
    Menu.setApplicationMenu(null);
    createWindow();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}

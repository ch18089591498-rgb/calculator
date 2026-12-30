'use strict';

const path = require('node:path');
const { app, BrowserWindow, Menu } = require('electron');

const APP_ID = 'com.local.calculator';
const APP_TITLE = '计算器';

// 打包后使用与安装包快捷方式一致的 AppUserModelID，任务栏分组/固定才正常。
if (process.platform === 'win32') {
  app.setAppUserModelId(APP_ID);
}

// 只允许运行一个实例；重复启动时聚焦已有窗口。
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  let mainWindow = null;

  function createWindow() {
    mainWindow = new BrowserWindow({
      width: 320,
      height: 480,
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
    Menu.setApplicationMenu(null);
    createWindow();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}

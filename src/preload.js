'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const MAX_CLIPBOARD_LENGTH = 100000;

contextBridge.exposeInMainWorld('calculatorApp', {
  setAlwaysOnTop(flag) {
    return ipcRenderer
      .invoke('window:set-always-on-top', flag === true)
      .then((value) => value === true);
  },

  getAlwaysOnTop() {
    return ipcRenderer
      .invoke('window:get-always-on-top')
      .then((value) => value === true);
  },

  readClipboard() {
    return ipcRenderer
      .invoke('clipboard:read')
      .then((value) => (typeof value === 'string' ? value : ''));
  },

  writeClipboard(text) {
    if (typeof text !== 'string') {
      return Promise.resolve(false);
    }
    return ipcRenderer
      .invoke('clipboard:write', text.slice(0, MAX_CLIPBOARD_LENGTH))
      .then((value) => value === true);
  },
});

// Runs inside receipt popup windows: turn window.print() into a silent print.
const { ipcRenderer } = require('electron');
window.print = () => { ipcRenderer.send('silent-print'); };

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('heritage', {
  list: filters => ipcRenderer.invoke('knowledge:list', filters),
  detail: id => ipcRenderer.invoke('knowledge:detail', id),
  submit: (id, answers) => ipcRenderer.invoke('knowledge:submit', id, answers),
  openSource: id => ipcRenderer.invoke('knowledge:source', id)
});

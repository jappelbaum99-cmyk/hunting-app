// Exposes a small, fixed API to the hub UI. The UI never gets direct Node access.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hub', {
  loadData: () => ipcRenderer.invoke('hub:loadData'),
  saveData: (json) => ipcRenderer.invoke('hub:saveData', json),
  backupData: () => ipcRenderer.invoke('hub:backupData'),
  dataPath: () => ipcRenderer.invoke('hub:dataPath'),
  saveImage: (name, bytes) => ipcRenderer.invoke('hub:saveImage', name, bytes),
  loadImage: (name) => ipcRenderer.invoke('hub:loadImage', name),
  getTile: (url, options) => ipcRenderer.invoke('hub:getTile', url, options),
  cancelTile: (requestId) => ipcRenderer.invoke('hub:cancelTile', requestId),
  tileCacheInfo: () => ipcRenderer.invoke('hub:tileCacheInfo'),
  clearTileCache: () => ipcRenderer.invoke('hub:clearTileCache'),
  showDataFolder: () => ipcRenderer.invoke('hub:showDataFolder'),
  listBackups: () => ipcRenderer.invoke('hub:listBackups'),
  backupNow: () => ipcRenderer.invoke('hub:backupNow'),
  restoreBackup: (name) => ipcRenderer.invoke('hub:restoreBackup', name),
  backupFolder: () => ipcRenderer.invoke('hub:backupFolder'),
  pickBackupFolder: () => ipcRenderer.invoke('hub:pickBackupFolder'),
  resetBackupFolder: () => ipcRenderer.invoke('hub:resetBackupFolder'),
  openBackupFolder: () => ipcRenderer.invoke('hub:openBackupFolder'),
  tempestStatus: () => ipcRenderer.invoke('hub:tempestStatus'),
  tempestConnect: (token) => ipcRenderer.invoke('hub:tempestConnect', token),
  tempestPick: (stationId) => ipcRenderer.invoke('hub:tempestPick', stationId),
  tempestDisconnect: () => ipcRenderer.invoke('hub:tempestDisconnect'),
  tempestLatest: () => ipcRenderer.invoke('hub:tempestLatest'),
  tempestForecast: () => ipcRenderer.invoke('hub:tempestForecast'),
  tempestLogForecast: (rows) => ipcRenderer.invoke('hub:tempestLogForecast', rows),
  tempestSync: () => ipcRenderer.invoke('hub:tempestSync'),
  tempestHistory: (from, to) => ipcRenderer.invoke('hub:tempestHistory', from, to),
  tempestOpenTokens: () => ipcRenderer.invoke('hub:tempestOpenTokens'),
  pickFolder: (purpose) => ipcRenderer.invoke('hub:pickFolder', purpose),
  findPhotoCards: () => ipcRenderer.invoke('hub:findPhotoCards'),
  pickPhotos: () => ipcRenderer.invoke('hub:pickPhotos'),
  defaultPhotoLibrary: () => ipcRenderer.invoke('hub:defaultPhotoLibrary'),
  setPhotoLibrary: (dir) => ipcRenderer.invoke('hub:setPhotoLibrary', dir),
  listPhotos: (dir) => ipcRenderer.invoke('hub:listPhotos', dir),
  readSourcePhoto: (dir, rel) => ipcRenderer.invoke('hub:readSourcePhoto', dir, rel),
  libraryPhotoExists: (rel) => ipcRenderer.invoke('hub:libraryPhotoExists', rel),
  writeLibraryPhoto: (rel, bytes) => ipcRenderer.invoke('hub:writeLibraryPhoto', rel, bytes),
  moveLibraryPhoto: (from, to) => ipcRenderer.invoke('hub:moveLibraryPhoto', from, to),
  listLibraryPhotos: () => ipcRenderer.invoke('hub:listLibraryPhotos'),
  checkLibraryPhoto: (rel) => ipcRenderer.invoke('hub:checkLibraryPhoto', rel),
  trashLibraryPhotos: (rels) => ipcRenderer.invoke('hub:trashLibraryPhotos', rels),
  openLibraryFolder: (rel) => ipcRenderer.invoke('hub:openLibraryFolder', rel),
  detectorStatus: () => ipcRenderer.invoke('hub:detectorStatus'),
  downloadDetector: () => ipcRenderer.invoke('hub:downloadDetector'),
  onDetectorProgress: (callback) => {
    const listener = (_event, received, total) => callback(received, total);
    ipcRenderer.on('hub:detectorProgress', listener);
    return () => ipcRenderer.removeListener('hub:detectorProgress', listener);
  },
  detectPhoto: (rel) => ipcRenderer.invoke('hub:detectPhoto', rel),
  checkForUpdate: () => ipcRenderer.invoke('hub:checkForUpdate'),
  downloadUpdate: () => ipcRenderer.invoke('hub:downloadUpdate'),
  downloadUpdateInBrowser: () => ipcRenderer.invoke('hub:downloadUpdateInBrowser'),
  installUpdate: () => ipcRenderer.invoke('hub:installUpdate'),
  onUpdateStatus: (callback) => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on('hub:updateStatus', listener);
    return () => ipcRenderer.removeListener('hub:updateStatus', listener);
  },
  openReleaseNotes: () => ipcRenderer.invoke('hub:openReleaseNotes'),
});

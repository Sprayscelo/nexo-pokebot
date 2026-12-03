'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pokeHub', {
    getJornada: () => ipcRenderer.invoke('hub:jornada-get'),
    linkJornada: (origin, token) => ipcRenderer.invoke('hub:jornada-link', { origin, token }),
    refreshJornada: () => ipcRenderer.invoke('hub:jornada-refresh'),
    unlinkJornada: () => ipcRenderer.invoke('hub:jornada-unlink'),
    onJornadaState: (cb) => {
        const fn = (_ev, data) => cb(data);
        ipcRenderer.on('hub:jornada-state', fn);
        return () => ipcRenderer.removeListener('hub:jornada-state', fn);
    },
    onJornadaAlert: (cb) => {
        const fn = (_ev, data) => cb(data);
        ipcRenderer.on('hub:jornada-alert', fn);
        return () => ipcRenderer.removeListener('hub:jornada-alert', fn);
    },
    getAllSnapshots: (opts) => ipcRenderer.invoke('hub:get-all-snapshots', opts || {}),
    getPerf: () => ipcRenderer.invoke('hub:get-perf'),
    getAdvisor: (account) => ipcRenderer.invoke('hub:get-advisor', { account }),
    inspectShiny: (account, entry) => ipcRenderer.invoke('hub:inspect-shiny', { account, entry }),
    getHunts: (account) => ipcRenderer.invoke('hub:get-hunts', { account }),
    getSniperCatalogs: (account) => ipcRenderer.invoke('hub:get-sniper-catalogs', { account }),
    getWebviewPreload: () => ipcRenderer.invoke('hub:get-webview-preload'),
    action: (account, action, payload, snapshotScope) => ipcRenderer.invoke('hub:action', { account, action, payload, snapshotScope }),
    attachWebview: (account) => ipcRenderer.invoke('hub:webview-attach', { account }),
    detachWebview: (account, opts, snapshotScope) => ipcRenderer.invoke('hub:webview-detach', { account, ...(opts || {}), snapshotScope }),
    sendWsFrame: (account, raw) => ipcRenderer.send('hub:webview-ws-frame', { account, raw }),
    syncWebviewSession: (account, session) => ipcRenderer.send('hub:webview-session', { account, session }),
    setVisibleWebviews: (accounts) => ipcRenderer.send('hub:webview-visibility', { accounts }),
    replyHuntResult: (queryId, result) => ipcRenderer.send('hub:webview-hunt-result', { queryId, result }),
    minimizeToTray: () => ipcRenderer.invoke('hub:window-minimize-tray'),
    setAwake: (enabled) => ipcRenderer.invoke('hub:awake-set', Boolean(enabled)),
    setMinToTray: (enabled) => ipcRenderer.invoke('hub:mintray-set', Boolean(enabled)),
    openExternal: (url, account) => ipcRenderer.invoke('hub:open-external', url, account),
    getSoundConfig: () => ipcRenderer.invoke('hub:sound-get'),
    setSoundConfig: (patch) => ipcRenderer.invoke('hub:sound-set', patch || {}),
    setSoundLink: (event, url) => ipcRenderer.invoke('hub:sound-link', { event, url }),
    resetSound: (event) => ipcRenderer.invoke('hub:sound-reset', { event }),
    getSoundData: (event) => ipcRenderer.invoke('hub:sound-data', { event }),
    onPlaySound: (cb) => {
        const fn = (_ev, data) => cb(data);
        ipcRenderer.on('hub:play-sound', fn);
        return () => ipcRenderer.removeListener('hub:play-sound', fn);
    },
    onBellEvent: (cb) => {
        const fn = (_ev, data) => cb(data);
        ipcRenderer.on('hub:bell-event', fn);
        return () => ipcRenderer.removeListener('hub:bell-event', fn);
    },
    onSoundConfigChanged: (cb) => {
        const fn = (_ev, data) => cb(data);
        ipcRenderer.on('hub:sound-cfg-changed', fn);
        return () => ipcRenderer.removeListener('hub:sound-cfg-changed', fn);
    },
    popout: (panel, account) => ipcRenderer.invoke('hub:popout', { panel, account }),
    toggleMiniHud: (force) => ipcRenderer.invoke('hub:minihud-toggle', force),
    getMiniHudState: () => ipcRenderer.invoke('hub:minihud-state'),
    closeMiniHud: () => ipcRenderer.invoke('hub:minihud-close'),
    showMain: (account) => ipcRenderer.invoke('hub:show-main', account),
    onMiniHudState: (cb) => {
        const fn = (_ev, open) => cb(Boolean(open));
        ipcRenderer.on('hub:minihud-state', fn);
        return () => ipcRenderer.removeListener('hub:minihud-state', fn);
    },
    recoverSessions: () => ipcRenderer.invoke('hub:recover-sessions'),
    getUpdateState: () => ipcRenderer.invoke('hub:update-get-state'),
    checkUpdate: () => ipcRenderer.invoke('hub:update-check'),
    installUpdate: () => ipcRenderer.invoke('hub:update-install'),
    setMainSync: (enabled) => ipcRenderer.invoke('hub:mainsync-set', enabled === true),
    onUpdateState: (cb) => {
        const fn = (_ev, data) => cb(data);
        ipcRenderer.on('hub:update-state', fn);
        return () => ipcRenderer.removeListener('hub:update-state', fn);
    },
    onHubVisibility: (cb) => {
        const fn = (_ev, onScreen) => cb(onScreen === true);
        ipcRenderer.on('hub:visibility', fn);
        return () => ipcRenderer.removeListener('hub:visibility', fn);
    },
    onAviso: (cb) => {
        const fn = (_ev, data) => cb(data);
        ipcRenderer.on('hub:aviso', fn);
        return () => ipcRenderer.removeListener('hub:aviso', fn);
    },
    onUpdateOpen: (cb) => {
        const fn = () => cb();
        ipcRenderer.on('hub:update-open', fn);
        return () => ipcRenderer.removeListener('hub:update-open', fn);
    },
    onWebviewSend: (cb) => {
        const fn = (_ev, data) => cb(data);
        ipcRenderer.on('hub:webview-send', fn);
        return () => ipcRenderer.removeListener('hub:webview-send', fn);
    },
    onWebviewReadHunt: (cb) => {
        const fn = (_ev, data) => cb(data);
        ipcRenderer.on('hub:webview-read-hunt', fn);
        return () => ipcRenderer.removeListener('hub:webview-read-hunt', fn);
    },
    onFocusAccount: (cb) => {
        const fn = (_ev, account) => cb(account);
        ipcRenderer.on('hub:focus-account', fn);
        return () => ipcRenderer.removeListener('hub:focus-account', fn);
    },
    onEcoAllHeadless: (cb) => {
        const fn = () => cb();
        ipcRenderer.on('hub:eco-all-headless', fn);
        return () => ipcRenderer.removeListener('hub:eco-all-headless', fn);
    },
    getMobileSyncState: () => ipcRenderer.invoke('hub:mobile-sync-state'),
    startMobileSync: () => ipcRenderer.invoke('hub:mobile-sync-start'),
    stopMobileSync: () => ipcRenderer.invoke('hub:mobile-sync-stop'),
    regenerateMobilePin: () => ipcRenderer.invoke('hub:mobile-sync-regen-pin'),
    exportMobileSyncBundle: (opts) => ipcRenderer.invoke('hub:mobile-sync-export', opts || {}),
    importMobileSyncBundle: (opts) => ipcRenderer.invoke('hub:mobile-sync-import', opts || {}),
    onMobileHandoffPaused: (cb) => {
        const fn = (_ev, data) => cb(data);
        ipcRenderer.on('hub:mobile-handoff-paused', fn);
        return () => ipcRenderer.removeListener('hub:mobile-handoff-paused', fn);
    },
});

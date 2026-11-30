(() => {
    // O modo automático usa PC quando a largura cabe no zoom escolhido.
    const desktopMinWidth = 1101;

    window.nexoGameViewport = (slotWidth, slotHeight, scale, preference = 'auto') => {
        if (!(slotWidth > 0 && slotHeight > 0)) return null;

        const zoom = scale > 0
            ? scale / 100
            : Math.round(Math.max(0.6, Math.min(1, slotHeight / 700)) * 20) / 20;
        const desktopWidth = Math.ceil(desktopMinWidth * zoom);
        const mobile = preference === 'mobile' || (preference === 'auto' && slotWidth < desktopWidth);
        const width = mobile ? slotWidth : Math.max(slotWidth, desktopWidth);
        return { zoom, width, scroll: width > slotWidth, mobile };
    };

    // O parâmetro movel do jogo tem prioridade sobre a sua medição interna.
    // Reavaliar pelo módulo também move os controles para o shell correto.
    async function setGameMobileLayout(mobile) {
        const url = new URL(location.href);
        if (url.origin !== 'https://pokeidle.io' || url.pathname !== '/app') return;
        url.searchParams.set('movel', mobile ? '1' : '0');
        if (url.href !== location.href) history.replaceState(history.state, '', url);
        const { definirPreferenciaMovel } = await import(new URL('/mobile.mjs', url).href);
        definirPreferenciaMovel(localStorage.getItem('cfg-movel'));
    }
    window.nexoGameMobileScript = (mobile) => `(${setGameMobileLayout})(${mobile})`;
})();
